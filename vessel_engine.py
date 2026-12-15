"""Optimized inference engine for HuBMAP kidney vessel detection.

Preserves the exact Mask R-CNN ResNet50-FPN v2 architecture, flip-merge algorithm,
and v2 settings from vessel_core.py while adding:
- Once-at-startup model loading (local weights/ first, HF Hub fallback)
- fp16 .safetensors weight loading into fp32 models
- Batched 3-view flip-TTA per model under torch.inference_mode() + GPU autocast
- In-memory SHA-256 result caching
- Input validation, polygon serialization, and PNG preview generation
"""
from __future__ import annotations

import base64
import hashlib
import os
import threading
import time
from collections import OrderedDict
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import torch
from safetensors.torch import load_file as load_safetensors

import vessel_core as vc

FOLD_NAMES = ("fold0", "fold1", "fold10", "fold11")
# Selected by comparing all 4 folds against Full output on sample tiles (highest F1@0.5 = 0.807)
QUICK_FOLD = "fold11"

MAX_FILE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_IMAGE_DIM = 2048
ALLOWED_EXTS = {".tif", ".tiff", ".png", ".jpg", ".jpeg"}

NON_512_WARNING = (
    "The model was trained on 512 x 512 tiles at one fixed magnification. "
    "Other sizes are processed tile by tile, so vessels cut by a tile edge can be "
    "missed or split, and images at a different magnification will do worse."
)

MODES = {
    "full": {
        "label": "Full (4 models x 3 views @ 1280)",
        "folds": FOLD_NAMES,
        "tta": vc.V2["tta"],
        "model_size": vc.V2["model_size"],
        "mask_thr": vc.V2["mask_thr"],
        "merge_iou": vc.V2["merge_iou"],
        "min_score": vc.V2["min_score"],
        "max_det": vc.V2["max_det"],
        "note": None,
    },
    "quick": {
        "label": "Quick (1 model x 1 view @ 1024 — less accurate)",
        "folds": (QUICK_FOLD,),
        "tta": ("id",),
        "model_size": 1024,
        "mask_thr": vc.V2["mask_thr"],
        "merge_iou": vc.V2["merge_iou"],
        "min_score": vc.V2["min_score"],
        "max_det": vc.V2["max_det"],
        "note": "Quick mode uses 1 model and 1 view at 1024 px. Results are less accurate than Full mode.",
    },
}

_MODEL_LOCK = threading.Lock()
_CACHE_LOCK = threading.Lock()
_RESULT_CACHE: OrderedDict[str, dict[str, Any]] = OrderedDict()
_MAX_CACHE_ENTRIES = 64


def _resolve_weight_path(weights_dir: Path, fold: str) -> Path:
    """Return local .safetensors or .pth path, downloading from HF Hub if missing locally."""
    st_path = weights_dir / f"{fold}_best.safetensors"
    if st_path.is_file():
        return st_path
    pth_path = weights_dir / f"{fold}_best.pth"
    if pth_path.is_file():
        return pth_path

    repo_id = os.environ.get("HF_WEIGHTS_REPO", "").strip()
    if not repo_id:
        raise FileNotFoundError(
            f"Missing weights for {fold} in {weights_dir} and HF_WEIGHTS_REPO is not set."
        )

    from huggingface_hub import hf_hub_download

    token = os.environ.get("HF_TOKEN") or None
    weights_dir.mkdir(parents=True, exist_ok=True)
    for filename in (f"{fold}_best.safetensors", f"{fold}_best.pth"):
        try:
            downloaded = hf_hub_download(
                repo_id=repo_id,
                filename=filename,
                token=token,
                local_dir=str(weights_dir),
            )
            return Path(downloaded)
        except Exception:
            continue
    raise FileNotFoundError(f"Could not download {fold}_best weights from {repo_id}.")


def load_single_model(path: Path, device: torch.device = vc.DEVICE) -> torch.nn.Module:
    """Load one Mask R-CNN checkpoint (.safetensors or .pth) into an fp32 eval model."""
    model = vc.build_model(vc.V2["model_size"], vc.V2["max_det"])
    if path.suffix == ".safetensors":
        raw_sd = load_safetensors(str(path), device="cpu")
        sd = {
            k: (v.float() if v.is_floating_point() and v.dtype != torch.float32 else v)
            for k, v in raw_sd.items()
        }
    else:
        sd = torch.load(str(path), map_location="cpu", weights_only=True)
    model.load_state_dict(sd)
    return model.float().to(device).eval()


