import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  FileSpreadsheet,
  Laptop,
  Loader2,
  RefreshCw,
  Sparkles,
  Upload,
  Zap,
} from "lucide-react";
import {
  DEFAULT_LOCAL_URL,
  SAMPLE_TILES,
  detectVessels,
  normalizeBaseUrl,
  probeEndpoint,
  validateFileMeta,
} from "../api/vesselClient";
import { exportDetectionsCsv, exportOverlayPng } from "../utils/exportUtils";
import CanvasViewer from "./CanvasViewer";
import DetectionsTable from "./DetectionsTable";

const DISCLAIMER_TEXT =
  "This is not a final or diagnostic result. It is a research aid that helps you spot vessels. Please verify before relying on it.";

const OFFLINE_RUN_CMD =
  "git clone https://github.com/YashVarshney005/Vessel-Scope && cd Vessel-Scope && pip install -r requirements.txt && python app.py";

function getInitialTarget() {
  if (typeof window === "undefined") return "cloud";
  try {
    const saved = window.localStorage.getItem("vesselscope-compute-target");
    if (saved === "offline" || saved === "cloud") return saved;
  } catch {
    // ignore storage errors
  }
  return "cloud";
}

function getInitialLocalUrl() {
  if (typeof window === "undefined") return DEFAULT_LOCAL_URL;
  try {
    const saved = window.localStorage.getItem("vesselscope-local-url");
    if (saved) return saved;
  } catch {
    // ignore storage errors
  }
  const host = window.location.hostname;
  if (host === "127.0.0.1" || host === "localhost") {
    return window.location.origin;
  }
  return DEFAULT_LOCAL_URL;
}

