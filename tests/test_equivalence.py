"""Equivalence and API contract tests for the optimized vessel detection pipeline."""
from __future__ import annotations

import base64
from pathlib import Path

import cv2
import numpy as np
import pytest
from scipy.optimize import linear_sum_assignment

import vessel_core as vc
import vessel_engine as ve

ROOT = Path(__file__).resolve().parent.parent
WEIGHTS_DIR = ROOT / "weights"
SAMPLES_DIR = ROOT / "samples"


def _load_sample_rgb(path: Path) -> np.ndarray:
    bgr = cv2.imdecode(np.frombuffer(path.read_bytes(), np.uint8), cv2.IMREAD_COLOR)
    assert bgr is not None, f"Could not decode sample {path}"
    return cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)


def _polygons_to_masks(detections: list[dict], h: int, w: int) -> np.ndarray:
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


def _one_to_one_iou(ref_masks: np.ndarray, new_masks: np.ndarray) -> tuple[float, list[float]]:
    n_ref, n_new = len(ref_masks), len(new_masks)
    if n_ref == 0 and n_new == 0:
        return 1.0, []
    if n_ref == 0 or n_new == 0:
        return 0.0, []

    iou_mat = np.zeros((n_ref, n_new), dtype=np.float64)
    for i in range(n_ref):
        rm = ref_masks[i]
        for j in range(n_new):
            nm = new_masks[j]
            inter = np.logical_and(rm, nm).sum()
            if inter == 0:
                continue
            union = np.logical_or(rm, nm).sum()
            iou_mat[i, j] = inter / union

    row_ind, col_ind = linear_sum_assignment(-iou_mat)
    matched_ious = [float(iou_mat[r, c]) for r, c in zip(row_ind, col_ind)]
    return float(np.mean(matched_ious)), matched_ious


@pytest.fixture(scope="module")
def ref_and_new_models():
    wpaths = vc.find_weights(WEIGHTS_DIR)
    assert len(wpaths) == 4, f"Expected 4 .pth weights in {WEIGHTS_DIR}, found {wpaths}"
    ref_models = vc.load_models(wpaths, vc.V2["model_size"], vc.V2["max_det"])
    new_models = ve.load_all_models(WEIGHTS_DIR, device=vc.DEVICE)
    return ref_models, new_models


def test_full_equivalence_on_sample_tile(ref_and_new_models):
    """Full mode (fp16 .safetensors -> fp32 + batched 3-view inference) must match original vessel_core.detect."""
    ref_models, new_models = ref_and_new_models
    sample_path = SAMPLES_DIR / "hubmap_trn_0006ff2aa7cd.png"
    assert sample_path.is_file(), f"Sample tile missing: {sample_path}"
    img_rgb = _load_sample_rgb(sample_path)

    ref_masks, ref_scores = vc.detect(img_rgb, ref_models)
    new_masks, new_scores = ve.detect_masks(img_rgb, new_models, mode="full")

    assert abs(len(ref_masks) - len(new_masks)) <= 1, (
        f"Detection count diff > 1: ref={len(ref_masks)}, new={len(new_masks)}"
    )
    mean_iou, matched_ious = _one_to_one_iou(ref_masks, new_masks)
    assert mean_iou >= 0.99, (
        f"Mean matched mask IoU {mean_iou:.5f} < 0.99 (min={min(matched_ious, default=0):.5f})"
    )


def test_pipeline_response_and_cache(ref_and_new_models):
    _, new_models = ref_and_new_models
    sample_path = SAMPLES_DIR / "hubmap_val_00168d1b7522.tif"
    raw = sample_path.read_bytes()

    ve.clear_cache()
    res1 = ve.run_detection_pipeline(raw, new_models, mode="quick", filename=sample_path.name)
    assert res1["width"] == 512 and res1["height"] == 512
    assert res1["n_tiles"] == 1
    assert res1["warning"] is None
    assert res1["cached"] is False
    assert res1["mode"] == "quick"
    assert res1["preview_png"].startswith("data:image/png;base64,")
    png_bytes = base64.b64decode(res1["preview_png"].split(",", 1)[1])
    assert png_bytes[:4] == b"\x89PNG"

    for det in res1["detections"]:
        assert set(det.keys()) == {"id", "score", "area_px", "bbox", "polygons"}
        assert len(det["bbox"]) == 4
        assert isinstance(det["polygons"], list)

    res2 = ve.run_detection_pipeline(raw, new_models, mode="quick", filename=sample_path.name)
    assert res2["cached"] is True
    assert res2["detections"] == res1["detections"]


def test_input_validation_errors():
    with pytest.raises(ValueError, match="empty"):
        ve.validate_and_decode(b"", filename="a.png")

    with pytest.raises(ValueError, match="10 MB"):
        ve.validate_and_decode(b"x" * (ve.MAX_FILE_BYTES + 1), filename="big.png")

    with pytest.raises(ValueError, match="Unsupported file type"):
        ve.validate_and_decode(b"1234", filename="doc.pdf")

    with pytest.raises(ValueError, match="corrupt|decode"):
        ve.validate_and_decode(b"not an image", filename="bad.png")

    huge = np.full((2049, 512, 3), 255, dtype=np.uint8)
    ok, buf = cv2.imencode(".png", huge)
    assert ok
    with pytest.raises(ValueError, match="2048"):
        ve.validate_and_decode(buf.tobytes(), filename="huge.png")


def test_non_512_warning(ref_and_new_models):
    _, new_models = ref_and_new_models
    img = np.full((600, 600, 3), 255, dtype=np.uint8)
    ok, buf = cv2.imencode(".png", img)
    assert ok
    res = ve.run_detection_pipeline(buf.tobytes(), new_models, mode="quick", filename="pad.png")
    assert res["n_tiles"] == 4
    assert res["warning"] == ve.NON_512_WARNING


def test_deployed_space_equivalence():
    """Optional check against a deployed Hugging Face Space when VESSEL_SPACE_URL is set."""
    import os
    from gradio_client import Client

    space_url = os.environ.get("VESSEL_SPACE_URL", "").strip()
    if not space_url:
        pytest.skip("Set VESSEL_SPACE_URL to verify equivalence against the deployed Space.")

    sample_path = SAMPLES_DIR / "hubmap_trn_0006ff2aa7cd.png"
    img_rgb = _load_sample_rgb(sample_path)
    wpaths = vc.find_weights(WEIGHTS_DIR)
    ref_models = vc.load_models(wpaths, vc.V2["model_size"], vc.V2["max_det"])
    ref_masks, _ = vc.detect(img_rgb, ref_models)

    hf_token = os.environ.get("HF_TOKEN") or None
    client = Client(space_url, token=hf_token)
    b64 = base64.b64encode(sample_path.read_bytes()).decode("ascii")
    res = client.predict(image_b64=b64, mode="full", filename=sample_path.name, api_name="/detect")

    space_masks = _polygons_to_masks(res["detections"], res["height"], res["width"])
    assert abs(len(ref_masks) - len(space_masks)) <= 1
    mean_iou, _ = _one_to_one_iou(ref_masks, space_masks)
    assert mean_iou >= 0.99, f"Deployed Space mean IoU {mean_iou:.5f} < 0.99"
