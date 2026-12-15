import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Layers } from "lucide-react";
import heroSample from "../data/heroSampleDetections.json";

function canRunInteractive3D() {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  if (window.matchMedia?.("(max-width: 767px)").matches) return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") || canvas.getContext("webgl"))
    );
  } catch {
    return false;
  }
}

function polygonsToSvgPath(polygons) {
  return polygons
    .map((poly) => {
      if (!poly || poly.length < 3) return "";
      const cmds = poly.map((pt, idx) => `${idx === 0 ? "M" : "L"}${pt[0]},${pt[1]}`);
      return `${cmds.join(" ")} Z`;
    })
    .filter(Boolean)
    .join(" ");
}

export default function KidneyStory() {
  const storyRootRef = useRef(null);
  const glCanvasRef = useRef(null);
  const gridLayerRef = useRef(null);
  const tileFrameRef = useRef(null);
  const vesselPathsRef = useRef([]);
  const vesselFillsRef = useRef([]);

  const [use3D, setUse3D] = useState(() => canRunInteractive3D());
  const [glbReady, setGlbReady] = useState(false);
  const [drawnCount, setDrawnCount] = useState(heroSample.shown_count);

  const vesselItems = useMemo(
    () =>
      heroSample.detections.map((d) => ({
        ...d,
        pathD: polygonsToSvgPath(d.polygons),
        dashLen: Math.max(40, Math.ceil(d.perimeter || 200)),
      })),
    []
  );

  useEffect(() => {
    if (!use3D) {
      setDrawnCount(heroSample.shown_count);
      return;
    }

    let cancelled = false;
    let stageController = null;
    let gsapCtx = null;

    async function setup() {
      try {
        const [{ initKidneyStage }, gsapMod, scrollMod] = await Promise.all([
          import("../three/kidneyStage.js"),
          import("gsap"),
          import("gsap/ScrollTrigger"),
        ]);
        if (cancelled) return;

        const gsap = gsapMod.default || gsapMod.gsap;
        const ScrollTrigger = scrollMod.ScrollTrigger || scrollMod.default;
        gsap.registerPlugin(ScrollTrigger);

        if (glCanvasRef.current) {
          stageController = await initKidneyStage(glCanvasRef.current, {
            onLoaded: () => {
              if (!cancelled) setGlbReady(true);
            },
            onError: () => {
              if (!cancelled) setUse3D(false);
            },
          });
        }
        if (cancelled || !stageController) return;

        const progressState = { hero: 0, dive: 0 };

        gsapCtx = gsap.context(() => {
          // Parallax depth layer for background microscope reticle
          if (gridLayerRef.current) {
            gsap.to(gridLayerRef.current, {
              yPercent: -18,
              ease: "none",
              scrollTrigger: {
                trigger: storyRootRef.current,
                start: "top top",
                end: "bottom bottom",
                scrub: 0.6,
              },
            });
          }

          // Section 1: Hero kidney rotation tied to scroll
          ScrollTrigger.create({
            trigger: "#hero",
            start: "top top",
            end: "bottom top",
            scrub: 0.5,
            onUpdate: (self) => {
              progressState.hero = self.progress;
              stageController?.setProgress(progressState);
            },
          });

          // Section 2: Dive into kidney -> flat PAS tile opens
          if (tileFrameRef.current) {
            gsap.fromTo(
              tileFrameRef.current,
              {
                opacity: 0,
                scale: 0.42,
                rotateX: 38,
                rotateY: -16,
                y: 44,
              },
              {
                opacity: 1,
                scale: 1,
                rotateX: 0,
                rotateY: 0,
                y: 0,
                ease: "power2.out",
                scrollTrigger: {
                  trigger: "#tissue",
                  start: "top 80%",
                  end: "center center",
                  scrub: 0.6,
                  onUpdate: (self) => {
                    progressState.dive = self.progress;
                    stageController?.setProgress(progressState);
                  },
                },
              }
            );
          }

          // Section 3: Real model vessel outlines draw onto tile as user scrolls
          const strokeEls = vesselPathsRef.current.filter(Boolean);
          const fillEls = vesselFillsRef.current.filter(Boolean);
          if (strokeEls.length > 0) {
            gsap.set(strokeEls, {
              strokeDashoffset: (i) => Number(strokeEls[i].dataset.dash || 200),
            });
            gsap.set(fillEls, { opacity: 0 });

            const tl = gsap.timeline({
              scrollTrigger: {
                trigger: "#vessels",
                start: "top 75%",
                end: "center 30%",
                scrub: 0.5,
                onUpdate: (self) => {
                  const approx = Math.round(self.progress * heroSample.shown_count);
                  setDrawnCount(approx);
                },
              },
            });

            tl.to(strokeEls, {
              strokeDashoffset: 0,
              stagger: 0.04,
              duration: 0.85,
              ease: "none",
            }).to(
              fillEls,
              {
                opacity: 0.24,
                stagger: 0.03,
                duration: 0.35,
                ease: "none",
              },
              0.35
            );
          }
        }, storyRootRef);
      } catch {
        if (!cancelled) setUse3D(false);
      }
    }

    setup();

    return () => {
      cancelled = true;
      gsapCtx?.revert();
      stageController?.destroy();
    };
  }, [use3D]);

  return (
    <div className="story-container" ref={storyRootRef}>
      <div className="story-grid-layer" ref={gridLayerRef} aria-hidden="true" />

      <div className="story-columns">
        {/* Sticky Visual Stage (3D Kidney -> Flat PAS Tile -> Real Vessel Outlines) */}
        <div className="story-stage-col">
          <div className="story-stage-sticky">
            {use3D ? (
              <div className="webgl-wrap">
                <canvas
                  ref={glCanvasRef}
                  className={`kidney-canvas ${glbReady ? "is-ready" : ""}`}
                  aria-label="Interactive 3D HuBMAP kidney model"
                />
                {!glbReady && (
                  <div className="stage-loading">Loading 3D kidney anatomy…</div>
                )}
              </div>
            ) : (
              <div className="static-organ-backdrop" aria-hidden="true">
                <div className="static-organ-ring" />
                <span className="static-organ-tag">HuBMAP Kidney Cortex</span>
              </div>
            )}

            {/* Flat PAS tile + real model SVG outlines (Section 2 & 3 target) */}
            <div
              ref={tileFrameRef}
              className={`hero-tile-frame ${!use3D ? "is-static-visible" : ""}`}
            >
              <div className="tile-chrome">
                <span className="mono">512 × 512 px · PAS Stain</span>
                <span className="mono tile-count">
                  {drawnCount}/{heroSample.shown_count} vessels
                </span>
              </div>

              <div className="tile-stage-media">
                <img
                  src="/samples/hubmap_trn_0006ff2aa7cd.png"
                  alt="PAS-stained human kidney histology tile from HuBMAP"
                  width={512}
                  height={512}
                />
                <svg
                  className="tile-vessel-svg"
                  viewBox={`0 0 ${heroSample.width} ${heroSample.height}`}
                  aria-hidden="true"
                >
                  {vesselItems.map((det, idx) => (
                    <g key={det.id}>
                      <path
                        ref={(el) => {
                          vesselFillsRef.current[idx] = el;
                        }}
                        d={det.pathD}
                        fill="#C8F031"
                        opacity={use3D ? 0 : 0.22}
                      />
                      <path
                        ref={(el) => {
                          vesselPathsRef.current[idx] = el;
                        }}
                        d={det.pathD}
                        fill="none"
                        stroke="#C8F031"
                        strokeWidth={2.3}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        data-dash={det.dashLen}
                        strokeDasharray={use3D ? det.dashLen : undefined}
                        strokeDashoffset={use3D ? det.dashLen : 0}
                      />
                    </g>
                  ))}
                </svg>
              </div>
            </div>
          </div>
        </div>

        {/* Scrolling Narrative Column */}
        <div className="story-steps-col">
          {/* Section 1: Hero */}
          <section id="hero" className="story-step hero-step">
            <span className="step-eyebrow">HuBMAP Microvasculature Segmentation</span>
            <h1 className="hero-title">
              Spot blood vessels inside PAS kidney tiles.
            </h1>
            <p className="hero-lead">
              A four-model Mask R-CNN ensemble trained on 512 × 512 HuBMAP kidney histology tiles to outline capillaries, arterioles, and venules.
            </p>
            <div className="hero-cta-row">
              <a href="#tool" className="btn-hero-cta">
                <span>Mark my image</span>
                <ArrowDown size={17} aria-hidden="true" />
              </a>
              <a href="#how-it-works" className="btn-hero-ghost">
                <Layers size={16} aria-hidden="true" />
                <span>How it works</span>
              </a>
            </div>
            <p className="hero-credit">
              3D kidney reference: HuBMAP 3D Reference Object Library (VH_F_Kidney_L, CC BY 4.0).
            </p>
          </section>

          {/* Section 2: Into the tissue */}
          <section id="tissue" className="story-step">
            <span className="step-index mono">01 · INTO THE TISSUE</span>
            <h2>From whole kidney anatomy to a single 512 × 512 PAS field.</h2>
            <p>
              Whole-slide kidney biopsies span gigapixels. Our model works at high-power cortical resolution, inspecting 512 × 512 pixel fields stained with Periodic Acid–Schiff (PAS) to highlight basement membranes in magenta and nuclei in haematoxylin blue.
            </p>
            <p className="step-detail">
              Scroll down as the 3D kidney cortex opens into a flat histology tile ready for multi-view inference.
            </p>
          </section>

          {/* Section 3: Vessels appear */}
          <section id="vessels" className="story-step">
            <span className="step-index mono">02 · VESSELS APPEAR</span>
            <h2>Real ensemble outlines, traced straight onto the slide.</h2>
            <p>
              The contours appearing on the tile are actual Full-mode predictions on HuBMAP sample{" "}
              <code className="inline-code">0006ff2aa7cd</code> ({heroSample.shown_count} vessels at
              confidence ≥ {heroSample.min_score_shown.toFixed(2)}, out of{" "}
              {heroSample.total_candidates} candidates).
            </p>
            <p className="step-detail">
              Because overlays are returned as polygons, adjusting confidence, fill opacity, and outline thickness in the workspace below is instantaneous.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
