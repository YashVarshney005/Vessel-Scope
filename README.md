---
title: VesselScope — Kidney Vessel Detector
sdk: gradio
app_file: app.py
---

# VesselScope — Kidney Microvasculature Segmentation

**Live App:** <https://yashvarshney05-kidney-vessel-detector.hf.space/>  
**GitHub:** <https://github.com/YashVarshney005/Vessel-Scope>

VesselScope outlines blood vessels (capillaries, arterioles, and venules) inside Periodic Acid–Schiff (PAS)-stained human kidney histology tiles using a 4-fold **Mask R-CNN ResNet50-FPN v2** ensemble with flip test-time augmentation, an interactive browser annotation workspace, and Hugging Face ZeroGPU inference.

![VesselScope Hero in Light Mode](docs/screenshots/hero-light.png)

---

## Why this project exists

1. **Mapping Functional Tissue Units (FTUs) at cellular resolution:**  
   In the [Human BioMolecular Atlas Program (HuBMAP)](https://hubmapconsortium.org) *Vasculature Common Coordinate Framework (VCCF)*, microvessels act as the spatial coordinate system linking organ-scale anatomy to single-cell neighborhoods inside nephrons and glomeruli. While large arteries and veins are well charted, peritubular capillaries, small arterioles, and venules remain sparsely mapped across whole-slide biopsies.
2. **Microvascular loss drives kidney disease progression:**  
   In native chronic kidney disease (CKD) and chronic antibody-mediated kidney transplant rejection, **peritubular capillary rarefaction** (structural pruning and loss of capillaries around renal tubules) triggers chronic tissue hypoxia, tubular atrophy, and interstitial fibrosis. PAS staining highlights renal basement membranes and vessel boundaries, making cortical microvessel morphology central to evaluating renal biopsies.
3. **Manual annotation does not scale:**  
   Tracing dozens of microvessels per `512 × 512` field across gigapixel whole-slide images is slow and error-prone. Running a 4-model ensemble locally on CPU takes ~3 minutes per tile; VesselScope moves ensemble inference onto serverless ZeroGPU (`~5.3–5.8 s` per tile in Full mode) and renders returned polygons directly in the browser so researchers can inspect, threshold, and export results without waiting.

---

## Where it helps (and limits)

### Where it helps
- **Rapid histology tile inspection:** Upload `.tif`, `.tiff`, `.png`, or `.jpg` PAS kidney tiles (up to `10 MB` and `2048 × 2048` px) or test built-in HuBMAP tiles directly in the browser.
- **Instant client-side review:** Because the API returns vessel polygons (`{id, score, area_px, bbox, polygons}`), adjusting minimum confidence, fill opacity, outline thickness, score labels, and hovering rows in the detections table updates instantaneously in the browser without rerunning the model.
- **Comparison & export:** Includes a Before/After drag slider, wheel/button zoom and pan, PNG overlay export at native resolution, and CSV export (`id, score, area_px, x0, y0, x1, y1`).

### Where it does not
- Trained exclusively on `512 × 512` PAS-stained human kidney cortical tiles at one fixed magnification. Images from other organs, other stains (e.g., H&E), or different magnifications will perform worse.
- Larger images (`> 512 × 512`, up to `2048 × 2048`) are split into `512 × 512` white-padded tiles; vessels crossing a tile edge can be split or missed.
- **Quick mode** (`1 model × 1 view @ 1024`) trades accuracy for speed (`~1.3–2.3 s` on ZeroGPU vs. Full mode).

---

## Interface & Visual Walkthrough

### Scroll story (Light & Dark modes)
Each scroll section renders its visual directly alongside its narrative—transitioning from gross renal anatomy (`Kidney_Cross_Section.png`) into PAS cortical tissue (`Renal_corpuscle.jpg`) and real Full-ensemble vessel contours traced onto HuBMAP sample `0006ff2aa7cd`:

![VesselScope Dark Mode Scroll Story](docs/screenshots/vessels-dark.png)

### Marking workspace
Supports drag-and-drop upload, 3 clickable HuBMAP sample tiles (including `.tif` with server-generated PNG preview), live Gradio queue/GPU status states, zoom/pan, Before/After slider, hover-linked table, and PNG/CSV downloads:

![VesselScope Interactive Marking Workspace](docs/screenshots/workspace-light.png)

---

## Architecture & Model Details

- **Model:** 4-fold `maskrcnn_resnet50_fpn_v2` ensemble (`fold0`, `fold1`, `fold10`, `fold11`), stored as fp16 `.safetensors` (~91.9 MB each) in a private Hugging Face model repo and loaded into fp32 models once at server startup.
- **v2 Full-mode settings:** `model_size=1280`, batched 3-view flip TTA `("id", "h", "v")` under `torch.inference_mode()` + CUDA `autocast`, `mask_thr=0.4`, `merge_iou=0.55`, `min_score=0.05`, `max_det=100`.
- **Quick-mode settings:** `fold11` selected empirically across HuBMAP sample tiles (`mean F1@0.5 = 0.807` vs. Full), `1 view ("id")`, `model_size=1024`.
- **Backend:** `gradio.Server` (FastAPI subclass with `GRADIO_SSR_MODE=false`) + `@spaces.GPU` scaled by tile count, SHA-256 in-memory result caching, and zero disk storage of uploaded images.
- **Frontend:** Vite + React + GSAP ScrollTrigger + `@gradio/client` (built to `static/` and served from `/`).

---

## Benchmarks

Measured locally on CPU (`torch 2.9.1+cpu`) and on the deployed Hugging Face ZeroGPU Space (`zero-a10g`). Full breakdown in [BENCHMARKS.md](BENCHMARKS.md).

| Configuration | Model Load | 1 Tile (512×512) | 4 Tiles (1024×1024) |
|---|---:|---:|---:|
| Baseline CPU (`vessel_core`, `.pth`, sequential views) | 6.80 s | 187.15 s | 725.20 s |
| Optimized CPU (`fp16 .safetensors` → fp32, batched 3-view) | 5.98 s | 168.50 s | 628.06 s |
| Quick CPU (`fold11`, 1×1024) | 5.98 s | 10.88 s | 42.21 s |
| Hash cache hit (in-memory SHA-256) | — | 0.036 s | 0.129 s |
| **ZeroGPU Space Full (`zero-a10g`)** | ~4 s Hub pull + 1 s pack | **5.32–5.75 s** | **19.29–20.51 s** |
| **ZeroGPU Space Quick (`zero-a10g`, `fold11`)** | — | **1.32–2.28 s** | — |

---

## Run Locally & Offline Mode (Your Own GPU / CPU)

If the Hugging Face Space's daily ZeroGPU quota is exhausted (or you want to run everything privately offline on your own device's GPU or CPU):