def load_all_models(
    weights_dir: Path | str = Path(__file__).parent / "weights",
    device: torch.device = vc.DEVICE,
    folds: tuple[str, ...] = FOLD_NAMES,
) -> dict[str, torch.nn.Module]:
    """Load all ensemble models once at startup."""
    wdir = Path(weights_dir)
    loaded: dict[str, torch.nn.Module] = {}
    for fold in folds:
        path = _resolve_weight_path(wdir, fold)
        loaded[fold] = load_single_model(path, device=device)
    return loaded


def predict_members_batched(
    models: list[torch.nn.Module],
    tile: np.ndarray,
    modes: tuple[str, ...],
    model_size: int,
    device: torch.device = vc.DEVICE,
) -> list[dict[str, np.ndarray]]:
    """Run all flip views for a tile as a single batch per model."""
    out: list[dict[str, np.ndarray]] = []
    x0 = torch.from_numpy(np.ascontiguousarray(tile)).permute(2, 0, 1).float().div_(255.0)
    h, w = tile.shape[:2]
    use_autocast = device.type == "cuda"

    with _MODEL_LOCK:
        for model in models:
            model.transform.min_size, model.transform.max_size = (int(model_size),), int(model_size)
            xs = [vc._flip(x0, mode).to(device) for mode in modes]
            with torch.inference_mode():
                with torch.autocast(device_type="cuda", enabled=use_autocast):
                    results = model(xs)
            for mode, r in zip(modes, results):
                keep = r["scores"] >= 0.02
                probs = r["masks"][keep, 0].float().cpu().numpy().astype(np.float16)
                out.append({
                    "probs": np.ascontiguousarray(vc._unflip_masks(probs, mode)),
                    "boxes": vc._unflip_boxes(r["boxes"][keep].float().cpu().numpy(), mode, h, w),
                    "scores": r["scores"][keep].float().cpu().numpy(),
                })
    return out


def detect_masks(
    image_rgb: np.ndarray,
    models_by_fold: dict[str, torch.nn.Module],
    mode: str = "full",
    device: torch.device = vc.DEVICE,
) -> tuple[np.ndarray, np.ndarray]:
    """Run tiled detection and return (masks (N,H,W) bool, scores (N,) float32)."""
    if mode not in MODES:
        raise ValueError(f"Unsupported mode '{mode}'. Choose 'full' or 'quick'.")
    cfg = MODES[mode]
    active_models = [models_by_fold[f] for f in cfg["folds"]]

    h, w = image_rgb.shape[:2]
    grid = vc.tile_grid(h, w)
    masks_all: list[np.ndarray] = []
    scores_all: list[float] = []

    for y, x in grid:
        crop = image_rgb[y:y + vc.TILE, x:x + vc.TILE]
        ch, cw = crop.shape[:2]
        if (ch, cw) != (vc.TILE, vc.TILE):
            pad = np.full((vc.TILE, vc.TILE, 3), 255, np.uint8)
            pad[:ch, :cw] = crop
            crop = pad
        mem = predict_members_batched(
            active_models, crop, cfg["tta"], cfg["model_size"], device=device
        )
        pm, ps = vc.merge_predictions(
            mem,
            iou_thr=cfg["merge_iou"],
            mask_thr=cfg["mask_thr"],
            min_score=cfg["min_score"],
            max_det=cfg["max_det"],
        )
        for m, s in zip(pm, ps):
            full = np.zeros((h, w), bool)
            full[y:y + ch, x:x + cw] = m[:ch, :cw]
            if full.any():
                masks_all.append(full)
                scores_all.append(float(s))

    if not masks_all:
        return np.zeros((0, h, w), bool), np.zeros(0, np.float32)
    order = np.argsort(-np.array(scores_all))
    return np.stack(masks_all)[order], np.array(scores_all, np.float32)[order]


