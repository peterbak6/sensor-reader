const STORAGE_KEY = "sensor-reader:sensors";

export const SENSOR_KEYS = [
  "motion",
  "orientation",
  "geolocation",
  "microphone",
  "camera",
  "wakeLock",
];

/** Sensors chosen last time. Storage can be blocked, so failures mean "none". */
export function loadSelection() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return SENSOR_KEYS.filter((key) => saved?.includes(key));
  } catch {
    return [];
  }
}

export function saveSelection(keys) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // Only the convenience of remembering is lost.
  }
}
