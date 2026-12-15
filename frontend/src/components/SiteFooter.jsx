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
            <h3>Data &amp; image credits</h3>
            <p>
              Histology training &amp; sample tiles: <strong>HuBMAP Program</strong> (
              <a href="https://hubmapconsortium.org" target="_blank" rel="noreferrer">
                hubmapconsortium.org
              </a>
              ).
            </p>
            <p>
              Kidney cross-section illustration by Holly Fischer (CC BY 3.0) &amp; PAS renal corpuscle micrograph by Ed Uthman (CC BY-SA 2.0) via Wikimedia Commons.
            </p>
          </div>

          <div className="footer-col">
            <h3>Repository</h3>
            <p>
              Source code on GitHub:{" "}
              <a
                href="https://github.com/YashVarshney005/Vessel-Scope"
                target="_blank"
                rel="noreferrer"
              >
                YashVarshney005/Vessel-Scope
              </a>
            </p>
          </div>
        </div>

        <div className="footer-disclaimer" role="note">
          This is not a final or diagnostic result. It is a research aid that helps you spot vessels. Please verify before relying on it.
        </div>
      </div>
    </footer>
  );
}
