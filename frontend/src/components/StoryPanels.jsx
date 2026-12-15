import React, { useEffect, useRef } from "react";
import { AlertCircle, Cpu, Download, Upload } from "lucide-react";

const WHAT_WE_DO = [
  {
    num: "01",
    icon: Upload,
    title: "Upload a tile",
    body: "Drop a .tif, .png, or .jpg PAS kidney tile up to 10 MB and 2048 × 2048 px. Uploads stay in memory and are never saved to disk.",
  },
  {
    num: "02",
    icon: Cpu,
    title: "Models detect",
    body: "Full mode runs all four Mask R-CNN folds across three flip views at 1280 px on ZeroGPU. Quick mode runs one fold for rapid previews.",
  },
  {
    num: "03",
    icon: Download,
    title: "Review and download",
    body: "Pan, zoom, compare before/after with the split slider, tune confidence thresholds instantaneously, and export overlay PNG + CSV.",
  },
];

const PIPELINE_STEPS = [
  {
    tag: "INPUT",
    title: "512 × 512 PAS Tile",
    detail: "Larger images up to 2048 × 2048 are cut into 512 × 512 tiles with white edge padding.",
  },
  {
    tag: "AUGMENT",
    title: "3 Batched Views (id / h / v)",
    detail: "Original, horizontal flip, and vertical flip run together as one batch per model.",
  },
  {
    tag: "ENSEMBLE",
    title: "4 Mask R-CNN ResNet50-FPN v2 Folds",
    detail: "Folds 0, 1, 10, and 11 resize inputs to 1280 px (Full) and unflip masks back to tile space.",
  },
  {
    tag: "MERGE",
    title: "IoU Cluster Merge (0.55)",
    detail: "Overlapping masks across the 12 predictions are grouped, averaged, and thresholded at 0.40.",
  },
  {
    tag: "OUTPUT",
    title: "Polygons, PNG Preview & Table",
    detail: "Up to 100 detections per tile (min score 0.05) returned as exact contours for browser rendering.",
  },
];

export default function StoryPanels() {
  const rootRef = useRef(null);

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    if (window.matchMedia?.("(max-width: 767px)").matches) return;

    let cancelled = false;
    let ctx = null;

    async function animate() {
      const [gsapMod, scrollMod] = await Promise.all([
        import("gsap"),
        import("gsap/ScrollTrigger"),
      ]);
      if (cancelled || !rootRef.current) return;
      const gsap = gsapMod.default || gsapMod.gsap;
      const ScrollTrigger = scrollMod.ScrollTrigger || scrollMod.default;
      gsap.registerPlugin(ScrollTrigger);

      ctx = gsap.context(() => {
        gsap.from(".do-card", {
          y: 36,
          opacity: 0,
          stagger: 0.14,
          duration: 0.7,
          ease: "power2.out",
          scrollTrigger: {
            trigger: "#what-we-do",
            start: "top 78%",
            end: "top 35%",
            scrub: 0.5,
          },
        });

        gsap.from(".pipe-layer", {
          x: -28,
          opacity: 0,
          stagger: 0.12,
          duration: 0.65,
          ease: "power2.out",
          scrollTrigger: {
            trigger: "#how-it-works",
            start: "top 78%",
            end: "center 45%",
            scrub: 0.5,
          },
        });
      }, rootRef);
    }

    animate().catch(() => {});
    return () => {
      cancelled = true;
      ctx?.revert();
    };
  }, []);

  return (
    <div ref={rootRef}>
      {/* Section 4: What we do */}
      <section id="what-we-do" className="band band-dark">
        <div className="band-inner">
          <div className="band-head">
            <span className="step-index mono">03 · WHAT WE DO</span>
            <h2>Built for rapid histology inspection.</h2>
          </div>
          <div className="do-grid">
            {WHAT_WE_DO.map((item) => {
              const Icon = item.icon;
              return (
                <article key={item.num} className="do-card">
                  <div className="do-card-top">
                    <span className="mono do-num">{item.num}</span>
                    <span className="do-icon" aria-hidden="true">
                      <Icon size={18} />
                    </span>
                  </div>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 5: How it works */}
      <section id="how-it-works" className="band band-elevated">
        <div className="band-inner">
          <div className="band-head">
            <span className="step-index mono">04 · HOW IT WORKS</span>
            <h2>From tile to merged contours, layer by layer.</h2>
          </div>
          <ol className="pipeline-stack">
            {PIPELINE_STEPS.map((step, i) => (
              <li key={step.tag} className="pipe-layer">
                <div className="pipe-badge mono">
                  <span>{String(i + 1).padStart(2, "0")}</span>
                  <span>{step.tag}</span>
                </div>
                <div className="pipe-body">
                  <h3>{step.title}</h3>
                  <p>{step.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Section 6: Where it helps and where it does not (Slide-glass light surface) */}
      <section id="limits" className="band band-glass">
        <div className="band-inner">
          <div className="band-head">
            <span className="step-index mono limits-eyebrow">05 · WHERE IT HELPS &amp; LIMITS</span>
            <h2 className="limits-title">Know the scope before trusting an outline.</h2>
          </div>

          <div className="limits-grid">
            <div className="limit-card limit-good">
              <h3>Where it works best</h3>
              <ul>
                <li>512 × 512 PAS-stained human kidney tiles matching the HuBMAP magnification.</li>
                <li>Quick screening of glomerular tufts and peritubular capillaries in Full ensemble mode.</li>
                <li>Interactive threshold exploration and bounding/polygon export for research review.</li>
              </ul>
            </div>

            <div className="limit-card limit-warn">
              <div className="limit-warn-head">
                <AlertCircle size={18} aria-hidden="true" />
                <h3>Where it will do worse</h3>
              </div>
              <ul>
                <li>
                  <strong>Different magnification or stain:</strong> Trained on 512 × 512 PAS kidney tiles at one fixed magnification; other magnifications, H&amp;E slides, or non-kidney tissues will perform worse.
                </li>
                <li>
                  <strong>Tile boundaries:</strong> Larger images are split into 512 × 512 tiles, so vessels crossing a tile edge can be missed or split into separate detections.
                </li>
                <li>
                  <strong>Quick mode trade-off:</strong> Quick mode uses 1 fold (`fold11`) and 1 view at 1024 px—use Full mode for final research measurements.
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
