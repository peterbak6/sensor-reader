import React from "react";

/** Red dot to start, white square to stop. */
export default function RecordButton({ status, label = "sound", onStart, onStop }) {
  const recording = status === "recording";
  return (
    <button
      className={`record-button ${recording ? "recording" : ""}`}
      type="button"
      onClick={recording ? onStop : onStart}
      disabled={status === "requesting"}
      aria-label={`${recording ? "Stop" : "Start"} recording ${label}`}
    >
      <span />
    </button>
  );
}
