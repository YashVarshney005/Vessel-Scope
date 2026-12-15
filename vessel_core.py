"""Core of the app: loads the v2 Mask R-CNN fold models, runs flip-TTA + ensemble merging and draws the results."""
import glob, math
from pathlib import Path
import numpy as np
import cv2
import torch
from torchvision.models.detection import maskrcnn_resnet50_fpn_v2
from torchvision.models.detection.faster_rcnn import FastRCNNPredictor
from torchvision.models.detection.mask_rcnn import MaskRCNNPredictor

DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")
TILE = 512
# the settings of the v2 submission
V2 = dict(model_size=1280, tta=("id", "h", "v"), mask_thr=0.4, merge_iou=0.55, min_score=0.05, max_det=100)


def find_weights(folder):
    return sorted(glob.glob(str(Path(folder) / "**" / "fold*_best.pth"), recursive=True))


def build_model(model_size=1280, max_det=100):
    m = maskrcnn_resnet50_fpn_v2(weights=None, weights_backbone=None, min_size=model_size, max_size=model_size,
                                 box_score_thresh=0.01, box_nms_thresh=0.5, box_detections_per_img=max_det + 50)
    m.roi_heads.box_predictor = FastRCNNPredictor(m.roi_heads.box_predictor.cls_score.in_features, 2)
    m.roi_heads.mask_predictor = MaskRCNNPredictor(m.roi_heads.mask_predictor.conv5_mask.in_channels, 256, 2)
    return m


def load_models(paths, model_size=1280, max_det=100):
    models = []
    for p in paths:
        m = build_model(model_size, max_det)
        m.load_state_dict(torch.load(p, map_location="cpu"))
        models.append(m.to(DEVICE).eval())
    return models


# ------------------------------ flips (test-time augmentation) ----------------------------------------------------
def _flip(x, mode):
    if "h" in mode:
        x = x.flip(-1)
    if "v" in mode:
        x = x.flip(-2)
    return x


def _unflip_boxes(b, mode, h, w):
    b = b.copy()
    if "v" in mode:
        b[:, [1, 3]] = h - b[:, [3, 1]]
    if "h" in mode:
        b[:, [0, 2]] = w - b[:, [2, 0]]
    return b


def _unflip_masks(m, mode):
    if "v" in mode:
        m = m[:, ::-1]
    if "h" in mode:
        m = m[:, :, ::-1]
    return m


@torch.no_grad()
def predict_members(models, tile, modes, model_size):
    out = []
    x0 = torch.from_numpy(np.ascontiguousarray(tile)).permute(2, 0, 1).float().div_(255.0)
    h, w = tile.shape[:2]
    for model in models:
        model.transform.min_size, model.transform.max_size = (int(model_size),), int(model_size)
        for mode in modes:
            x = _flip(x0, mode).to(DEVICE)
            with torch.autocast(device_type="cuda", enabled=DEVICE.type == "cuda"):
                r = model([x])[0]
            keep = r["scores"] >= 0.02
            probs = r["masks"][keep, 0].float().cpu().numpy().astype(np.float16)
            out.append({"probs": np.ascontiguousarray(_unflip_masks(probs, mode)),
                        "boxes": _unflip_boxes(r["boxes"][keep].float().cpu().numpy(), mode, h, w),
                        "scores": r["scores"][keep].float().cpu().numpy()})
    return out


# ------------------------------ merging (same algorithm as the notebook) -----------------------------------------
def _boxes_overlap(a, b):
    return not (a[2] <= b[0] or b[2] <= a[0] or a[3] <= b[1] or b[3] <= a[1])


