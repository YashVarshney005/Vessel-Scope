import io, time
from pathlib import Path
import numpy as np
import pandas as pd
import cv2
import streamlit as st
import vessel_core as vc

st.set_page_config(page_title="Kidney vessel detector", page_icon="🩸", layout="wide")
HERE = Path(__file__).parent
st.title("Blood-vessel detector (HuBMAP kidney PAS tiles)")
st.caption("Mask R-CNN ensemble with flip test-time augmentation. Upload a PAS-stained kidney tile and the vessels are outlined.")

# ------------------------------- sidebar -----------------------------------------------------------------------------
wfiles = vc.find_weights(HERE / "weights")
with st.sidebar:
    st.header("Models")
    if not wfiles:
        st.error("No weights found. Put fold0_best.pth, fold1_best.pth, fold10_best.pth and fold11_best.pth into the `weights/` folder next to app.py.")
        st.stop()
    chosen = [p for p in wfiles if st.checkbox(Path(p).name, value=True, key=p)]
    st.caption(f"device: **{vc.DEVICE.type}**" + ("  (CPU: expect ~1-3 minutes per 512x512 tile with all models)" if vc.DEVICE.type == "cpu" else ""))
    st.header("Detection settings")
    preset = st.radio("Preset", ["v2 submission settings", "Fast (1 view, smaller input)", "Custom"], index=0)
    if preset.startswith("v2"):
        tta, size, thr, min_score = vc.V2["tta"], vc.V2["model_size"], vc.V2["mask_thr"], vc.V2["min_score"]
    elif preset.startswith("Fast"):
        tta, size, thr, min_score = ("id",), 1024, vc.V2["mask_thr"], vc.V2["min_score"]
    else:
        tta = tuple(st.multiselect("Views per model (flips)", ["id", "h", "v", "hv"], default=["id", "h", "v"])) or ("id",)
        size = st.select_slider("Model input size", [512, 768, 1024, 1280, 1536], value=1280)
        thr = st.slider("Mask threshold", 0.2, 0.7, 0.4, 0.05)
        min_score = st.slider("Min. confidence to keep a detection", 0.01, 0.9, 0.05, 0.01)
    st.caption(f"views {tta} | input {size} px | mask threshold {thr} | min confidence {min_score}")
    st.header("Display")
    shown_min = st.slider("Show detections above confidence", 0.0, 1.0, 0.30, 0.01,
                          help="Only changes what is drawn / exported, not the detection run.")
    fill = st.slider("Fill opacity", 0.0, 0.8, 0.3, 0.05)
    thick = st.slider("Outline thickness", 1, 5, 2)
    labels = st.checkbox("Show confidence numbers", value=False)


@st.cache_resource(show_spinner="Loading models...")
def get_models(paths, size):
    return vc.load_models(list(paths), size)


# ------------------------------- input ------------------------------------------------------------------------------
up = st.file_uploader("Upload a tile (.tif, .png, .jpg)", type=["tif", "tiff", "png", "jpg", "jpeg"])
if up is None:
    st.info("Upload a 512x512 PAS kidney tile to start. Larger images are cut into 512x512 tiles automatically.")
    st.stop()
bgr = cv2.imdecode(np.frombuffer(up.getvalue(), np.uint8), cv2.IMREAD_COLOR)
if bgr is None:
    st.error("Could not read that image."); st.stop()
img = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
h, w = img.shape[:2]
n_tiles = len(vc.tile_grid(h, w))
st.write(f"Image: **{w} x {h}** px -> {n_tiles} tile(s) of 512 x 512")
if (h, w) != (512, 512):
    st.warning("The model was trained on 512 x 512 tiles at one fixed magnification. Other sizes are processed tile by tile, "
               "so vessels cut by a tile edge can be missed or split, and images at a different magnification will do worse.")
if not chosen:
    st.warning("Select at least one model in the sidebar."); st.stop()

key = (up.name, up.size, tuple(chosen), tta, size, thr, min_score)
if st.button("Detect vessels", type="primary") or st.session_state.get("key") == key:
    if st.session_state.get("key") != key:
        models = get_models(tuple(chosen), size)
        bar, t0 = st.progress(0.0, text="Running the models..."), time.time()
        masks, scores = vc.detect(img, models, tta=tta, model_size=size, mask_thr=thr, min_score=min_score,
                                  progress=lambda f: bar.progress(f, text=f"Running the models... {int(f * 100)}%"))
        bar.empty()
        st.session_state.update(key=key, masks=masks, scores=scores, secs=time.time() - t0)
    masks, scores = st.session_state["masks"], st.session_state["scores"]
    keep = scores >= shown_min
    pm, ps = masks[keep], scores[keep]
    over = vc.draw_overlay(img, pm, ps, fill, thick, labels)
    c1, c2 = st.columns(2)
    c1.image(img, caption="Input", use_container_width=True)
    c2.image(over, caption=f"{len(ps)} vessel(s) shown (confidence >= {shown_min:.2f}); {len(scores)} detections in total", use_container_width=True)
    st.caption(f"Run time: {st.session_state['secs']:.0f} s with {len(chosen)} model(s) x {len(tta)} view(s).")
    if len(ps):
        df = pd.DataFrame(vc.detections_table(pm, ps))
        with st.expander("Detections table", expanded=False):
            st.dataframe(df, use_container_width=True, hide_index=True)
        d1, d2 = st.columns(2)
        ok, png = cv2.imencode(".png", cv2.cvtColor(over, cv2.COLOR_RGB2BGR))
        d1.download_button("Download overlay (PNG)", png.tobytes(), "vessels_overlay.png", "image/png")
        d2.download_button("Download table (CSV)", df.to_csv(index=False).encode(), "vessels.csv", "text/csv")
    else:
        st.info("No vessels above that confidence. Lower 'Show detections above confidence' in the sidebar.")
