import React from "react";

export default function SiteFooter() {
  return (
    <footer id="footer" className="site-footer">
      <div className="footer-inner">
        <div className="footer-grid">
          <div className="footer-col">
            <h3>VesselScope</h3>
            <p>
              Public research interface for outlining microvascular structures in PAS-stained human kidney tiles.
            </p>
            <ul className="footer-links">
              <li><a href="#hero">About</a></li>
              <li><a href="#how-it-works">How it works</a></li>
              <li><a href="#limits">Limitations</a></li>
              <li><a href="#tool">Marking tool</a></li>
            </ul>
          </div>

          <div className="footer-col">
            <h3>Model details</h3>
            <p>
              4-fold <strong>Mask R-CNN ResNet50-FPN v2</strong> ensemble (`fold0`, `fold1`, `fold10`, `fold11`), stored as fp16 `.safetensors` and evaluated in fp32 with v2 settings: input size 1280 px, views `id / h / v`, mask threshold `0.4`, merge IoU `0.55`, min score `0.05`, max detections `100` per tile.
            </p>
          </div>

          <div className="footer-col">
            <h3>Data &amp; 3D credits</h3>
            <p>
              Histology training &amp; sample tiles: <strong>HuBMAP Program</strong> (
              <a href="https://hubmapconsortium.org" target="_blank" rel="noreferrer">
                hubmapconsortium.org
              </a>
              ).
            </p>
            <p>
              3D kidney reference mesh (`VH_F_Kidney_L.glb`): HuBMAP 3D Reference Object Library (
              <a href="https://humanatlas.io" target="_blank" rel="noreferrer">
                humanatlas.io
              </a>
              ), licensed under <strong>CC BY 4.0</strong>.
            </p>
          </div>

          <div className="footer-col">
            <h3>Links</h3>
            <p>GitHub: <span className="mono">[TODO]</span></p>
            <p>Contact: <span className="mono">[TODO]</span></p>
          </div>
        </div>

        <div className="footer-disclaimer" role="note">
          This is not a final or diagnostic result. It is a research aid that helps you spot vessels. Please verify before relying on it.
        </div>
      </div>
    </footer>
  );
}
