# Inference & Loading Benchmarks

Measured locally on CPU (`torch 2.9.1+cpu`, Python 3.13.7, `DEVICE=cpu`) and on the deployed Hugging Face Space (**ZeroGPU**, `zero-a10g` hardware).

## 1. Optimization Steps (Model Load, 1 Tile, 4 Tiles)

- **1-tile input:** `samples/hubmap_trn_0006ff2aa7cd.png` (512 × 512) and `samples/hubmap_tst_72e40acccadf.png` (512 × 512)
- **4-tile input:** 1024 × 1024 mosaic of the 4 HuBMAP sample tiles in `samples/`
- **Settings (Full):** `1280 px`, `tta=("id", "h", "v")`, `mask_thr=0.4`, `merge_iou=0.55`, `min_score=0.05`, `max_det=100`

| Stage | Model Load (4 folds) | 1 Tile (512×512) | 4 Tiles (1024×1024) | Equivalence vs. Baseline |
|---|---:|---:|---:|---|
| **0. Baseline (CPU)** (`vessel_core`, `.pth`, sequential views, reloaded on preset/checkbox change) | 6.80 s | 187.15 s | 725.20 s | Reference (55 det on 1-tile; 240 on 4-tile) |
| **1–2. Startup load once + batched 3-view inference (CPU)** (`.pth`, `model([x, x_h, x_v])` + `inference_mode`) | 4.19 s | 176.51 s | 715.02 s | Exact fp32 weights |
| **3. fp16 `.safetensors` → fp32 + batched 3-view inference (CPU)** (91.93 MB vs 183.90 MB per file; cold `safetensors` tensor-read 0.06–0.20 s vs `torch.load` 0.35–0.55 s) | 5.98 s | 168.50 s | 628.06 s | 1-tile IoU = **0.9968** (56 vs 55 det); 4-tile IoU = **0.9982** |
| **4. Hash cache hit (CPU)** (`SHA-256` of image bytes + mode/settings) | 0.00 s (in memory) | **0.036 s** | **0.129 s** | Identical cached JSON |
| **5. Quick mode (CPU)** (`fold11`, 1 view `"id"` @ 1024 px — less accurate) | 5.98 s (already loaded) | **10.88 s** | **42.21 s** | Mean F1@0.5 = 0.807 vs Full |
| **6. Deployed ZeroGPU Space (`zero-a10g`, Full)** (batched 3-view + CUDA autocast + fp16 `.safetensors`) | ~4 s hub download + 1 s ZeroGPU pack | **5.69 s** (un-cached) | **19.82 s** | 244 det on 4-tile (vs 240 CPU ref) |
| **7. Deployed ZeroGPU Space (`zero-a10g`, Quick `fold11`)** | — | **1.64 s** | — | 53 det on `.tif` sample |

> Note on step 1: removing per-interaction model reloads eliminates the 4–7 s reload overhead whenever the user changes presets or display settings.

## 2. Quick-Mode Single-Fold Comparison vs. Full Ensemble

Each fold was evaluated in Quick configuration (`1 view ("id")`, `1024 px`, `mask_thr=0.4`, `min_score=0.05`) against the **Full** (`4 models × 3 views @ 1280`) output across all 4 HuBMAP kidney PAS sample tiles (`samples/`):

| Fold | Mean F1 @ IoU ≥ 0.5 | Mean Matched Mask IoU | Mean Time / Tile (CPU) |
|---|---:|---:|---:|
| `fold0` | 0.749 | 0.672 | 11.03 s |
| `fold1` | 0.575 | 0.750 | 10.00 s |
| `fold10` | 0.756 | 0.706 | 10.68 s |
| **`fold11` (selected)** | **0.807** | **0.746** | **10.57 s** |