1. Place the four weight files (`fold0_best.safetensors` / `.pth`, `fold1_best.*`, `fold10_best.*`, `fold11_best.*`) into `weights/`.
2. Install Python dependencies and start the server (`python app.py` uses CUDA GPU automatically if available, otherwise CPU, and `@spaces.GPU` is a local no-op; you can also force a device with `VESSEL_DEVICE=cpu` or `VESSEL_DEVICE=cuda`):
   ```bash
   pip install -r requirements.txt
   python app.py
   ```
3. Either:
   - Open `http://127.0.0.1:7860` directly in your browser (100% offline), **or**
   - On the public website (<https://yashvarshney05-kidney-vessel-detector.hf.space/>), switch **Compute Target → Offline · Local** (default `http://127.0.0.1:7860`) and click **Connect** to run inference on your own device's GPU/CPU.
4. *(Optional)* Rebuild the frontend into `static/` after editing `frontend/`:
   ```bash
   cd frontend
   npm install
   npm run build
   ```

## Tests & Deployment

- Local equivalence, API, and Playwright UI tests:
  ```bash
  python -m pytest tests/test_equivalence.py tests/test_server_api.py tests/test_ui_e2e.py -k "not test_deployed_space_equivalence" -v
  ```
- Hugging Face ZeroGPU deployment instructions: [DEPLOY.md](DEPLOY.md)
- Original Streamlit reference app: `legacy/app.py`

---

## Credits & Disclaimer

- **Training & sample histology tiles:** HuBMAP Program (<https://hubmapconsortium.org>)
- **Anatomical & histology illustrations:** Kidney cross-section by Holly Fischer (CC BY 3.0); PAS renal corpuscle micrograph by Ed Uthman (CC BY-SA 2.0), via Wikimedia Commons

> **Research aid only:** This is not a final or diagnostic result. It is a research aid that helps you spot vessels. Please verify before relying on it.
