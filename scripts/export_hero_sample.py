"""Generate real Full-mode Mask R-CNN detections on a sample tile for Phase 3 scroll story."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import cv2
import numpy as np

import vessel_core as vc
import vessel_engine as ve

SAMPLE_PATH = ROOT / "samples" / "hubmap_trn_0006ff2aa7cd.png"
OUT_PATH = ROOT / "frontend" / "src" / "data" / "heroSampleDetections.json"


def _perimeter(poly: list[list[int]]) -> float:
    if len(poly) < 2:
        return 0.0
    pts = np.array(poly, dtype=np.float32)
    return float(cv2.arcLength(pts, closed=True))


def main():
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    models = ve.load_all_models(ROOT / "weights", device=vc.DEVICE)
    bgr = cv2.imdecode(np.frombuffer(SAMPLE_PATH.read_bytes(), np.uint8), cv2.IMREAD_COLOR)
    assert bgr is not None
    img_rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    masks, scores = ve.detect_masks(img_rgb, models, mode="full", device=vc.DEVICE)
    detections = ve.masks_to_detections(masks, scores)

    # Simplify polygons slightly for smooth 60fps SVG path animation while preserving exact contours
    items = []
    for d in detections:
        if d["score"] < 0.30:
            continue
        polys = []
        total_len = 0.0
        for p in d["polygons"]:
            arr = np.array(p, dtype=np.float32).reshape(-1, 1, 2)
            approx = cv2.approxPolyDP(arr, epsilon=0.8, closed=True).reshape(-1, 2).astype(int).tolist()
            if len(approx) >= 3:
                polys.append(approx)
                total_len += _perimeter(approx)
        if polys:
            items.append({
                "id": d["id"],
                "score": d["score"],
                "area_px": d["area_px"],
                "bbox": d["bbox"],
                "polygons": polys,
                "perimeter": round(total_len, 1),
            })

    payload = {
        "sample": SAMPLE_PATH.name,
        "width": int(img_rgb.shape[1]),
        "height": int(img_rgb.shape[0]),
        "mode": "full",
        "min_score_shown": 0.30,
        "total_candidates": len(detections),
        "shown_count": len(items),
        "detections": items,
    }
    OUT_PATH.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {OUT_PATH} ({len(items)} vessels >= 0.30 out of {len(detections)} candidates)")


if __name__ == "__main__":
    main()
