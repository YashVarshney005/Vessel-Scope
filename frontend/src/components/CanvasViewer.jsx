import React, { useCallback, useEffect, useRef, useState } from "react";
import { Maximize2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { drawDetectionsOnContext } from "../utils/exportUtils";

function pointInPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export default function CanvasViewer({
  previewPngUrl,
  width,
  height,
  detections,
  fillOpacity,
  outlineThickness,
  showScores,
  hoveredId,
  selectedId,
  onHoverId,
  onSelectId,
  busy,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const imageRef = useRef(null);
  const [imageReady, setImageReady] = useState(false);

  // Viewport transform: image coordinate -> canvas coordinate = offset + img * scale
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [splitRatio, setSplitRatio] = useState(1.0); // 1.0 = full overlay visible, 0.0 = raw input, 0.5 = 50/50 split
  const [draggingMode, setDraggingMode] = useState(null); // "pan" | "split" | null
  const dragStartRef = useRef({ clientX: 0, clientY: 0, viewX: 0, viewY: 0, moved: false });

  const fitToContainer = useCallback(() => {
    const el = containerRef.current;
    if (!el || !width || !height) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const pad = 20;
    const scale = Math.min((rect.width - pad * 2) / width, (rect.height - pad * 2) / height, 2.5);
    const x = (rect.width - width * scale) / 2;
    const y = (rect.height - height * scale) / 2;
    setView({ scale, x, y });
  }, [width, height]);

  useEffect(() => {
    if (!previewPngUrl) {
      imageRef.current = null;
      setImageReady(false);
      return;
    }
    let cancelled = false;
    setImageReady(false);
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      imageRef.current = img;
      setImageReady(true);
      fitToContainer();
      setSplitRatio(0.72); // Start with split slightly left so user immediately sees before/after capability + vessels
    };
    img.src = previewPngUrl;
    return () => {
      cancelled = true;
    };
  }, [previewPngUrl, fitToContainer]);

  // Refit on container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (imageRef.current) fitToContainer();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [fitToContainer]);

  const drawScene = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    const img = imageRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.max(1, Math.floor(rect.width));
    const ch = Math.max(1, Math.floor(rect.height));

    if (canvas.width !== Math.floor(cw * dpr) || canvas.height !== Math.floor(ch * dpr)) {
      canvas.width = Math.floor(cw * dpr);
      canvas.height = Math.floor(ch * dpr);
      canvas.style.width = `${cw}px`;
      canvas.style.height = `${ch}px`;
    }

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    if (!img || !imageReady) return;

    // Subtle dark microscope backdrop grid
    ctx.fillStyle = "#081411";
    ctx.fillRect(0, 0, cw, ch);

    const splitX = Math.round(cw * (1 - splitRatio));

    // 1) Draw base PAS tile
    ctx.save();
    ctx.translate(view.x, view.y);
    ctx.scale(view.scale, view.scale);
    ctx.imageSmoothingEnabled = view.scale < 2;
    ctx.drawImage(img, 0, 0, width, height);
    ctx.restore();

    // 2) Draw vessel polygon overlay to the RIGHT of splitX (After region)
    if (splitRatio > 0 && detections && detections.length > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(splitX, 0, cw - splitX, ch);
      ctx.clip();

      ctx.translate(view.x, view.y);
      ctx.scale(view.scale, view.scale);
      drawDetectionsOnContext(ctx, detections, {
        fillOpacity,
        outlineThickness,
        showScores,
        hoveredId,
        selectedId,
        scale: view.scale,
      });
      ctx.restore();
    }
  }, [
    imageReady,
    view,
    width,
    height,
    splitRatio,
    detections,
    fillOpacity,
    outlineThickness,
    showScores,
    hoveredId,
    selectedId,
  ]);

  useEffect(() => {
    const id = requestAnimationFrame(drawScene);
    return () => cancelAnimationFrame(id);
  }, [drawScene]);

  const zoomAt = useCallback(
    (factor, anchorX, anchorY) => {
      setView((prev) => {
        const nextScale = Math.min(10, Math.max(0.25, prev.scale * factor));
        const ratio = nextScale / prev.scale;
        return {
          scale: nextScale,
          x: anchorX - (anchorX - prev.x) * ratio,
          y: anchorY - (anchorY - prev.y) * ratio,
        };
      });
    },
    []
  );

  const handleWheel = (e) => {
    if (!imageReady) return;
    e.preventDefault();
    const rect = containerRef.current.getBoundingClientRect();
    const ax = e.clientX - rect.left;
    const ay = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    zoomAt(factor, ax, ay);
  };

  const clientToImageCoords = (clientX, clientY) => {
    const rect = containerRef.current.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    return {
      ix: (cx - view.x) / view.scale,
      iy: (cy - view.y) / view.scale,
      cx,
      rectWidth: rect.width,
    };
  };

  const findHitDetection = (ix, iy) => {
    if (!detections) return null;
    // Search smallest/highest-score or reverse order; return topmost matching vessel
    for (const det of detections) {
      const [x0, y0, x1, y1] = det.bbox;
      if (ix < x0 || ix > x1 || iy < y0 || iy > y1) continue;
      for (const poly of det.polygons) {
        if (poly.length >= 3 && pointInPolygon(ix, iy, poly)) {
          return det.id;
        }
      }
    }
    return null;
  };

  const handlePointerDown = (e) => {
    if (!imageReady) return;
    if (e.target.closest("[data-split-handle]")) {
      setDraggingMode("split");
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    setDraggingMode("pan");
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      viewX: view.x,
      viewY: view.y,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e) => {
    if (!imageReady) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (draggingMode === "split") {
      const rel = (e.clientX - rect.left) / Math.max(1, rect.width);
      const nextRatio = Math.min(1, Math.max(0, 1 - rel));
      setSplitRatio(nextRatio);
      return;
    }
    if (draggingMode === "pan") {
      const dx = e.clientX - dragStartRef.current.clientX;
      const dy = e.clientY - dragStartRef.current.clientY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        dragStartRef.current.moved = true;
      }
      setView((prev) => ({
        ...prev,
        x: dragStartRef.current.viewX + dx,
        y: dragStartRef.current.viewY + dy,
      }));
      return;
    }

    const { ix, iy } = clientToImageCoords(e.clientX, e.clientY);
    const hitId = findHitDetection(ix, iy);
    if (hitId !== hoveredId) {
      onHoverId?.(hitId);
    }
  };

  const handlePointerUp = (e) => {
    if (draggingMode === "pan" && !dragStartRef.current.moved) {
      const { ix, iy } = clientToImageCoords(e.clientX, e.clientY);
      const hitId = findHitDetection(ix, iy);
      onSelectId?.(hitId === selectedId ? null : hitId);
    }
    setDraggingMode(null);
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleKeyDown = (e) => {
    if (!imageReady) return;
    const rect = containerRef.current.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      zoomAt(1.2, cx, cy);
    } else if (e.key === "-") {
      e.preventDefault();
      zoomAt(1 / 1.2, cx, cy);
    } else if (e.key === "0") {
      e.preventDefault();
      fitToContainer();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setView((v) => ({ ...v, x: v.x + 32 }));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setView((v) => ({ ...v, x: v.x - 32 }));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setView((v) => ({ ...v, y: v.y + 32 }));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setView((v) => ({ ...v, y: v.y - 32 }));
    }
  };

  const dividerLeftPercent = (1 - splitRatio) * 100;

  return (
    <div className="canvas-shell">
      <div className="canvas-toolbar">
        <div className="toolbar-group" role="group" aria-label="Zoom and view controls">
          <button
            type="button"
            className="tool-btn"
            onClick={() => {
              const r = containerRef.current?.getBoundingClientRect();
              if (r) zoomAt(1.25, r.width / 2, r.height / 2);
            }}
            disabled={!imageReady}
            aria-label="Zoom in"
            title="Zoom in (+)"
          >
            <ZoomIn size={16} />
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={() => {
              const r = containerRef.current?.getBoundingClientRect();
              if (r) zoomAt(1 / 1.25, r.width / 2, r.height / 2);
            }}
            disabled={!imageReady}
            aria-label="Zoom out"
            title="Zoom out (-)"
          >
            <ZoomOut size={16} />
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={fitToContainer}
            disabled={!imageReady}
            aria-label="Reset zoom to fit"
            title="Fit tile (0)"
          >
            <Maximize2 size={16} />
            <span>{Math.round(view.scale * 100)}%</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={() => setSplitRatio(1)}
            disabled={!imageReady}
            aria-label="Show full overlay"
            title="Show 100% overlay"
          >
            <RotateCcw size={15} />
            <span>Full overlay</span>
          </button>
        </div>

        <label className="split-range-control">
          <span>Before / After</span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(splitRatio * 100)}
            onChange={(e) => setSplitRatio(Number(e.target.value) / 100)}
            disabled={!imageReady}
            aria-label="Overlay reveal percentage"
          />
        </label>
      </div>

      <div
        ref={containerRef}
        className={`canvas-viewport ${draggingMode === "pan" ? "is-panning" : ""}`}
        tabIndex={0}
        role="application"
        aria-label="PAS kidney tile canvas. Drag to pan, scroll to zoom, or use arrow and plus/minus keys."
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => onHoverId?.(null)}
        onKeyDown={handleKeyDown}
      >
        <canvas ref={canvasRef} className="vessel-canvas" />

        {!previewPngUrl && !busy && (
          <div className="canvas-empty">
            <p className="canvas-empty-title">No tile loaded</p>
            <p className="canvas-empty-sub">
              Drop a PAS-stained kidney tile above or pick one of the three HuBMAP samples to inspect vessel outlines.
            </p>
          </div>
        )}

        {imageReady && (
          <>
            <div className="split-badge split-badge-left" aria-hidden="true">
              Input PAS
            </div>
            <div className="split-badge split-badge-right" aria-hidden="true">
              Detected vessels
            </div>
            <div
              className="split-divider"
              style={{ left: `${dividerLeftPercent}%` }}
              data-split-handle
              role="separator"
              aria-orientation="vertical"
              aria-label="Drag to compare raw tile and vessel outlines"
            >
              <div className="split-handle" data-split-handle>
                <span aria-hidden="true">↔</span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
