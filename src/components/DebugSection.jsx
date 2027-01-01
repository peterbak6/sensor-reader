import React, { useState } from "react";
import RecordButton from "./RecordButton.jsx";
import { formatClock } from "./SoundSection.jsx";

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** Live JSON of all sensors, with recording and copy. */
export default function DebugSection({
  reading,
  recording,
  isRecording,
  rate,
  colorCount,
  soundSeconds,
  onStart,
  onStop,
  buildText,
}) {
  const [copyResult, setCopyResult] = useState(null);

  async function copy() {
    try {
      const text = buildText();
      await navigator.clipboard.writeText(text);
      const size = new Blob([text]).size;
      setCopyResult(
        `Copied ${size < 1e6 ? `${Math.ceil(size / 1000)} KB` : `${(size / 1e6).toFixed(1)} MB`}.`,
      );
    } catch (error) {
      setCopyResult(`Copy failed: ${error.message}`);
    }
  }

  function start() {
    setCopyResult(null);
    onStart();
  }

  const samples = recording?.samples.length ?? 0;
  const seconds = recording
    ? (new Date(recording.stoppedAt ?? Date.now()) - new Date(recording.startedAt)) / 1000
    : 0;
  const contents = [
    "current values",
    samples > 0 && plural(samples, "sample"),
    colorCount > 0 && plural(colorCount, "color"),
    soundSeconds > 0 && `${formatClock(soundSeconds)} of sound`,
  ].filter(Boolean);

  return (
    <section className="sensor-section">
      <div className="section-header">
        <h2 className="section-title">Debug JSON</h2>
        <div className="section-controls">
          <span className="record-clock">
            {recording ? `${formatClock(seconds)}, ${plural(samples, "sample")}` : "Record all sensors"}
          </span>
          <RecordButton
            status={isRecording ? "recording" : "idle"}
            label="all sensors"
            onStart={start}
            onStop={onStop}
          />
        </div>
      </div>
      <div className="copy-row">
        <button className="small-button" type="button" onClick={copy}>
          Copy to clipboard
        </button>
        <span aria-live="polite">{copyResult ?? `Includes ${contents.join(", ")}.`}</span>
      </div>
      <p className="settings-note sensor-note">
        {`Records ${plural(rate, "sample")} per second (Settings > Display). A new recording replaces the last one.`}
      </p>
      <details className="debug-details">
        <summary>Show current values</summary>
        <pre className="json-output">{JSON.stringify(reading, null, 2)}</pre>
      </details>
    </section>
  );
}
