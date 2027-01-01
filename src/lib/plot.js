/** Canvas chart helpers shared by the sound and GPS charts. */

const MARGIN = { top: 8, right: 10, bottom: 22, left: 38 };
const INK = "rgba(255, 255, 255, 0.65)";
const GRID = "rgba(255, 255, 255, 0.12)";
export const CHART_LINE = "#4dd6c6";

export const clampUnit = (value) => Math.min(1, Math.max(0, value));

/** About `count` round values within a range. */
export function niceTicks(low, high, count) {
  const rough = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((size) => size >= rough);
  const ticks = [];
  for (let index = Math.ceil(low / step); index * step <= high; index += 1) {
    ticks.push(Number((index * step).toPrecision(12)));
  }
  return ticks;
}

/** Size the canvas to its box and the screen's pixels; returns the plot area. */
export function preparePlot(canvas) {
  const scale = window.devicePixelRatio || 1;
  const { clientWidth, clientHeight } = canvas;
  const width = Math.round(clientWidth * scale);
  const height = Math.round(clientHeight * scale);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext("2d");
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, clientWidth, clientHeight);
  context.font = "11px ui-sans-serif, system-ui, -apple-system, sans-serif";
  context.lineWidth = 1;
  return {
    context,
    left: MARGIN.left,
    top: MARGIN.top,
    width: clientWidth - MARGIN.left - MARGIN.right,
    height: clientHeight - MARGIN.top - MARGIN.bottom,
  };
}

export function strokeLine(context, color, x1, y1, x2, y2) {
  context.strokeStyle = color;
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
}

export function drawYTick({ context, left, width }, y, text) {
  strokeLine(context, GRID, left, y, left + width, y);
  context.fillStyle = INK;
  context.textAlign = "right";
  context.textBaseline = "middle";
  context.fillText(text, left - 6, y);
}

export function drawXTick({ context, left, top, width, height }, unit, text) {
  context.fillStyle = INK;
  context.textAlign = unit > 0.97 ? "right" : "center";
  context.textBaseline = "top";
  context.fillText(text, left + unit * width, top + height + 6);
}

/** Pointer position inside the plot, each axis 0..1. */
export function plotPosition(event) {
  const box = event.currentTarget.getBoundingClientRect();
  return {
    x: clampUnit((event.clientX - box.left - MARGIN.left) / (box.width - MARGIN.left - MARGIN.right)),
    y: clampUnit((event.clientY - box.top - MARGIN.top) / (box.height - MARGIN.top - MARGIN.bottom)),
  };
}
