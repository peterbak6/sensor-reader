import React from "react";
import { getPermissionTone } from "../lib/sensor-utils.js";
import {
  AwakeIcon,
  CameraActionIcon,
  CompassActionIcon,
  MicrophoneIcon,
  MotionIcon,
  PinIcon,
  PlaceIcon,
} from "./Icons.jsx";

const SENSORS = [
  ["motion", "Motion", MotionIcon],
  ["orientation", "Orientation", CompassActionIcon],
  ["geolocation", "Location", PlaceIcon],
  ["microphone", "Microphone", MicrophoneIcon],
  ["camera", "Camera", CameraActionIcon],
  ["wakeLock", "Keep awake", AwakeIcon],
];
const RING_RADIUS = 38; // % of the ring's width

/** Choose sensors around the circle, then open the app in the center. */
export default function StartScreen({ selected, states, pending, isStarting, onToggle, onOpen }) {
  return (
    <main className="app permission-app">
      <section className="permission-screen">
        <h1>Sensor Reader</h1>
        <p>Tap the sensors you want, then open the app.</p>
        <div className="sensor-ring">
          {SENSORS.map(([key, label, SensorIcon], index) => {
            const angle = (index / SENSORS.length) * 2 * Math.PI - Math.PI / 2;
            const waiting = pending === key || states[key] === "prompt";
            const blocked = !waiting && getPermissionTone(states[key]) === "bad";
            const on = selected.includes(key) && !blocked;
            const state = waiting ? "waiting" : blocked ? "blocked" : on ? "on" : "off";
            return (
              <button
                className={`sensor-toggle ${state}`}
                type="button"
                key={key}
                style={{
                  left: `${50 + RING_RADIUS * Math.cos(angle)}%`,
                  top: `${50 + RING_RADIUS * Math.sin(angle)}%`,
                }}
                onClick={() => onToggle(key)}
                disabled={isStarting || pending === key || states[key] === "unsupported"}
                aria-pressed={on}
                aria-label={`${label}: ${state}`}
              >
                <span className="sensor-toggle-icon">
                  <SensorIcon />
                  {(on || blocked) && <b aria-hidden="true">{on ? "✓" : "!"}</b>}
                </span>
                <span>{blocked ? `${label}: no access` : label}</span>
              </button>
            );
          })}
          <button
            className="permission-button"
            type="button"
            onClick={onOpen}
            disabled={isStarting || pending != null}
            aria-label="Open the app"
          >
            <PinIcon />
            <span>{isStarting ? "Opening" : "Open"}</span>
          </button>
        </div>
        <p className="permission-hint">You can change this later in Settings.</p>
      </section>
    </main>
  );
}
