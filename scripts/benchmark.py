"""Compare all 4 folds for Quick mode and measure before/after inference benchmarks."""
from __future__ import annotations

import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import cv2
import numpy as np
from scipy.optimize import linear_sum_assignment

import vessel_core as vc
import vessel_engine as ve

WEIGHTS_DIR = ROOT / "weights"
SAMPLES_DIR = ROOT / "samples"


def load_rgb(path: Path) -> np.ndarray:
    bgr = cv2.imdecode(np.frombuffer(path.read_bytes(), np.uint8), cv2.IMREAD_COLOR)
    assert bgr is not None, f"Failed to decode {path}"
    return cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)


def match_metrics(ref_masks: np.ndarray, cand_masks: np.ndarray) -> dict[str, float]:
    n_ref, n_cand = len(ref_masks), len(cand_masks)
    if n_ref == 0 and n_cand == 0:
        return {"n_ref": 0, "n_cand": 0, "matched_05": 0, "mean_iou": 1.0, "f1_05": 1.0}
    if n_ref == 0 or n_cand == 0:
        return {"n_ref": n_ref, "n_cand": n_cand, "matched_05": 0, "mean_iou": 0.0, "f1_05": 0.0}

    iou_mat = np.zeros((n_ref, n_cand), dtype=np.float64)
    for i in range(n_ref):
        rm = ref_masks[i]
        for j in range(n_cand):
            nm = cand_masks[j]
            inter = np.logical_and(rm, nm).sum()
            if inter:
                iou_mat[i, j] = inter / np.logical_or(rm, nm).sum()

    r_ind, c_ind = linear_sum_assignment(-iou_mat)
    ious = [float(iou_mat[r, c]) for r, c in zip(r_ind, c_ind)]
    tp = sum(1 for v in ious if v >= 0.5)
    f1 = (2 * tp) / (n_ref + n_cand)
    return {
        "n_ref": n_ref,
        "n_cand": n_cand,
        "matched_05": tp,
        "mean_iou": float(np.mean(ious)),
        "f1_05": f1,
    }


def make_four_tile_mosaic(sample_paths: list[Path]) -> np.ndarray:
    tiles = [load_rgb(p) for p in sample_paths[:4]]
    top = np.concatenate([tiles[0], tiles[1]], axis=1)
    bot = np.concatenate([tiles[2], tiles[3]], axis=1)
    return np.concatenate([top, bot], axis=0)


