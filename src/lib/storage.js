/** Small settings kept in the browser. Storage can be blocked: then nothing is remembered. */
const PREFIX = "sensor-reader:";

export function readStored(key) {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + key));
  } catch {
    return null;
  }
}

/** Pass null to forget the value. */
export function writeStored(key, value) {
  try {
    if (value == null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Only the convenience of remembering is lost.
  }
}
