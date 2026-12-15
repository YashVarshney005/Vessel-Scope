import { Client } from "@gradio/client";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const ALLOWED_EXTENSIONS = [".tif", ".tiff", ".png", ".jpg", ".jpeg"];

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

let clientPromise = null;

async function getClient() {
  if (!clientPromise) {
    clientPromise = Client.connect(window.location.origin).catch((err) => {
      clientPromise = null;
      throw err;
    });
  }
  return clientPromise;
}

export function resetClient() {
  clientPromise = null;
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

export function classifyServerError(err) {
  const raw =
    (typeof err === "string" ? err : err?.message || err?.title || "") ||
    "Unexpected error during vessel detection.";
  const lower = raw.toLowerCase();

  if (
    lower.includes("quota") ||
    lower.includes("runs limit") ||
    lower.includes("zerogpu")
  ) {
    return "Daily ZeroGPU quota reached for your session. Sign in to Hugging Face for a higher quota, switch to Quick mode, or try again later.";
  }
  if (lower.includes("queue") && (lower.includes("full") || lower.includes("timeout"))) {
    return "The GPU queue is currently busy. Please wait a moment and try again.";
  }
  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("503") ||
    lower.includes("502") ||
    lower.includes("econnrefused")
  ) {
    resetClient();
    return "Could not reach the inference server (it may still be starting up). Please retry in a few seconds.";
  }
  return raw;
}

export async function detectVessels({ buffer, filename, mode = "full", onStatus }) {
  onStatus?.({
    stage: "connecting",
    message: "Connecting to inference server (cold start may take a moment)…",
  });

  let client;
  try {
    client = await getClient();
  } catch (err) {
    throw new Error(classifyServerError(err));
  }

  onStatus?.({
    stage: "uploading",
    message: `Uploading ${filename}…`,
  });

  const image_b64 = arrayBufferToBase64(buffer);

  try {
    const job = client.submit("/detect", {
      image_b64,
      mode,
      filename,
    });

    let output = null;
    for await (const event of job) {
      if (event.type === "status") {
        if (event.stage === "pending" || event.stage === "queued") {
          const posText =
            typeof event.queue_position === "number"
              ? ` (position ${event.queue_position + 1})`
              : "";
          const etaText =
            typeof event.eta === "number" && event.eta > 0
              ? ` · ~${Math.ceil(event.eta)}s wait`
              : "";
          onStatus?.({
            stage: "queued",
            message: `Waiting for GPU${posText}${etaText}…`,
            queuePosition: event.queue_position,
            eta: event.eta,
          });
        } else if (event.stage === "generating") {
          onStatus?.({
            stage: "detecting",
            message:
              mode === "quick"
                ? "Detecting vessels (Quick: 1 model × 1 view @ 1024)…"
                : "Detecting vessels (Full: 4 models × 3 views @ 1280)…",
          });
        } else if (event.stage === "error") {
          throw new Error(event.message || "Detection failed on the server.");
        }
      } else if (event.type === "data") {
        output = Array.isArray(event.data) ? event.data[0] : event.data;
      }
    }

    if (!output) {
      const finalRes = await job.result();
      output = Array.isArray(finalRes?.data) ? finalRes.data[0] : finalRes?.data;
    }

    if (!output) {
      throw new Error("Server returned no detection data.");
    }

    onStatus?.({ stage: "done", message: "Done" });
    return output;
  } catch (err) {
    throw new Error(classifyServerError(err));
  }
}
