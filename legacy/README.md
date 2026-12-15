# Kidney vessel detector (Streamlit)

1. Put your four v2 weight files into `weights/` (exact names: `fold0_best.pth`, `fold1_best.pth`, `fold10_best.pth` = seed 0, `fold11_best.pth` = seed 1). Do not unzip them.
2. `pip install -r requirements.txt`
3. `streamlit run app.py`

A GPU is strongly recommended. On CPU the full v2 setting (4 models x 3 flips at 1280 px) takes minutes per tile; use the "Fast" preset or untick models in the sidebar.
