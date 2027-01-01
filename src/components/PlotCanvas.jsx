import React from "react";
import { plotPosition } from "../lib/plot.js";

/** Press or drag to inspect; `onPick` gets the position within the plot. */
export default function PlotCanvas({ canvasRef, className, label, onPick }) {
  const pick = (event) => {
    if (event.type === "pointerdown" || event.buttons > 0) onPick(plotPosition(event));
  };
  return (
    <canvas
      className={className}
      ref={canvasRef}
      role="img"
      aria-label={label}
      onPointerDown={pick}
      onPointerMove={pick}
    />
  );
}