def masks_to_detections(masks: np.ndarray, scores: np.ndarray) -> list[dict[str, Any]]:
    """Convert (N, H, W) boolean masks and scores to JSON-serializable detection objects."""
    detections: list[dict[str, Any]] = []
    for idx, (m, s) in enumerate(zip(masks, scores), start=1):
        ys, xs = np.where(m)
        if len(xs) == 0:
            continue
        contours, _ = cv2.findContours(
            m.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
        )
        polygons = [
            c.reshape(-1, 2).tolist()
            for c in contours
            if len(c) >= 3
        ]
        detections.append({
            "id": idx,
            "score": round(float(s), 4),
            "area_px": int(m.sum()),
            "bbox": [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
            "polygons": polygons,
        })
    return detections


def validate_and_decode(raw_bytes: bytes, filename: str | None = None) -> tuple[np.ndarray, str]:
    """Validate file size, extension/format, and dimensions; return (RGB uint8 array, PNG data URL)."""
    if not raw_bytes:
        raise ValueError("Uploaded file is empty.")
    if len(raw_bytes) > MAX_FILE_BYTES:
        mb = len(raw_bytes) / (1024 * 1024)
        raise ValueError(f"File is too large ({mb:.1f} MB). Maximum allowed size is 10 MB.")

    if filename:
        ext = Path(filename).suffix.lower()
        if ext and ext not in ALLOWED_EXTS:
            raise ValueError(
                f"Unsupported file type '{ext}'. Please upload a .tif, .tiff, .png, or .jpg image."
            )

    bgr = cv2.imdecode(np.frombuffer(raw_bytes, np.uint8), cv2.IMREAD_COLOR)
    if bgr is None:
        raise ValueError("Could not decode image. The file may be corrupt or not a valid TIF/PNG/JPG.")

    h, w = bgr.shape[:2]
    if h > MAX_IMAGE_DIM or w > MAX_IMAGE_DIM:
        raise ValueError(
            f"Image dimensions ({w} x {h}) exceed the 2048 x 2048 maximum."
        )

    ok, png_buf = cv2.imencode(".png", bgr)
    if not ok:
        raise ValueError("Failed to create PNG preview for the uploaded image.")
    preview_b64 = base64.b64encode(png_buf.tobytes()).decode("ascii")
    preview_url = f"data:image/png;base64,{preview_b64}"

    img_rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    return img_rgb, preview_url


def make_cache_key(raw_bytes: bytes, mode: str) -> str:
    cfg = MODES[mode]
    h = hashlib.sha256()
    h.update(raw_bytes)
    h.update(f"|{mode}|{cfg['folds']}|{cfg['tta']}|{cfg['model_size']}|{cfg['mask_thr']}|{cfg['merge_iou']}|{cfg['min_score']}|{cfg['max_det']}".encode())
    return h.hexdigest()


def get_cached(cache_key: str) -> dict[str, Any] | None:
    with _CACHE_LOCK:
        hit = _RESULT_CACHE.get(cache_key)
        if hit is not None:
            _RESULT_CACHE.move_to_end(cache_key)
        return hit


def put_cached(cache_key: str, value: dict[str, Any]) -> None:
    with _CACHE_LOCK:
        _RESULT_CACHE[cache_key] = value
        _RESULT_CACHE.move_to_end(cache_key)
        while len(_RESULT_CACHE) > _MAX_CACHE_ENTRIES:
            _RESULT_CACHE.popitem(last=False)


def clear_cache() -> None:
    with _CACHE_LOCK:
        _RESULT_CACHE.clear()


def run_detection_pipeline(
    raw_bytes: bytes,
    models_by_fold: dict[str, torch.nn.Module],
    mode: str = "full",
    filename: str | None = None,
    device: torch.device = vc.DEVICE,
    use_cache: bool = True,
) -> dict[str, Any]:
    """Full end-to-end validation, caching, detection, and response serialization."""
    mode = (mode or "full").strip().lower()
    if mode not in MODES:
        raise ValueError(f"Invalid mode '{mode}'. Expected 'full' or 'quick'.")

    img_rgb, preview_url = validate_and_decode(raw_bytes, filename=filename)
    h, w = img_rgb.shape[:2]
    n_tiles = len(vc.tile_grid(h, w))

    cache_key = make_cache_key(raw_bytes, mode)
    if use_cache:
        cached = get_cached(cache_key)
        if cached is not None:
            return {**cached, "cached": True}

    t0 = time.perf_counter()
    masks, scores = detect_masks(img_rgb, models_by_fold, mode=mode, device=device)
    detections = masks_to_detections(masks, scores)
    runtime_s = round(time.perf_counter() - t0, 3)

    result = {
        "width": w,
        "height": h,
        "n_tiles": n_tiles,
        "mode": mode,
        "mode_label": MODES[mode]["label"],
        "mode_note": MODES[mode]["note"],
        "warning": NON_512_WARNING if (h, w) != (vc.TILE, vc.TILE) else None,
        "runtime_s": runtime_s,
        "cached": False,
        "preview_png": preview_url,
        "detections": detections,
    }
    if use_cache:
        put_cached(cache_key, result)
    return result
