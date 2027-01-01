import React from "react";

/** Red dot to start, white square to stop. */
export default function RecordButton({ status, onStart, onStop }) {
  const recording = status === "recording";
  return (
    <button
      className={`record-button ${recording ? "recording" : ""}`}
      type="button"
      onClick={recording ? onStop : onStart}
      disabled={status === "requesting"}
      aria-label={recording ? "Stop recording" : "Start recording"}
    >
      <span />
    </button>
  );
}
