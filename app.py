"""Gradio Server mode backend for HuBMAP kidney vessel detection.

- Imports spaces before torch for Hugging Face ZeroGPU compatibility.
- Loads all 4 Mask R-CNN models once at module startup (local weights/ first,
  private HF Hub fallback via HF_WEIGHTS_REPO + HF_TOKEN).
- Decorates only the GPU inference function with @spaces.GPU(duration=...).
- Serves the built Vite frontend from static/ at / once available.
"""
from __future__ import annotations

import argparse
import base64
import binascii
import os
import time
from pathlib import Path
from typing import Any

os.environ.setdefault("GRADIO_SSR_MODE", "false")

import spaces  # noqa: E402  (must be imported before torch for ZeroGPU)
import gradio as gr  # noqa: E402
import numpy as np  # noqa: E402
import torch  # noqa: E402
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402
from starlette.middleware.cors import CORSMiddleware  # noqa: E402

import vessel_core as vc  # noqa: E402
import vessel_engine as ve  # noqa: E402

ROOT = Path(__file__).resolve().parent
WEIGHTS_DIR = ROOT / "weights"
STATIC_DIR = ROOT / "static"
SAMPLES_DIR = ROOT / "samples"


def _select_device() -> torch.device:
    requested = os.environ.get("VESSEL_DEVICE", "auto").strip().lower()
    if requested == "cpu":
        return torch.device("cpu")
    if requested == "cuda":
        if not torch.cuda.is_available():
            raise RuntimeError("VESSEL_DEVICE=cuda requested, but CUDA is not available.")
        return torch.device("cuda")
    return vc.DEVICE


ACTIVE_DEVICE = _select_device()

# Load all 4 models once at startup on GPU (or CPU locally)
MODELS = ve.load_all_models(WEIGHTS_DIR, device=ACTIVE_DEVICE)


def _estimate_gpu_duration(img_rgb: np.ndarray, mode: str = "full") -> int:
    """Scale ZeroGPU duration with the number of 512x512 tiles."""
    n_tiles = len(vc.tile_grid(img_rgb.shape[0], img_rgb.shape[1]))
    if (mode or "").strip().lower() == "quick":
        return max(15, min(180, n_tiles * 6 + 10))
    return max(25, min(300, n_tiles * 14 + 15))


@spaces.GPU(duration=_estimate_gpu_duration)
def _detect_on_gpu(img_rgb: np.ndarray, mode: str) -> dict[str, Any]:
    """Run model inference on GPU (no-op decorator when running locally)."""
    t0 = time.perf_counter()
    masks, scores = ve.detect_masks(img_rgb, MODELS, mode=mode, device=ACTIVE_DEVICE)
    detections = ve.masks_to_detections(masks, scores)
    return {
        "detections": detections,
        "runtime_s": round(time.perf_counter() - t0, 3),
    }


def _decode_base64_payload(payload: str) -> bytes:
    if not isinstance(payload, str) or not payload.strip():
        raise ValueError("No image data provided.")
    s = payload.strip()
    if s.startswith("data:") and "," in s:
        s = s.split(",", 1)[1]
    try:
        return base64.b64decode(s, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("Could not decode base64 image upload; file may be corrupt.") from exc


class VesselServer(gr.Server):
    """Gradio Server that permits cross-origin local connections in Offline mode."""

    def build_middleware_stack(self):
        inner = super().build_middleware_stack()
        if os.environ.get("SPACE_ID"):
            return inner
        return CORSMiddleware(
            inner,
            allow_origins=[
                "https://yashvarshney05-kidney-vessel-detector.hf.space",
                "https://huggingface.co",
                "http://127.0.0.1:7860",
                "http://127.0.0.1:5173",
                "http://localhost:7860",
                "http://localhost:5173",
            ],
            allow_origin_regex=r"^https://.*\.hf\.space$",
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
            allow_private_network=True,
        )


app = VesselServer(title="Kidney Vessel Detector")

if (STATIC_DIR / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=STATIC_DIR / "assets"), name="assets")
if (STATIC_DIR / "models").is_dir():
    app.mount("/models", StaticFiles(directory=STATIC_DIR / "models"), name="models")
if (STATIC_DIR / "images").is_dir():
    app.mount("/images", StaticFiles(directory=STATIC_DIR / "images"), name="images")
if SAMPLES_DIR.is_dir():
    app.mount("/samples", StaticFiles(directory=SAMPLES_DIR), name="samples")


@app.get("/health")
def health() -> JSONResponse:
    return JSONResponse({
        "status": "ok",
        "device": ACTIVE_DEVICE.type,
        "models_loaded": list(MODELS.keys()),
        "quick_fold": ve.QUICK_FOLD,
        "offline_capable": True,
    })


@app.get("/", response_class=HTMLResponse)
def index() -> Any:
    index_file = STATIC_DIR / "index.html"
    if index_file.is_file():
        return FileResponse(index_file)
    return HTMLResponse(
        "<!doctype html><html><body style='background:#0B1A17;color:#E7ECE8;font-family:sans-serif;padding:2rem'>"
        "<h1>Kidney Vessel Detector API</h1>"
        "<p>Backend is running. Build the frontend into <code>static/</code> in Phase 2.</p>"
        "</body></html>"
    )


@app.api(name="detect")
def detect(image_b64: str, mode: str = "full", filename: str = "tile.png") -> dict[str, Any]:
    """Detect blood vessels in a PAS-stained kidney tile (tif/png/jpg, <=10 MB, <=2048x2048).

    Args:
        image_b64: Base64-encoded image bytes (optionally with a data URL prefix).
        mode: 'full' (4 models x 3 views @ 1280) or 'quick' (1 model x 1 view @ 1024, less accurate).
        filename: Original filename used for extension validation.
    """
    norm_mode = (mode or "full").strip().lower()
    if norm_mode not in ve.MODES:
        raise gr.Error(f"Invalid mode '{mode}'. Choose 'full' or 'quick'.")

    try:
        raw_bytes = _decode_base64_payload(image_b64)
        img_rgb, preview_url = ve.validate_and_decode(raw_bytes, filename=filename)
    except ValueError as exc:
        raise gr.Error(str(exc)) from exc

    h, w = img_rgb.shape[:2]
    n_tiles = len(vc.tile_grid(h, w))
    cache_key = ve.make_cache_key(raw_bytes, norm_mode)
    cached = ve.get_cached(cache_key)
    if cached is not None:
        return {**cached, "cached": True}

    gpu_out = _detect_on_gpu(img_rgb, norm_mode)
    result = {
        "width": w,
        "height": h,
        "n_tiles": n_tiles,
        "mode": norm_mode,
        "mode_label": ve.MODES[norm_mode]["label"],
        "mode_note": ve.MODES[norm_mode]["note"],
        "warning": ve.NON_512_WARNING if (h, w) != (vc.TILE, vc.TILE) else None,
        "runtime_s": gpu_out["runtime_s"],
        "cached": False,
        "preview_png": preview_url,
        "detections": gpu_out["detections"],
    }
    ve.put_cached(cache_key, result)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="VesselScope local/Space server")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", os.environ.get("GRADIO_SERVER_PORT", 7860))))
    parser.add_argument("--host", default="0.0.0.0")
    args, _ = parser.parse_known_args()

    is_hf_space = bool(os.environ.get("SPACE_ID"))
    app.launch(
        server_name=args.host,
        server_port=args.port,
        ssr_mode=False,
        strict_cors=is_hf_space,
    )