export default function MarkingWorkspace() {
  const fileInputRef = useRef(null);

  const [computeTarget, setComputeTarget] = useState(getInitialTarget); // "cloud" | "offline"
  const [localUrl, setLocalUrl] = useState(getInitialLocalUrl);
  const [localHealth, setLocalHealth] = useState({ state: "idle", info: null, error: "" });
  const [copiedCmd, setCopiedCmd] = useState(false);

  const [mode, setMode] = useState("full"); // "full" | "quick"
  const [currentInput, setCurrentInput] = useState(null); // { buffer, filename }
  const [activeSampleId, setActiveSampleId] = useState(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const [status, setStatus] = useState({ stage: "idle", message: "" });
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorState, setErrorState] = useState({ message: "", isQuotaError: false });
  const [result, setResult] = useState(null);

  // Instant display controls (client-side only)
  const [minConfidence, setMinConfidence] = useState(0.3);
  const [fillOpacity, setFillOpacity] = useState(0.3);
  const [outlineThickness, setOutlineThickness] = useState(2);
  const [showScores, setShowScores] = useState(false);

  const [hoveredId, setHoveredId] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [exportingPng, setExportingPng] = useState(false);

  const isBusy =
    status.stage === "connecting" ||
    status.stage === "uploading" ||
    status.stage === "queued" ||
    status.stage === "detecting";

  const activeBaseUrl = useMemo(
    () =>
      computeTarget === "offline"
        ? normalizeBaseUrl(localUrl || DEFAULT_LOCAL_URL)
        : normalizeBaseUrl(window.location.origin),
    [computeTarget, localUrl]
  );

  useEffect(() => {
    try {
      window.localStorage.setItem("vesselscope-compute-target", computeTarget);
    } catch {
      // ignore
    }
  }, [computeTarget]);

  useEffect(() => {
    try {
      window.localStorage.setItem("vesselscope-local-url", localUrl);
    } catch {
      // ignore
    }
  }, [localUrl]);

  const checkLocalConnection = useCallback(async (targetUrl) => {
    setLocalHealth({ state: "checking", info: null, error: "" });
    try {
      const info = await probeEndpoint(targetUrl);
      setLocalHealth({ state: "connected", info, error: "" });
      return info;
    } catch (err) {
      setLocalHealth({
        state: "unreachable",
        info: null,
        error: err?.message || "Local server unreachable.",
      });
      return null;
    }
  }, []);

  useEffect(() => {
    if (computeTarget === "offline") {
      checkLocalConnection(localUrl || DEFAULT_LOCAL_URL);
    }
  }, [computeTarget, checkLocalConnection]);

  // Live elapsed timer while running
  useEffect(() => {
    if (!isBusy) return;
    const t0 = performance.now();
    setElapsedSec(0);
    const id = setInterval(() => {
      setElapsedSec((performance.now() - t0) / 1000);
    }, 100);
    return () => clearInterval(id);
  }, [isBusy]);

  const runDetection = async (inputObj, targetMode, overrideBaseUrl) => {
    setErrorState({ message: "", isQuotaError: false });
    setHoveredId(null);
    setSelectedId(null);
    try {
      const data = await detectVessels({
        buffer: inputObj.buffer,
        filename: inputObj.filename,
        mode: targetMode,
        baseUrl: overrideBaseUrl || activeBaseUrl,
        onStatus: setStatus,
      });
      setResult(data);
    } catch (err) {
      setStatus({ stage: "error", message: "Detection stopped" });
      setErrorState({
        message: err?.message || "Failed to process image.",
        isQuotaError: Boolean(err?.isQuotaError),
      });
    }
  };

  const handleFileSelected = async (file) => {
    if (!file) return;
    setErrorState({ message: "", isQuotaError: false });
    try {
      validateFileMeta(file);
    } catch (err) {
      setErrorState({ message: err.message, isQuotaError: false });
      setStatus({ stage: "error", message: "Invalid file" });
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const nextInput = { buffer, filename: file.name };
      setActiveSampleId(null);
      setCurrentInput(nextInput);
      await runDetection(nextInput, mode);
    } catch {
      setErrorState({ message: "Could not read that file from disk.", isQuotaError: false });
      setStatus({ stage: "error", message: "Read error" });
    }
  };

  const handleSampleClick = async (sample) => {
    if (isBusy) return;
    setErrorState({ message: "", isQuotaError: false });
    setActiveSampleId(sample.id);
    setStatus({ stage: "uploading", message: `Loading sample ${sample.filename}…` });
    try {
      const resp = await fetch(sample.fileUrl);
      if (!resp.ok) {
        throw new Error(`Could not load sample (${resp.status}).`);
      }
      const buffer = await resp.arrayBuffer();
      const nextInput = { buffer, filename: sample.filename };
      setCurrentInput(nextInput);
      await runDetection(nextInput, mode);
    } catch (err) {
      setErrorState({
        message: err?.message || "Could not load sample tile.",
        isQuotaError: false,
      });
      setStatus({ stage: "error", message: "Sample error" });
    }
  };

  const handleModeChange = async (nextMode) => {
    if (nextMode === mode || isBusy) return;
    setMode(nextMode);
    if (currentInput) {
      await runDetection(currentInput, nextMode);
    }
  };

  const handleSwitchTarget = async (nextTarget) => {
    if (nextTarget === computeTarget || isBusy) return;
    setComputeTarget(nextTarget);
    setErrorState({ message: "", isQuotaError: false });
    if (nextTarget === "offline") {
      const url = normalizeBaseUrl(localUrl || DEFAULT_LOCAL_URL);
      const info = await checkLocalConnection(url);
      if (info && currentInput) {
        await runDetection(currentInput, mode, url);
      }
    } else if (currentInput) {
      await runDetection(currentInput, mode, normalizeBaseUrl(window.location.origin));
    }
  };

  const handleCopyCmd = async () => {
    try {
      await navigator.clipboard.writeText(OFFLINE_RUN_CMD);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const visibleDetections = useMemo(() => {
    if (!result?.detections) return [];
    return result.detections.filter((d) => d.score >= minConfidence);
  }, [result, minConfidence]);

  const handleDownloadPng = async () => {
    if (!result) return;
    setExportingPng(true);
    try {
      await exportOverlayPng({
        previewPngUrl: result.preview_png,
        width: result.width,
        height: result.height,
        detections: visibleDetections,
        fillOpacity,
        outlineThickness,
        showScores,
        filename: `${(currentInput?.filename || "tile").replace(/\.[^.]+$/, "")}_vessels.png`,
      });
    } catch (err) {
      setErrorState({ message: err?.message || "Could not export PNG.", isQuotaError: false });
    } finally {
      setExportingPng(false);
    }
  };

  const handleDownloadCsv = () => {
    if (!result) return;
    exportDetectionsCsv(
      visibleDetections,
      `${(currentInput?.filename || "tile").replace(/\.[^.]+$/, "")}_vessels.csv`
    );
  };

  const errorMsg = errorState.message;

  return (
    <section className="workspace-section" aria-label="Vessel marking workspace">
      {/* Top Upload + Sample Strip */}
      <div className="input-dock">
        <div
          className={`dropzone ${isDragOver ? "is-drag-over" : ""} ${isBusy ? "is-disabled" : ""}`}
          role="button"
          tabIndex={0}
          aria-label="Upload a PAS-stained kidney tile (.tif, .tiff, .png, .jpg up to 10 MB and 2048 by 2048)"
          onClick={() => !isBusy && fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && !isBusy) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy) setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            if (!isBusy && e.dataTransfer.files?.[0]) {
              handleFileSelected(e.dataTransfer.files[0]);
            }
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".tif,.tiff,.png,.jpg,.jpeg"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFileSelected(f);
              e.target.value = "";
            }}
          />
          <div className="dropzone-icon" aria-hidden="true">
            <Upload size={22} />
          </div>
          <div className="dropzone-copy">
            <strong>
              {currentInput
                ? `Loaded: ${currentInput.filename} — drop or click to replace`
                : "Drop a PAS kidney tile here, or click to browse"}
            </strong>
            <span>Accepts .tif, .tiff, .png, .jpg · up to 10 MB and 2048 × 2048 px · Processed in memory only</span>
          </div>
        </div>

        <div className="samples-strip" role="group" aria-label="Sample HuBMAP tiles">
          <span className="samples-label">Try a HuBMAP sample:</span>
          <div className="samples-grid">
            {SAMPLE_TILES.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`sample-card ${activeSampleId === s.id ? "is-active" : ""}`}
                onClick={() => handleSampleClick(s)}
                disabled={isBusy}
              >
                <img src={s.thumbUrl} alt="" width={44} height={44} />
                <span className="sample-meta">
                  <strong>{s.label}</strong>
                  <small>{s.subtitle}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Real Status & Error Strip (no fake percentage bar) */}
      {(status.stage !== "idle" || errorMsg) && (
        <div
          className={`status-strip status-${errorMsg ? "error" : status.stage}`}
          role="status"
          aria-live="polite"
        >
          <div className="status-main">
            {isBusy && <Loader2 size={16} className="spin" aria-hidden="true" />}
            {!isBusy && !errorMsg && status.stage === "done" && (
              <CheckCircle2 size={16} aria-hidden="true" />
            )}
            {errorMsg && <AlertTriangle size={16} aria-hidden="true" />}
            <span>{errorMsg || status.message}</span>
            {errorState.isQuotaError && computeTarget !== "offline" && (
              <button
                type="button"
                className="quota-switch-btn"
                onClick={() => handleSwitchTarget("offline")}
              >
                Switch to Offline / Local Device
              </button>
            )}
          </div>
          <div className="status-right">
            {isBusy && <span className="mono">{elapsedSec.toFixed(1)}s</span>}
            {!isBusy && result && !errorMsg && (
              <span className="mono">
                {result.runtime_s}s{result.cached ? " · cached" : ""}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Main Two-Column Annotation Workspace */}
      <div className="workspace-grid">
        <div className="workspace-canvas-col">
          <CanvasViewer
            previewPngUrl={result?.preview_png || null}
            width={result?.width || 0}
            height={result?.height || 0}
            detections={visibleDetections}
            fillOpacity={fillOpacity}
            outlineThickness={outlineThickness}
            showScores={showScores}
            hoveredId={hoveredId}
            selectedId={selectedId}
            onHoverId={setHoveredId}
            onSelectId={setSelectedId}
            busy={isBusy}
          />
        </div>

        <aside className="workspace-inspector" aria-label="Detection controls and results">
          {/* Compute Target: Cloud ZeroGPU vs Offline Local Device */}
          <div className="inspector-card">
            <div className="card-head">
              <h2>Compute Target</h2>
              <span className="card-hint">
                {computeTarget === "offline" ? "Your GPU / CPU" : "HF ZeroGPU"}
              </span>
            </div>

            <div className="mode-toggle" role="radiogroup" aria-label="Compute target">
              <button
                type="button"
                role="radio"
                aria-checked={computeTarget === "cloud"}
                className={`mode-btn ${computeTarget === "cloud" ? "is-active" : ""}`}
                onClick={() => handleSwitchTarget("cloud")}
                disabled={isBusy}
              >
                <Cloud size={15} aria-hidden="true" />
                <span>
                  <strong>Cloud · ZeroGPU</strong>
                  <small>Hosted Space</small>
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={computeTarget === "offline"}
                className={`mode-btn ${computeTarget === "offline" ? "is-active" : ""}`}
                onClick={() => handleSwitchTarget("offline")}
                disabled={isBusy}
              >
                <Laptop size={15} aria-hidden="true" />
                <span>
                  <strong>Offline · Local</strong>
                  <small>Your GPU or CPU</small>
                </span>
              </button>
            </div>

            {computeTarget === "offline" && (
              <div className="offline-panel">
                <div className="offline-url-row">
                  <label htmlFor="local-endpoint-input" className="sr-only">
                    Local server URL
                  </label>
                  <input
                    id="local-endpoint-input"
                    type="url"
                    className="offline-url-input mono"
                    value={localUrl}
                    onChange={(e) => setLocalUrl(e.target.value)}
                    placeholder={DEFAULT_LOCAL_URL}
                  />
                  <button
                    type="button"
                    className="tool-btn"
                    onClick={() => checkLocalConnection(localUrl)}
                    disabled={localHealth.state === "checking"}
                    aria-label="Check local server connection"
                  >
                    <RefreshCw
                      size={14}
                      className={localHealth.state === "checking" ? "spin" : ""}
                      aria-hidden="true"
                    />
                    <span>Connect</span>
                  </button>
                </div>

                {localHealth.state === "connected" && localHealth.info && (
                  <p className="offline-status offline-ok">
                    Connected ·{" "}
                    <strong className="mono">
                      {String(localHealth.info.device || "cpu").toUpperCase()}
                    </strong>{" "}
                    ({localHealth.info.models_loaded?.length || 4} models ready)
                  </p>
                )}

                {localHealth.state === "unreachable" && (
                  <div className="offline-help">
                    <p className="offline-status offline-warn">{localHealth.error}</p>
                    <p className="offline-steps">
                      Run on your PC (uses CUDA GPU automatically if available, otherwise CPU; put the 4 weights in <code>weights/</code> once for 100% offline runs):
                    </p>
                    <div className="offline-cmd-box">
                      <code className="mono">{OFFLINE_RUN_CMD}</code>
                      <button
                        type="button"
                        className="tool-btn"
                        onClick={handleCopyCmd}
                        aria-label="Copy offline run command"
                      >
                        {copiedCmd ? <Check size={14} /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Mode Switch */}
          <div className="inspector-card">
            <div className="card-head">
              <h2>Detection Mode</h2>
              <span className="card-hint">Reruns model</span>
            </div>
            <div className="mode-toggle" role="radiogroup" aria-label="Detection mode">
              <button
                type="button"
                role="radio"
                aria-checked={mode === "full"}
                className={`mode-btn ${mode === "full" ? "is-active" : ""}`}
                onClick={() => handleModeChange("full")}
                disabled={isBusy}
              >
                <Sparkles size={15} aria-hidden="true" />
                <span>
                  <strong>Full</strong>
                  <small>4 models × 3 views @ 1280</small>
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={mode === "quick"}
                className={`mode-btn ${mode === "quick" ? "is-active" : ""}`}
                onClick={() => handleModeChange("quick")}
                disabled={isBusy}
              >
                <Zap size={15} aria-hidden="true" />
                <span>
                  <strong>Quick · Less accurate</strong>
                  <small>1 model × 1 view @ 1024</small>
                </span>
              </button>
            </div>
            {result?.mode_note && (
              <p className="inline-note">{result.mode_note}</p>
            )}
          </div>

          {/* Warnings (non-512x512) */}
          {result?.warning && (
            <div className="warning-banner" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <p>{result.warning}</p>
            </div>
          )}

          {/* Summary & Downloads */}
          <div className="inspector-card">
            <div className="metrics-row">
              <div className="metric-box">
                <span className="metric-label">Shown vessels</span>
                <strong className="metric-val mono">
                  {result ? visibleDetections.length : "—"}
                </strong>
                {result && (
                  <small className="metric-sub">of {result.detections.length} candidates</small>
                )}
              </div>
              <div className="metric-box">
                <span className="metric-label">Tile size</span>
                <strong className="metric-val mono">
                  {result ? `${result.width}×${result.height}` : "—"}
                </strong>
                {result && (
                  <small className="metric-sub">
                    {result.n_tiles} tile{result.n_tiles === 1 ? "" : "s"} (512²)
                  </small>
                )}
              </div>
            </div>

            <div className="export-row">
              <button
                type="button"
                className="btn-primary"
                onClick={handleDownloadPng}
                disabled={!result || exportingPng}
              >
                <Download size={16} aria-hidden="true" />
                <span>{exportingPng ? "Rendering PNG…" : "Overlay PNG"}</span>
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={handleDownloadCsv}
                disabled={!result || visibleDetections.length === 0}
              >
                <FileSpreadsheet size={16} aria-hidden="true" />
                <span>Table CSV</span>
              </button>
            </div>

            <p className="disclaimer-box" role="note">
              {DISCLAIMER_TEXT}
            </p>
          </div>

          {/* Instant Display Controls */}
          <div className="inspector-card">
            <div className="card-head">
              <h2>Overlay Display</h2>
              <span className="card-hint">Instant · browser only</span>
            </div>

            <label className="slider-row">
              <div className="slider-label">
                <span>Min confidence</span>
                <strong className="mono">{minConfidence.toFixed(2)}</strong>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.95}
                step={0.01}
                value={minConfidence}
                onChange={(e) => setMinConfidence(Number(e.target.value))}
              />
            </label>

            <label className="slider-row">
              <div className="slider-label">
                <span>Fill opacity</span>
                <strong className="mono">{Math.round(fillOpacity * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.05}
                value={fillOpacity}
                onChange={(e) => setFillOpacity(Number(e.target.value))}
              />
            </label>

            <label className="slider-row">
              <div className="slider-label">
                <span>Outline thickness</span>
                <strong className="mono">{outlineThickness} px</strong>
              </div>
              <input
                type="range"
                min={1}
                max={5}
                step={1}
                value={outlineThickness}
                onChange={(e) => setOutlineThickness(Number(e.target.value))}
              />
            </label>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={showScores}
                onChange={(e) => setShowScores(e.target.checked)}
              />
              <span>Show ID & confidence labels</span>
            </label>
          </div>

          {/* Detections Table */}
          <div className="inspector-card table-card">
            <div className="card-head">
              <h2>Detections</h2>
              <span className="card-hint">Hover row to highlight</span>
            </div>
            <DetectionsTable
              detections={visibleDetections}
              hoveredId={hoveredId}
              selectedId={selectedId}
              onHoverId={setHoveredId}
              onSelectId={setSelectedId}
            />
          </div>
        </aside>
      </div>
    </section>
  );
}
