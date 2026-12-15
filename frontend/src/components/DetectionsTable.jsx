import React from "react";

export default function DetectionsTable({
  detections,
  hoveredId,
  selectedId,
  onHoverId,
  onSelectId,
}) {
  if (!detections || detections.length === 0) {
    return (
      <div className="table-empty">
        No vessels above the current confidence threshold. Lower the confidence slider to reveal weaker candidates.
      </div>
    );
  }

  return (
    <div className="detections-table-wrap" role="region" aria-label="Detected blood vessels">
      <table className="detections-table">
        <thead>
          <tr>
            <th scope="col">ID</th>
            <th scope="col">Score</th>
            <th scope="col">Area (px)</th>
            <th scope="col">BBox (x0, y0 → x1, y1)</th>
          </tr>
        </thead>
        <tbody>
          {detections.map((det) => {
            const isHighlighted = det.id === hoveredId || det.id === selectedId;
            return (
              <tr
                key={det.id}
                tabIndex={0}
                className={isHighlighted ? "is-highlighted" : ""}
                onMouseEnter={() => onHoverId?.(det.id)}
                onMouseLeave={() => onHoverId?.(null)}
                onFocus={() => onHoverId?.(det.id)}
                onBlur={() => onHoverId?.(null)}
                onClick={() => onSelectId?.(det.id === selectedId ? null : det.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectId?.(det.id === selectedId ? null : det.id);
                  }
                }}
                aria-selected={det.id === selectedId}
              >
                <td className="mono">#{det.id}</td>
                <td className="mono">{det.score.toFixed(3)}</td>
                <td className="mono">{det.area_px.toLocaleString()}</td>
                <td className="mono">
                  {det.bbox[0]},{det.bbox[1]} → {det.bbox[2]},{det.bbox[3]}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
