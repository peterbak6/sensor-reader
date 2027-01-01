import React from "react";
import { MAX_SECONDS, noteName } from "../lib/sound-analysis.js";
import { SoundActionIcon } from "./Icons.jsx";
import RecordButton from "./RecordButton.jsx";
import SensorTable from "./SensorTable.jsx";

const db = (value) => (Number.isFinite(value) ? `${value.toFixed(1)} dB` : "–");
const hz = (value) => (value == null ? "–" : `${Math.round(value)} Hz`);
const tone = (value) => (value == null ? "–" : `${hz(value)} (${noteName(value)})`);

export function formatClock(seconds) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** What the browser says it is doing, which can differ from what was asked. */
export function describeProcessing(processing) {
  if (!processing) return null;
  const names = {
    echoCancellation: "echo cancellation",
    noiseSuppression: "noise suppression",
    autoGainControl: "automatic gain",
  };
  const list = (wanted) =>
    Object.keys(names).filter((key) => processing[key] === wanted).map((key) => names[key]);
  const parts = [
    ["on", list(true)],
    ["off", list(false)],
    ["not reported", list(null)],
  ].filter(([, items]) => items.length);
  return `Voice processing: ${parts.map(([state, items]) => `${items.join(", ")} ${state}`).join("; ")}.`;
}

export default function SoundSection({ sound, onStart, onStop, onOpen }) {
  const { status, seconds, current, max, processing } = sound;
  const rows = [
    ["loudness", db(current.loudness), db(max.loudness)],
    ["peak", db(current.peak), db(max.peak)],
    ["strongest tone", tone(current.tone), tone(max.tone)],
    ["brightness", hz(current.brightness), hz(max.brightness)],
  ].map(([label, raw, smoothed]) => ({ label, raw, smoothed }));

  return (
    <SensorTable
      title="Sound"
      rows={rows}
      headings={["Current", "Max"]}
      controls={
        <>
          <span className="record-clock">
            {status === "requesting"
              ? "Waiting for permission"
              : `${formatClock(seconds)} / ${formatClock(MAX_SECONDS)}`}
          </span>
          <RecordButton status={status} onStart={onStart} onStop={onStop} />
        </>
      }
      note={describeProcessing(processing)}
      actionLabel="Open sound charts"
      actionIcon={<SoundActionIcon />}
      onAction={onOpen}
    />
  );
}
