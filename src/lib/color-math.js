/**
 * Color math for the camera color meter. LCh is CIE LCh (D50), the same values
 * as the CSS lch() function: lightness 0-100, chroma from 0, hue in degrees.
 */

const WHITE = [0.96422, 1, 0.82521];
const EPSILON = 216 / 24389;
const KAPPA = 24389 / 27;

const toLinear = (channel) => {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (value) =>
  255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

const LINEAR = Float64Array.from({ length: 256 }, (_, channel) => toLinear(channel));

/**
 * Average of RGBA pixels as sRGB 0-255. Averaged as light (linear), not as
 * stored values, so a mix of bright and dark pixels is not reported too dark.
 */
export function averageColor(pixels) {
  const sum = [0, 0, 0];
  for (let at = 0; at < pixels.length; at += 4) {
    sum[0] += LINEAR[pixels[at]];
    sum[1] += LINEAR[pixels[at + 1]];
    sum[2] += LINEAR[pixels[at + 2]];
  }
  const count = pixels.length / 4;
  return sum.map((total) => Math.round(fromLinear(total / count)));
}

export function rgbToHex(rgb) {
  return `#${rgb.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

export function rgbToLch(rgb) {
  const [r, g, b] = rgb.map(toLinear);
  const [fx, fy, fz] = [
    0.4360747 * r + 0.3850649 * g + 0.1430804 * b,
    0.2225045 * r + 0.7168786 * g + 0.0606169 * b,
    0.0139322 * r + 0.0971045 * g + 0.7141733 * b,
  ].map((value, axis) => {
    const ratio = value / WHITE[axis];
    return ratio > EPSILON ? Math.cbrt(ratio) : (KAPPA * ratio + 16) / 116;
  });
  const aStar = 500 * (fx - fy);
  const bStar = 200 * (fy - fz);
  const hue = (Math.atan2(bStar, aStar) * 180) / Math.PI;
  return { l: 116 * fy - 16, c: Math.hypot(aStar, bStar), h: (hue + 360) % 360 };
}

/** sRGB 0-255, or null when the color can't be shown in sRGB. */
export function labToRgb(l, a, b) {
  const fy = (l + 16) / 116;
  const [x, y, z] = [fy + a / 500, fy, fy - b / 200].map(
    (f, axis) => (f ** 3 > EPSILON ? f ** 3 : (116 * f - 16) / KAPPA) * WHITE[axis],
  );
  const linear = [
    3.1338561 * x - 1.6168667 * y - 0.4906146 * z,
    -0.9787684 * x + 1.9161415 * y + 0.033454 * z,
    0.0719453 * x - 0.2289914 * y + 1.4052427 * z,
  ];
  if (linear.some((value) => value < -0.001 || value > 1.001)) return null;
  return linear.map((value) => fromLinear(Math.min(1, Math.max(0, value))));
}