def merge_predictions(members, iou_thr=0.55, mask_thr=0.4, min_score=0.05, max_det=100):
    n_m = len(members)
    H, W = members[0]["probs"].shape[1:]
    items = [(float(m["scores"][k]), t, k) for t, m in enumerate(members) for k in range(len(m["scores"]))]
    items.sort(key=lambda x: -x[0])
    clusters = []
    for sc, t, k in items:
        box, prob = members[t]["boxes"][k], members[t]["probs"][k]
        pb = prob > mask_thr
        pa = pb.sum()
        best, best_iou = -1, 0.0
        for ci, c in enumerate(clusters):
            if t in c["members"] or not _boxes_overlap(box, c["box"]):
                continue
            inter = np.logical_and(pb, c["rep"]).sum()
            if inter == 0:
                continue
            iou = inter / (pa + c["rep_area"] - inter)
            if iou > best_iou:
                best_iou, best = iou, ci
        if best >= 0 and best_iou >= iou_thr:
            c = clusters[best]
            c["probs"].append(prob.astype(np.float32)); c["scores"].append(sc); c["members"].add(t)
        else:
            clusters.append({"rep": pb, "rep_area": pa, "box": box, "probs": [prob.astype(np.float32)],
                             "scores": [sc], "members": {t}})
    out = [(sum(c["scores"]) / n_m, np.mean(c["probs"], 0) > mask_thr) for c in clusters]
    out = [o for o in out if o[0] >= min_score and o[1].any()]
    out.sort(key=lambda x: -x[0])
    out = out[:max_det]
    masks = np.stack([o[1] for o in out]) if out else np.zeros((0, H, W), bool)
    return masks, np.array([o[0] for o in out], np.float32)


# ------------------------------ whole-image inference (tiles of 512) ---------------------------------------------
def tile_grid(h, w, tile=TILE):
    return [(y, x) for y in range(0, h, tile) for x in range(0, w, tile)]


def detect(image_rgb, models, tta=V2["tta"], model_size=V2["model_size"], mask_thr=V2["mask_thr"],
           merge_iou=V2["merge_iou"], min_score=V2["min_score"], max_det=V2["max_det"], progress=None):
    """image_rgb: HxWx3 uint8. Images that are not 512x512 are cut into 512x512 tiles (edges padded with white),
    every tile is processed like a competition tile, and the masks are pasted back. Returns (masks (N,H,W) bool, scores (N,))."""
    h, w = image_rgb.shape[:2]
    grid = tile_grid(h, w)
    masks_all, scores_all = [], []
    for n, (y, x) in enumerate(grid):
        crop = image_rgb[y:y + TILE, x:x + TILE]
        ch, cw = crop.shape[:2]
        if (ch, cw) != (TILE, TILE):
            pad = np.full((TILE, TILE, 3), 255, np.uint8); pad[:ch, :cw] = crop; crop = pad
        mem = predict_members(models, crop, tta, model_size)
        pm, ps = merge_predictions(mem, merge_iou, mask_thr, min_score, max_det)
        for m, s in zip(pm, ps):
            full = np.zeros((h, w), bool)
            full[y:y + ch, x:x + cw] = m[:ch, :cw]
            if full.any():
                masks_all.append(full); scores_all.append(float(s))
        if progress:
            progress((n + 1) / len(grid))
    if not masks_all:
        return np.zeros((0, h, w), bool), np.zeros(0, np.float32)
    order = np.argsort(-np.array(scores_all))
    return np.stack(masks_all)[order], np.array(scores_all, np.float32)[order]


# ------------------------------ drawing / export -----------------------------------------------------------------
def draw_overlay(image_rgb, masks, scores, fill=0.30, thickness=2, show_scores=False, color=(30, 220, 90)):
    out = image_rgb.copy()
    if len(masks):
        layer = out.copy()
        for m in masks:
            layer[m] = color
        out = cv2.addWeighted(layer, fill, out, 1 - fill, 0) if fill > 0 else out
        for m, s in zip(masks, scores):
            cs = cv2.findContours(m.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[-2]
            cv2.drawContours(out, cs, -1, color, thickness)
            if show_scores and cs:
                x, y, _, _ = cv2.boundingRect(max(cs, key=cv2.contourArea))
                cv2.putText(out, f"{s:.2f}", (x, max(y - 3, 10)), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (255, 255, 255), 2, cv2.LINE_AA)
                cv2.putText(out, f"{s:.2f}", (x, max(y - 3, 10)), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 0, 0), 1, cv2.LINE_AA)
    return out


def detections_table(masks, scores):
    rows = []
    for k, (m, s) in enumerate(zip(masks, scores), 1):
        ys, xs = np.where(m)
        rows.append({"id": k, "score": round(float(s), 4), "area_px": int(m.sum()),
                     "x0": int(xs.min()), "y0": int(ys.min()), "x1": int(xs.max()) + 1, "y1": int(ys.max()) + 1})
    return rows


def label_image(masks, shape):
    """16-bit instance-id image (0 = background, k = k-th detection; later ones do not overwrite earlier ones)."""
    lab = np.zeros(shape, np.uint16)
    for k, m in enumerate(masks, 1):
        lab[m & (lab == 0)] = k
    return lab
