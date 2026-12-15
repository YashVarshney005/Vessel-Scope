import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Layers } from "lucide-react";
import heroSample from "../data/heroSampleDetections.json";

function canAnimateScroll() {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  if (window.matchMedia?.("(max-width: 767px)").matches) return false;
  return true;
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
  const bgLayerRef = useRef(null);
  const kidneyCardRef = useRef(null);
  const tissueCardRef = useRef(null);
  const tileFrameRef = useRef(null);
  const vesselPathsRef = useRef([]);
  const vesselFillsRef = useRef([]);

  const [animatedMode] = useState(() => canAnimateScroll());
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
    if (!animatedMode) {
      setDrawnCount(heroSample.shown_count);
      return;
    }

    let cancelled = false;
    let gsapCtx = null;

    async function setup() {
      try {
        const [gsapMod, scrollMod] = await Promise.all([
          import("gsap"),
          import("gsap/ScrollTrigger"),
        ]);
        if (cancelled) return;

        const gsap = gsapMod.default || gsapMod.gsap;
        const ScrollTrigger = scrollMod.ScrollTrigger || scrollMod.default;
        gsap.registerPlugin(ScrollTrigger);

        gsapCtx = gsap.context(() => {
          // Parallax microscopy background drift
          if (bgLayerRef.current) {
            gsap.to(bgLayerRef.current, {
              yPercent: -14,
              ease: "none",
              scrollTrigger: {
                trigger: storyRootRef.current,
                start: "top top",
                end: "bottom bottom",
                scrub: 0.6,
              },
            });
          }

          // Section 1 (#hero): 3D-tilted Kidney cross-section rotates & zooms toward renal cortex
          if (kidneyCardRef.current) {
            gsap.fromTo(
              kidneyCardRef.current,
              {
                opacity: 1,
                scale: 1,
                rotateY: -10,
                rotateX: 5,
                y: 0,
              },
              {
                opacity: 0,
                scale: 1.28,
                rotateY: 14,
                rotateX: -6,
                y: -36,
                ease: "power1.inOut",
                scrollTrigger: {
                  trigger: "#tissue",
                  start: "top 88%",
                  end: "center center",
                  scrub: 0.55,
                },
              }
            );
          }

          // Section 2 (#tissue): PAS Renal Corpuscle micrograph unfolds in 3D as user scrolls through section 2
          if (tissueCardRef.current) {
            const tissueTl = gsap.timeline({
              scrollTrigger: {
                trigger: "#tissue",
                start: "top 85%",
                end: "bottom 35%",
                scrub: 0.55,
              },
            });
            tissueTl
              .fromTo(
                tissueCardRef.current,
                { opacity: 0, scale: 0.72, rotateX: 28, rotateY: -14, y: 48 },
                { opacity: 1, scale: 1, rotateX: 4, rotateY: 0, y: 0, duration: 0.5, ease: "power2.out" }
              )
              .to(
                tissueCardRef.current,
                { opacity: 0, scale: 1.18, rotateX: -10, y: -24, duration: 0.5, ease: "power1.in" },
                0.62
              );
          }

          // Section 3 (#vessels): Flat 512x512 PAS tile opens and vessel contours draw themselves
          if (tileFrameRef.current) {
            gsap.fromTo(
              tileFrameRef.current,
              { opacity: 0, scale: 0.78, rotateX: 24, y: 40 },
              {
                opacity: 1,
                scale: 1,
                rotateX: 0,
                y: 0,
                ease: "power2.out",
                scrollTrigger: {
                  trigger: "#vessels",
                  start: "top 85%",
                  end: "top 40%",
                  scrub: 0.5,
                },
              }
            );
          }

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
                start: "top 68%",
                end: "center 28%",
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
                opacity: 0.25,
                stagger: 0.03,
                duration: 0.35,
                ease: "none",
              },
              0.35
            );
          }
        }, storyRootRef);
      } catch {
        setDrawnCount(heroSample.shown_count);
      }
    }

    setup();

    return () => {
      cancelled = true;
      gsapCtx?.revert();
    };
  }, [animatedMode]);

  return (
    <div className="story-container" ref={storyRootRef}>
      <div className="story-bg-photo" ref={bgLayerRef} aria-hidden="true" />
      <div className="story-bg-veil" aria-hidden="true" />

      <div className="story-columns">
        {/* Sticky 3D-Perspective Visual Stage (Sections 1, 2, and 3) */}
        <div className="story-stage-col">
          <div className="story-stage-sticky">
            {/* Layer 1 (Section 1): Anatomical Kidney Cross-Section */}
            <div
              ref={kidneyCardRef}
              className={`stage-card kidney-stage-card ${!animatedMode ? "is-static-card" : ""}`}
            >
              <div className="stage-card-chrome">
                <span className="stage-pill stage-pill-cobalt">01 · Renal Anatomy</span>
                <span className="mono stage-sub">Cortex &amp; Arcuate Vessels</span>
              </div>
              <div className="kidney-artwork-wrap">
                <img
                  src="/images/Kidney_Cross_Section.png"
                  alt="Anatomical cross-section of a human kidney showing cortical blood vessels"
                  className="kidney-artwork-img"
                />
              </div>
            </div>

            {/* Layer 2 (Section 2): High-mag PAS Glomerulus Micrograph */}
            <div
              ref={tissueCardRef}
              className={`stage-card tissue-stage-card ${!animatedMode ? "is-static-card" : ""}`}
            >
              <div className="stage-card-chrome">
                <span className="stage-pill stage-pill-teal">02 · PAS Histology</span>
                <span className="mono stage-sub">Glomerular &amp; Tubular Cortex</span>
              </div>
              <div className="tissue-artwork-wrap">
                <img
                  src="/images/Renal_corpuscle.jpg"
                  alt="PAS-stained kidney cortex micrograph showing a renal corpuscle and basement membranes"
                  className="tissue-artwork-img"
                />
              </div>
            </div>

            {/* Layer 3 (Section 3): 512x512 HuBMAP Tile + Real Ensemble Vessel Outlines */}
            <div
              ref={tileFrameRef}
              className={`hero-tile-frame ${!animatedMode ? "is-static-visible" : ""}`}
            >
              <div className="tile-chrome">
                <span className="stage-pill stage-pill-crimson">03 · Model Outlines</span>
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
                        fill="#0D9488"
                        opacity={animatedMode ? 0 : 0.25}
                      />
                      <path
                        ref={(el) => {
                          vesselPathsRef.current[idx] = el;
                        }}
                        d={det.pathD}
                        fill="none"
                        stroke="#C8F031"
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        data-dash={det.dashLen}
                        strokeDasharray={animatedMode ? det.dashLen : undefined}
                        strokeDashoffset={animatedMode ? det.dashLen : 0}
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
              Kidney cross-section illustration: Holly Fischer (CC BY 3.0) · Micrograph: Ed Uthman (CC BY-SA 2.0).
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
              Scroll down as the cortical vasculature opens into microscopic PAS tissue ready for multi-view inference.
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
