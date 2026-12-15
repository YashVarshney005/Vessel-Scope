/**
 * Browser-side polygon overlay drawing and PNG / CSV export helpers.
 */

export function drawDetectionsOnContext(
  ctx,
  detections,
  {
    fillOpacity = 0.3,
    outlineThickness = 2,
    showScores = false,
    hoveredId = null,
    selectedId = null,
    scale = 1,
  }
) {
  if (!detections || detections.length === 0) return;

  const baseFill = `rgba(200, 240, 49, ${fillOpacity})`;
  const highlightFill = `rgba(180, 35, 90, ${Math.min(0.65, fillOpacity + 0.22)})`;

  for (const det of detections) {
    const isActive = det.id === hoveredId || det.id === selectedId;
    if (!det.polygons || det.polygons.length === 0) continue;

    ctx.save();
    ctx.beginPath();
    for (const poly of det.polygons) {
      if (poly.length < 3) continue;
      ctx.moveTo(poly[0][0], poly[0][1]);
      for (let i = 1; i < poly.length; i++) {
        ctx.lineTo(poly[i][0], poly[i][1]);
      }
      ctx.closePath();
    }

    if (fillOpacity > 0 || isActive) {
      ctx.fillStyle = isActive ? highlightFill : baseFill;
      ctx.fill();
    }

    if (isActive) {
      ctx.lineWidth = (outlineThickness + 2) / scale;
      ctx.strokeStyle = "#B4235A";
      ctx.stroke();
      ctx.lineWidth = Math.max(1.5, outlineThickness) / scale;
      ctx.strokeStyle = "#C8F031";
      ctx.stroke();
    } else {
      ctx.lineWidth = outlineThickness / scale;
      ctx.strokeStyle = "#C8F031";
      ctx.stroke();
    }
    ctx.restore();
  }

  if (showScores) {
    ctx.save();
    const fontSize = Math.max(10, Math.round(11 / Math.sqrt(scale)));
    ctx.font = `600 ${fontSize}px "IBM Plex Mono", monospace`;
    ctx.textBaseline = "bottom";

    for (const det of detections) {
      const isActive = det.id === hoveredId || det.id === selectedId;
      const [x0, y0] = det.bbox;
      const label = `#${det.id} ${det.score.toFixed(2)}`;
      const padX = 4 / scale;
      const padY = 2 / scale;
      const metrics = ctx.measureText(label);
      const boxW = metrics.width + padX * 2;
      const boxH = fontSize + padY * 2;
      const tx = Math.max(0, x0);
      const ty = Math.max(boxH, y0 - 2);

      ctx.fillStyle = isActive ? "#B4235A" : "rgba(11, 26, 23, 0.88)";
      ctx.fillRect(tx, ty - boxH, boxW, boxH);
      ctx.strokeStyle = isActive ? "#C8F031" : "rgba(200, 240, 49, 0.55)";
      ctx.lineWidth = 1 / scale;
      ctx.strokeRect(tx, ty - boxH, boxW, boxH);

      ctx.fillStyle = isActive ? "#FFFFFF" : "#C8F031";
      ctx.fillText(label, tx + padX, ty - padY);
    }
    ctx.restore();
  }
}

export async function exportOverlayPng({
  previewPngUrl,
  width,
  height,
  detections,
  fillOpacity,
  outlineThickness,
  showScores,
  filename = "vessels_overlay.png",
}) {
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not render image for PNG export."));
    el.src = previewPngUrl;
  });

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, width, height);

  drawDetectionsOnContext(ctx, detections, {
    fillOpacity,
    outlineThickness,
    showScores,
    scale: 1,
  });

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("PNG export failed.");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportDetectionsCsv(detections, filename = "vessels.csv") {
  const header = "id,score,area_px,x0,y0,x1,y1";
  const rows = detections.map(
    (d) =>
      `${d.id},${d.score.toFixed(4)},${d.area_px},${d.bbox[0]},${d.bbox[1]},${d.bbox[2]},${d.bbox[3]}`
  );
  const csv = [header, ...rows].join("\n") + "\n";
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
