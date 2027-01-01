import { rgbToHex, rgbToLch } from "./color-math.js";
import { BAND_COUNT, FRAME_MS, unitToHz } from "./sound-analysis.js";

/** About 40 minutes at 4 samples per second; keeps the phone's memory safe. */
export const MAX_RECORDED_SAMPLES = 10000;

/** The changing part of the debug JSON, in the same structure, at one moment. */
export function takeSample({ motion, orientation, location }) {
  return { timestamp: new Date().toISOString(), motion, orientation, location };
}

const toOneDecimal = (value) => (Number.isFinite(value) ? Number(value.toFixed(1)) : null);
const roundAll = (values) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, toOneDecimal(value)]));

function describeColor({ rgb, target, capturedAt }) {
  return { capturedAt, rgb, hex: rgbToHex(rgb), lch: roundAll(rgbToLch(rgb)), target };
}

/** The last microphone recording as numbers; null when there is none. */
function describeSound(recorder) {
  if (recorder.frameCount === 0) return null;
  return {
    startedAt: recorder.startedAt,
    seconds: recorder.seconds,
    frameMs: FRAME_MS,
    units: {
      loudness: "dBFS",
      peak: "dBFS",
      tone: "Hz",
      brightness: "Hz",
      bands: "dB relative to full scale, one value per bandsHz",
    },
    processing: recorder.processing,
    max: roundAll(recorder.max),
    bandsHz: Array.from({ length: BAND_COUNT }, (_, band) =>
      Math.round(unitToHz((band + 0.5) / BAND_COUNT)),
    ),
    frames: recorder.measures.map((measure, index) => ({
      seconds: (index * FRAME_MS) / 1000,
      ...roundAll(measure),
      bands: Array.from(recorder.frame(index), Math.round),
    })),
  };
}

const ROW_KEYS = new Set(["samples", "frames", "colors"]);
const INLINE_KEYS = new Set(["bandsHz"]);

/** Indented JSON, but with one line per sample so long recordings stay readable. */
function stringifyRows(data) {
  const parts = [];
  const hold = (text) => `@@part${parts.push(text) - 1}@@`;
  return JSON.stringify(
    data,
    (key, value) => {
      if (INLINE_KEYS.has(key)) return hold(JSON.stringify(value));
      if (ROW_KEYS.has(key) && Array.isArray(value) && value.length > 0) {
        return hold(`[\n${value.map((item) => JSON.stringify(item)).join(",\n")}\n]`);
      }
      return value;
    },
    2,
  ).replace(/"@@part(\d+)@@"/g, (_, index) => parts[index]);
}

/**
 * Everything for the clipboard: the debug JSON as shown, plus the recording,
 * the color palette and the microphone recording.
 */
export function buildExport({ reading, recording, colors, recorder }) {
  return stringifyRows({
    ...reading,
    recording: recording && {
      startedAt: recording.startedAt,
      stoppedAt: recording.stoppedAt,
      sampleCount: recording.samples.length,
      samples: recording.samples,
    },
    colors: colors.map(describeColor),
    sound: describeSound(recorder),
  });
}
