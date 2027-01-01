/**
 * Pure sound math: no browser audio objects here, so it can be tested in Node.
 * All levels are dB relative to the loudest the microphone input can represent
 * (dBFS): 0 is the maximum, quieter is more negative. This is not dB SPL.
 */

export const FFT_SIZE = 4096;
export const FRAME_MS = 50;
export const MAX_SECONDS = 85;
export const MAX_FRAMES = Math.ceil((MAX_SECONDS * 1000) / FRAME_MS);

/** Spectrogram rows: log-spaced frequency bands. */
export const BAND_COUNT = 128;
export const MIN_HZ = 50;
export const MAX_HZ = 16000;

/** Fixed level range for the heatmap and line chart, so recordings compare. */
export const MIN_DB = -100;
export const MAX_DB = 0;

// AnalyserNode applies a Blackman window; adding this makes a full-scale tone read 0 dB.
const WINDOW_GAIN_DB = -20 * Math.log10(0.5 * 0.42);

/** A tone must stand out from its surroundings by this much, and not be near-silent. */
const TONE_PROMINENCE_DB = 18;
const TONE_MIN_DB = -85;
/** Below this loudness the brightness of the sound is just microphone noise. */
const BRIGHTNESS_MIN_DB = -65;

const toDb = (amplitude) => (amplitude > 0 ? 20 * Math.log10(amplitude) : -Infinity);

/** Position of a frequency on the log axis: 0 at MIN_HZ, 1 at MAX_HZ. */
export function hzToUnit(hz) {
  return Math.log(hz / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ);
}

export function unitToHz(unit) {
  return MIN_HZ * (MAX_HZ / MIN_HZ) ** unit;
}

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Nearest note of the equal-tempered scale, A4 = 440 Hz. */
export function noteName(hz) {
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return `${NOTES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

/** Collapse FFT bins into log-spaced bands, writing dB values into `out`. */
export function fillBands(spectrum, sampleRate, out) {
  const binHz = sampleRate / FFT_SIZE;
  const last = spectrum.length - 1;
  for (let band = 0; band < BAND_COUNT; band += 1) {
    const from = unitToHz(band / BAND_COUNT) / binHz;
    const to = unitToHz((band + 1) / BAND_COUNT) / binHz;
    let level = -Infinity;
    if (to - from < 1) {
      // Band narrower than a bin: interpolate.
      const center = Math.min((from + to) / 2, last);
      const low = Math.floor(center);
      const high = Math.min(low + 1, last);
      level = spectrum[low] + (spectrum[high] - spectrum[low]) * (center - low);
    } else {
      for (let bin = Math.ceil(from); bin <= Math.min(to, last); bin += 1) {
        level = Math.max(level, spectrum[bin]);
      }
    }
    level += WINDOW_GAIN_DB;
    out[band] = level > MIN_DB ? level : MIN_DB; // also catches -Infinity and NaN
  }
  return out;
}

/** Strongest tone in Hz, or null when nothing stands out (silence, hiss). */
function findTone(spectrum, binHz) {
  const first = Math.ceil(MIN_HZ / binHz);
  const last = Math.min(spectrum.length - 2, Math.floor(MAX_HZ / binHz));
  let peak = first;
  for (let bin = first; bin <= last; bin += 1) {
    if (spectrum[bin] > spectrum[peak]) peak = bin;
  }
  if (!(spectrum[peak] + WINDOW_GAIN_DB > TONE_MIN_DB)) return null;

  const around = [];
  const reach = Math.max(12, Math.round(peak * 0.4));
  for (let bin = Math.max(1, peak - reach); bin <= Math.min(last, peak + reach); bin += 1) {
    if (Math.abs(bin - peak) > 3) around.push(spectrum[bin]);
  }
  around.sort((a, b) => a - b);
  if (spectrum[peak] - around[around.length >> 1] < TONE_PROMINENCE_DB) return null;

  // Parabola through the peak and its neighbors: finer than one bin.
  const [a, b, c] = [spectrum[peak - 1], spectrum[peak], spectrum[peak + 1]];
  const curve = a - 2 * b + c;
  const shift = Number.isFinite(curve) && curve < 0 ? (0.5 * (a - c)) / curve : 0;
  return (peak + shift) * binHz;
}

/**
 * Summary numbers for one moment.
 * @param {Float32Array} samples - time signal, -1..1
 * @param {Float32Array} spectrum - dB per FFT bin, from AnalyserNode
 */
export function measure(samples, spectrum, sampleRate) {
  let sumSquares = 0;
  let peak = 0;
  for (const sample of samples) {
    sumSquares += sample * sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  const loudness = toDb(Math.sqrt(sumSquares / samples.length));
  const binHz = sampleRate / FFT_SIZE;

  let brightness = null;
  if (loudness > BRIGHTNESS_MIN_DB) {
    let weighted = 0;
    let total = 0;
    for (let bin = Math.ceil(MIN_HZ / binHz); bin < spectrum.length; bin += 1) {
      const power = 10 ** (spectrum[bin] / 10);
      weighted += power * bin * binHz;
      total += power;
    }
    brightness = total > 0 ? weighted / total : null;
  }

  return { loudness, peak: toDb(peak), tone: findTone(spectrum, binHz), brightness };
}
