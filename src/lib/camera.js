import { averageColor } from "./color-math.js";

/** Most samples read per side of the target; larger targets are thinned out. */
const MAX_SAMPLES = 160;
const MAX_STILL_PX = 720;

export const isCameraSupported = () => Boolean(navigator.mediaDevices?.getUserMedia);

export function openCamera() {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
}

export const closeCamera = (stream) => stream?.getTracks().forEach((track) => track.stop());

/** Trigger the permission prompt, then release the camera right away. */
export async function requestCameraPermission() {
  closeCamera(await openCamera());
}

/** The camera window is square and shows the central square of the picture. */
function centerSquare(source) {
  const width = source.videoWidth ?? source.width;
  const height = source.videoHeight ?? source.height;
  const side = Math.min(width, height);
  return { side, left: (width - side) / 2, top: (height - side) / 2 };
}

/** Draw the visible square into `canvas`. */
export function copyStill(source, canvas) {
  const { side, left, top } = centerSquare(source);
  canvas.width = Math.min(side, MAX_STILL_PX);
  canvas.height = canvas.width;
  canvas.getContext("2d").drawImage(source, left, top, side, side, 0, 0, canvas.width, canvas.height);
}

let sampler = null;

/**
 * Average color of the centered target.
 * @param source - video or canvas
 * @param {{width:number,height:number}} target - size as a fraction of the window
 * @returns {number[]|null} sRGB, or null while the camera has no picture yet
 */
export function measureTarget(source, target) {
  const { side, left, top } = centerSquare(source);
  if (!side) return null;
  const width = Math.max(1, side * target.width);
  const height = Math.max(1, side * target.height);
  const columns = Math.min(MAX_SAMPLES, Math.ceil(width));
  const rows = Math.min(MAX_SAMPLES, Math.ceil(height));

  sampler ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  sampler.canvas.width = columns;
  sampler.canvas.height = rows;
  // Pick pixels instead of blending them; the averaging happens in linear light.
  sampler.imageSmoothingEnabled = false;
  sampler.drawImage(
    source,
    left + (side - width) / 2, top + (side - height) / 2, width, height,
    0, 0, columns, rows,
  );
  return averageColor(sampler.getImageData(0, 0, columns, rows).data);
}