def main():
    sample_paths = sorted(
        p for p in SAMPLES_DIR.iterdir()
        if p.suffix.lower() in {".png", ".tif", ".tiff", ".jpg", ".jpeg"}
    )
    print(f"Found {len(sample_paths)} samples:", [p.name for p in sample_paths], flush=True)
    assert len(sample_paths) >= 4, "Expected 4 samples for 4-tile benchmark"

    one_tile_path = sample_paths[0]
    one_tile_rgb = load_rgb(one_tile_path)
    four_tile_rgb = make_four_tile_mosaic(sample_paths)
    ok, four_png = cv2.imencode(".png", cv2.cvtColor(four_tile_rgb, cv2.COLOR_RGB2BGR))
    assert ok
    one_tile_bytes = one_tile_path.read_bytes()
    four_tile_bytes = four_png.tobytes()

    # 1. Baseline: vessel_core (.pth + sequential predict_members)
    print("\n--- [1/5] Baseline: vessel_core (.pth, sequential views) ---", flush=True)
    pth_paths = vc.find_weights(WEIGHTS_DIR)
    t0 = time.perf_counter()
    ref_models = vc.load_models(pth_paths, vc.V2["model_size"], vc.V2["max_det"])
    t_load_pth = time.perf_counter() - t0
    print(f"Baseline model load (.pth x4): {t_load_pth:.2f}s", flush=True)

    t0 = time.perf_counter()
    ref_1_masks, _ = vc.detect(one_tile_rgb, ref_models)
    t_ref_1 = time.perf_counter() - t0
    print(f"Baseline 1 tile ({one_tile_path.name}): {t_ref_1:.2f}s ({len(ref_1_masks)} detections)", flush=True)

    t0 = time.perf_counter()
    ref_4_masks, _ = vc.detect(four_tile_rgb, ref_models)
    t_ref_4 = time.perf_counter() - t0
    print(f"Baseline 4 tiles (1024x1024): {t_ref_4:.2f}s ({len(ref_4_masks)} detections)", flush=True)
    del ref_models

    # 2. Load once + batched 3-view inference using .pth
    print("\n--- [2/5] Batched 3-view inference (.pth) ---", flush=True)
    t0 = time.perf_counter()
    pth_models = {
        fold: ve.load_single_model(WEIGHTS_DIR / f"{fold}_best.pth", device=vc.DEVICE)
        for fold in ve.FOLD_NAMES
    }
    t_load_pth_new = time.perf_counter() - t0
    t0 = time.perf_counter()
    bat_1_masks, _ = ve.detect_masks(one_tile_rgb, pth_models, mode="full")
    t_bat_pth_1 = time.perf_counter() - t0
    t0 = time.perf_counter()
    bat_4_masks, _ = ve.detect_masks(four_tile_rgb, pth_models, mode="full")
    t_bat_pth_4 = time.perf_counter() - t0
    print(f"Batched .pth -> load={t_load_pth_new:.2f}s | 1-tile={t_bat_pth_1:.2f}s | 4-tile={t_bat_pth_4:.2f}s", flush=True)
    del pth_models

    # 3. Load fp16 .safetensors -> fp32 + batched 3-view inference
    print("\n--- [3/5] fp16 .safetensors -> fp32 + batched 3-view inference ---", flush=True)
    t0 = time.perf_counter()
    st_models = ve.load_all_models(WEIGHTS_DIR, device=vc.DEVICE)
    t_load_st = time.perf_counter() - t0

    t0 = time.perf_counter()
    st_1_masks, _ = ve.detect_masks(one_tile_rgb, st_models, mode="full")
    t_st_1 = time.perf_counter() - t0
    eq_1 = match_metrics(ref_1_masks, st_1_masks)

    t0 = time.perf_counter()
    st_4_masks, _ = ve.detect_masks(four_tile_rgb, st_models, mode="full")
    t_st_4 = time.perf_counter() - t0
    eq_4 = match_metrics(ref_4_masks, st_4_masks)
    print(f"Safetensors Full -> load={t_load_st:.2f}s | 1-tile={t_st_1:.2f}s (IoU={eq_1['mean_iou']:.4f}) | 4-tile={t_st_4:.2f}s (IoU={eq_4['mean_iou']:.4f})", flush=True)

    # 4. Compare all 4 folds for Quick mode across all sample tiles
    print("\n--- [4/5] Comparing all 4 individual folds (1 view @ 1024) vs Full across samples ---", flush=True)
    full_by_sample = {sample_paths[0].name: st_1_masks}
    for sp in sample_paths[1:]:
        rgb = load_rgb(sp)
        m, _ = ve.detect_masks(rgb, st_models, mode="full")
        full_by_sample[sp.name] = m
        print(f"  Full on {sp.name}: {len(m)} detections", flush=True)

    orig_quick_cfg = dict(ve.MODES["quick"])
    fold_summary = {}
    for fold in ve.FOLD_NAMES:
        ve.MODES["quick"]["folds"] = (fold,)
        f1s, ious, times = [], [], []
        for sp in sample_paths:
            rgb = load_rgb(sp)
            t0 = time.perf_counter()
            qm, _ = ve.detect_masks(rgb, st_models, mode="quick")
            times.append(time.perf_counter() - t0)
            met = match_metrics(full_by_sample[sp.name], qm)
            f1s.append(met["f1_05"])
            ious.append(met["mean_iou"])
            print(f"  {fold} on {sp.name}: cand={met['n_cand']}/ref={met['n_ref']}, F1@0.5={met['f1_05']:.3f}, mean_IoU={met['mean_iou']:.3f}, time={times[-1]:.2f}s", flush=True)
        fold_summary[fold] = {
            "mean_f1": float(np.mean(f1s)),
            "mean_iou": float(np.mean(ious)),
            "mean_time": float(np.mean(times)),
        }
    ve.MODES["quick"].update(orig_quick_cfg)

    best_fold = max(fold_summary.items(), key=lambda kv: (kv[1]["mean_f1"], kv[1]["mean_iou"]))[0]
    print("\nQuick fold summary:", fold_summary, "-> BEST:", best_fold, flush=True)

    # 5. Benchmark Quick mode (best fold) + Cache hit
    ve.MODES["quick"]["folds"] = (best_fold,)
    t0 = time.perf_counter()
    _ = ve.detect_masks(one_tile_rgb, st_models, mode="quick")
    t_quick_1 = time.perf_counter() - t0

    t0 = time.perf_counter()
    _ = ve.detect_masks(four_tile_rgb, st_models, mode="quick")
    t_quick_4 = time.perf_counter() - t0

    ve.clear_cache()
    _ = ve.run_detection_pipeline(one_tile_bytes, st_models, mode="full", filename=one_tile_path.name)
    t0 = time.perf_counter()
    res_c1 = ve.run_detection_pipeline(one_tile_bytes, st_models, mode="full", filename=one_tile_path.name)
    t_cache_1 = time.perf_counter() - t0

    _ = ve.run_detection_pipeline(four_tile_bytes, st_models, mode="full", filename="mosaic.png")
    t0 = time.perf_counter()
    res_c4 = ve.run_detection_pipeline(four_tile_bytes, st_models, mode="full", filename="mosaic.png")
    t_cache_4 = time.perf_counter() - t0

    print(f"\n--- [5/5] Summary ({vc.DEVICE.type}) ---", flush=True)
    print(f"Baseline (.pth sequential): load={t_load_pth:.2f}s | 1-tile={t_ref_1:.2f}s | 4-tile={t_ref_4:.2f}s")
    print(f"Batched (.pth):             load={t_load_pth_new:.2f}s | 1-tile={t_bat_pth_1:.2f}s | 4-tile={t_bat_pth_4:.2f}s")
    print(f"Batched (fp16 safetensors): load={t_load_st:.2f}s | 1-tile={t_st_1:.2f}s | 4-tile={t_st_4:.2f}s")
    print(f"Quick ({best_fold} 1x1024):     load={t_load_st:.2f}s | 1-tile={t_quick_1:.2f}s | 4-tile={t_quick_4:.2f}s")
    print(f"Cache hit (cached={res_c1['cached']},{res_c4['cached']}): 1-tile={t_cache_1:.4f}s | 4-tile={t_cache_4:.4f}s")


if __name__ == "__main__":
    main()
