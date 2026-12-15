import { Client } from "@gradio/client";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const ALLOWED_EXTENSIONS = [".tif", ".tiff", ".png", ".jpg", ".jpeg"];
export const DEFAULT_LOCAL_URL = "http://127.0.0.1:7860";

export const SAMPLE_TILES = [
  {
    id: "trn-0006ff2aa7cd",
    label: "Glomerulus & tubules",
    subtitle: "512 × 512 PNG · HuBMAP train",
    filename: "hubmap_trn_0006ff2aa7cd.png",
    fileUrl: "/samples/hubmap_trn_0006ff2aa7cd.png",
    thumbUrl: "/samples/hubmap_trn_0006ff2aa7cd.png",
  },
  {
    id: "tst-72e40acccadf",
    label: "Interstitial microvessels",
    subtitle: "512 × 512 PNG · HuBMAP test",
    filename: "hubmap_tst_72e40acccadf.png",
    fileUrl: "/samples/hubmap_tst_72e40acccadf.png",
    thumbUrl: "/samples/hubmap_tst_72e40acccadf.png",
  },
  {
    id: "val-00168d1b7522",
    label: "Cortical vessels (.tif)",
    subtitle: "512 × 512 TIFF · HuBMAP val",
    filename: "hubmap_val_00168d1b7522.tif",
    fileUrl: "/samples/hubmap_val_00168d1b7522.tif",
    thumbUrl: "/samples/thumb_00168d1b7522.png",
  },
];

const clientPromises = new Map();

export function normalizeBaseUrl(url) {
  return (url || window.location.origin).trim().replace(/\/+$/, "");
}

async function getClient(baseUrl) {
  const key = normalizeBaseUrl(baseUrl);
  if (!clientPromises.has(key)) {
    const p = Client.connect(key).catch((err) => {
      clientPromises.delete(key);
      throw err;
    });
    clientPromises.set(key, p);
  }
  return clientPromises.get(key);
}

export function resetClient(baseUrl) {
  if (baseUrl) {
    clientPromises.delete(normalizeBaseUrl(baseUrl));
  } else {
    clientPromises.clear();
  }
}

export async function probeEndpoint(baseUrl) {
  const clean = normalizeBaseUrl(baseUrl);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const resp = await fetch(`${clean}/health`, {
      method: "GET",
      mode: "cors",
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      throw new Error(`Health check returned HTTP ${resp.status}.`);
    }
    return await resp.json();
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error(`Timed out connecting to ${clean}. Is python app.py running?`);
    }
    throw new Error(
      `Cannot reach local server at ${clean}. Start it on your device with "python app.py".`
    );
  } finally {
    clearTimeout(timer);
  }
}

export function validateFileMeta(file) {
  if (!file) {
    throw new Error("Please select or drop an image file.");
  }
  const name = file.name || "tile.png";
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : "";
  if (ext && !ALLOWED_EXTENSIONS.includes(ext)) {
    throw new Error(
      `Unsupported file type '${ext}'. Please upload a .tif, .tiff, .png, or .jpg image.`
    );
  }
  if (file.size === 0) {
    throw new Error("Uploaded file is empty.");
  }
  if (file.size > MAX_FILE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    throw new Error(`File is too large (${mb} MB). Maximum allowed size is 10 MB.`);
  }
}

export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function classifyServerError(err, baseUrl) {
  const raw =
    (typeof err === "string" ? err : err?.message || err?.title || "") ||
    "Unexpected error during vessel detection.";
  const lower = raw.toLowerCase();

  if (
    lower.includes("quota") ||
    lower.includes("runs limit") ||
    lower.includes("zerogpu")
  ) {
    const wrapped = new Error(
      "Daily ZeroGPU quota reached for your Hugging Face session. Switch to Offline / Local Device mode below to run all 4 model weights on your own GPU or CPU."
    );
    wrapped.isQuotaError = true;
    return wrapped;
  }
  if (lower.includes("queue") && (lower.includes("full") || lower.includes("timeout"))) {
    return new Error("The GPU queue is currently busy. Please wait a moment or switch to Offline / Local Device mode.");
  }
  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("503") ||
    lower.includes("502") ||
    lower.includes("econnrefused") ||
    lower.includes("could not connect")
  ) {
    resetClient(baseUrl);
    const target = normalizeBaseUrl(baseUrl);
    if (target !== normalizeBaseUrl(window.location.origin)) {
      return new Error(
        `Could not reach your local server at ${target}. Make sure "python app.py" is running on your device.`
      );
    }
    return new Error(
      "Could not reach the inference server (it may still be starting up). Please retry in a few seconds or switch to Offline mode."
    );
  }
  return new Error(raw);
}

export async function detectVessels({
  buffer,
  filename,
  mode = "full",
  baseUrl,
  onStatus,
}) {
  const targetUrl = normalizeBaseUrl(baseUrl);
  const isLocal = targetUrl !== normalizeBaseUrl(window.location.origin);

  onStatus?.({
    stage: "connecting",
    message: isLocal
      ? `Connecting to your local device (${targetUrl})…`
      : "Connecting to inference server (cold start may take a moment)…",
  });

  let client;
  try {
    client = await getClient(targetUrl);
  } catch (err) {
    throw classifyServerError(err, targetUrl);
  }

  onStatus?.({
    stage: "uploading",
    message: `Uploading ${filename}…`,
  });

  const image_b64 = arrayBufferToBase64(buffer);

  try {
    // 5th arg all_events=true ensures Gradio yields real status/queue/error events
    const job = client.submit(
      "/detect",
      {
        image_b64,
        mode,
        filename,
      },
      null,
      null,
      true
    );

    let output = null;
    for await (const event of job) {
      if (event.type === "status") {
        if (event.stage === "error") {
          const errText = event.message || event.title || "Detection failed on the server.";
          throw new Error(errText);
        }
        if (event.stage === "generating" || event.original_msg === "process_starts") {
          const scopeLabel = isLocal ? "on your device" : "on ZeroGPU";
          onStatus?.({
            stage: "detecting",
            message:
              mode === "quick"
                ? `Detecting vessels ${scopeLabel} (Quick: 1 model × 1 view @ 1024)…`
                : `Detecting vessels ${scopeLabel} (Full: 4 models × 3 views @ 1280)…`,
          });
        } else if (event.stage === "pending" || event.stage === "queued") {
          const pos = event.queue_position ?? event.position;
          const posText =
            typeof pos === "number" ? ` (position ${pos + 1})` : "";
          const etaText =
            typeof event.eta === "number" && event.eta > 0
              ? ` · ~${Math.ceil(event.eta)}s wait`
              : "";
          onStatus?.({
            stage: "queued",
            message: isLocal
              ? `Queued on your device${posText}…`
              : `Waiting for GPU${posText}${etaText}…`,
            queuePosition: pos,
            eta: event.eta,
          });
        }
      } else if (event.type === "data") {
        output = Array.isArray(event.data) ? event.data[0] : event.data;
      }
    }

    if (!output) {
      throw new Error("Server returned no detection data.");
    }

    onStatus?.({ stage: "done", message: "Done" });
    return output;
  } catch (err) {
    throw classifyServerError(err, targetUrl);
  }
}
