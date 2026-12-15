---
title: VesselScope — Kidney Vessel Detector
emoji: 🔬
colorFrom: green
colorTo: pink
sdk: gradio
sdk_version: "6.33.0"
app_file: app.py
pinned: false
---

# VesselScope — HuBMAP Kidney PAS Vessel Detector

**Live App:** <https://yashvarshney05-kidney-vessel-detector.hf.space/>  
**Source:** <https://github.com/YashVarshney005/Vessel-Scope>

Outlines blood vessels (capillaries, arterioles, venules) in PAS-stained human kidney tiles using a 4-fold **Mask R-CNN ResNet50-FPN v2** ensemble with flip test-time augmentation.

## Run locally (CPU or GPU)

1. Place the four weight files (`fold0_best.safetensors` / `.pth`, `fold1_best.*`, `fold10_best.*`, `fold11_best.*`) into `weights/`.
2. Install Python dependencies:
   ```bash
   pip install -r requirements.txt
   ```
3. Launch the server:
   ```bash
   python app.py
   ```
   Open `http://127.0.0.1:7860`.

## Frontend development

The built frontend is committed in `static/` and served directly by `app.py` (`gradio.Server`). To rebuild after editing `frontend/`:

```bash
cd frontend
npm install
npm run build
```

## Benchmarks & Deployment

- Local benchmarks and Quick-fold selection: [BENCHMARKS.md](BENCHMARKS.md)
- Hugging Face ZeroGPU Space deployment instructions: [DEPLOY.md](DEPLOY.md)
- Original Streamlit reference app: `legacy/app.py`

> **Research aid disclaimer:** This is not a final or diagnostic result. It is a research aid that helps you spot vessels. Please verify before relying on it.
