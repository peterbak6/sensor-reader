import { readStored, writeStored } from "./storage.js";

export const SENSOR_KEYS = [
  "motion",
  "orientation",
  "geolocation",
  "microphone",
  "camera",
  "wakeLock",
];

/** Sensors chosen last time. */
export function loadSelection() {
  const saved = readStored("sensors");
  return Array.isArray(saved) ? SENSOR_KEYS.filter((key) => saved.includes(key)) : [];
}

export const saveSelection = (keys) => writeStored("sensors", keys);
