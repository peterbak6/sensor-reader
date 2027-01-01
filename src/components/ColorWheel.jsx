import React, { useEffect, useRef } from "react";
import { labToRgb } from "../lib/color-math.js";

const SIZE = 240;
const MAX_CHROMA = 135; // just beyond the most vivid sRGB color
const DISC = 0.84; // the rest is the hue ring
const RING_INNER = 0.9;
const CHROMA_RINGS = [50, 100];

/** Disc: every color the screen can show at this lightness. Ring: hue guide. */
function paintWheel(canvas, lightness) {
  const context = canvas.getContext("2d");
  const image = context.createImageData(SIZE, SIZE);
  const center = SIZE / 2;
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const right = (x + 0.5 - center) / center;
      const up = (center - y - 0.5) / center;
      const radius = Math.hypot(right, up);
      let rgb = null;
      if (radius <= DISC) {
        const scale = MAX_CHROMA / DISC;
        rgb = labToRgb(lightness, right * scale, up * scale);
      } else if (radius >= RING_INNER && radius <= 1) {
        rgb = labToRgb(70, (right / radius) * 36, (up / radius) * 36);
      }
      if (!rgb) continue;
      const at = (y * SIZE + x) * 4;
      image.data.set(rgb, at);
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);

  context.strokeStyle = "rgba(255, 255, 255, 0.28)";
  context.lineWidth = 1.5;
  [...CHROMA_RINGS, MAX_CHROMA].forEach((chroma) => {
    context.beginPath();
    context.arc(center, center, (chroma / MAX_CHROMA) * DISC * center, 0, 2 * Math.PI);
    context.stroke();
  });
}

/** Where a color sits: angle is hue, distance from the center is chroma. */
export default function ColorWheel({ lch, hex }) {
  const canvasRef = useRef(null);
  const lightness = Math.round(lch?.l ?? 70);

  useEffect(() => paintWheel(canvasRef.current, lightness), [lightness]);

  let marker = null;
  if (lch) {
    const angle = (lch.h * Math.PI) / 180;
    const radius = Math.min(1, lch.c / MAX_CHROMA) * DISC * 50;
    marker = {
      left: `${50 + radius * Math.cos(angle)}%`,
      top: `${50 - radius * Math.sin(angle)}%`,
      background: hex,
    };
  }

  return (
    <div className="color-wheel">
      <canvas
        ref={canvasRef}
        width={SIZE}
        height={SIZE}
        role="img"
        aria-label="Color wheel: angle is hue, distance from the center is chroma"
      />
      {marker && <span className="color-marker" style={marker} />}
    </div>
  );
}
