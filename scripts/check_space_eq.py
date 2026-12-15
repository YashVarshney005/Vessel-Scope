"""Compare deployed ZeroGPU Space Full output against local CPU vessel_core reference."""
from __future__ import annotations

import base64
import sys
from pathlib import Path

sys.path.insert(0, ".")

import cv2
import numpy as np
from gradio_client import Client
from scipy.optimize import linear_sum_assignment

import vessel_core as vc

SPACE_URL = "https://yashvarshney05-kidney-vessel-detector.hf.space"


def polygons_to_masks(detections, h, w):
    if not detections:
        return np.zeros((0, h, w), dtype=bool)
    masks = []
    for det in detections:
        canvas = np.zeros((h, w), dtype=np.uint8)
        pts = [np.array(poly, dtype=np.int32) for poly in det["polygons"] if len(poly) >= 3]
        if pts:
            cv2.fillPoly(canvas, pts, 1)
        masks.append(canvas.astype(bool))
    return np.stack(masks)


def one_to_one_iou(ref_masks, new_masks):
    n_ref, n_new = len(ref_masks), len(new_masks)
    iou_mat = np.zeros((n_ref, n_new), dtype=np.float64)
    for i in range(n_ref):
        rm = ref_masks[i]
        for j in range(n_new):
            nm = new_masks[j]
            inter = np.logical_and(rm, nm).sum()
            if inter:
                iou_mat[i, j] = inter / np.logical_or(rm, nm).sum()
    r_ind, c_ind = linear_sum_assignment(-iou_mat)
    ious = [float(iou_mat[r, c]) for r, c in zip(r_ind, c_ind)]
    return float(np.mean(ious)), ious


def main():
    mods = vc.load_models(vc.find_weights("weights"))
    results = []
    for name in ("hubmap_trn_0006ff2aa7cd.png", "hubmap_tst_72e40acccadf.png", "hubmap_val_00168d1b7522.tif"):
        p = Path("samples") / name
        bgr = cv2.imdecode(np.frombuffer(p.read_bytes(), np.uint8), cv2.IMREAD_COLOR)
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        rm, rs = vc.detect(rgb, mods)
        results.append((name, p, rm, rs))

    c = Client(SPACE_URL)
    for name, p, rm, rs in results:
        r = c.predict(image_b64=base64.b64encode(p.read_bytes()).decode(), mode="full", filename=name, api_name="/detect")
        sm = polygons_to_masks(r["detections"], 512, 512)
        mean_iou, ious = one_to_one_iou(rm, sm)
        print(
            f"{name}: ref={len(rm)} space={len(sm)} diff={abs(len(rm)-len(sm))} "
            f"mean_iou={mean_iou:.5f} min_iou={min(ious):.4f} "
            f"ref_tail={[round(float(x),4) for x in rs[-4:]]} space_tail={[d['score'] for d in r['detections'][-4:]]}",
            flush=True,
        )


if __name__ == "__main__":
    main()
