import React, { useRef, useState } from "react";
import { formatValue } from "../lib/sensor-utils.js";
import { readStored, writeStored } from "../lib/storage.js";
import { useFrameLoop } from "../lib/use-frame-loop.js";
import {
  BUBBLE_RADIUS_PX,
  LEVEL_THRESHOLD_DEG,
  anglesFromUp,
  bubbleTarget,
  relativeAngles,
  stepBubble,
  stepDial,
  tiltDegrees,
  tiltToPx,
  upDirection,
} from "../lib/instrument-motion.js";

/** Let the tap's shake settle, then average this long. */
const ZERO_SETTLE_MS = 400;
const ZERO_AVERAGE_MS = 1000;

function normalizeDegrees(value) {
  if (typeof value !== "number" || Number.isNaN(value)) return null;
  return ((value % 360) + 360) % 360;
}

function cardinalFor(degrees) {
  if (degrees == null) return "--";
  const labels = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return labels[Math.round(degrees / 45) % labels.length];
}

function displayHeading(orientation) {
  const { webkitCompassHeading, alpha } = orientation.smoothed;
  if (webkitCompassHeading != null) return normalizeDegrees(webkitCompassHeading);
  // iOS has a compass but no trustworthy reading yet; its alpha isn't north-based.
  if (orientation.raw.webkitCompassHeading != null) return null;
  // alpha grows counterclockwise, a compass heading grows clockwise.
  return alpha == null ? null : normalizeDegrees(360 - alpha);
}

function getLevelState(beta, gamma) {
  if (typeof beta !== "number" || typeof gamma !== "number") return "off";
  const betaLevel = Math.abs(beta) <= LEVEL_THRESHOLD_DEG;
  const gammaLevel = Math.abs(gamma) <= LEVEL_THRESHOLD_DEG;

  if (tiltDegrees(beta, gamma) <= LEVEL_THRESHOLD_DEG) return "exact";
  if (betaLevel || gammaLevel) return "partial";
  return "off";
}

function TickMarks() {
  return Array.from({ length: 72 }, (_, index) => (
    <span
      className={index % 6 === 0 ? "compass-tick major" : "compass-tick"}
      style={{ transform: `rotate(${index * 5}deg)` }}
      key={index}
    />
  ));
}

function DegreeLabels() {
  return [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map(
    (degree) => (
      <span
        className="compass-degree"
        style={{ transform: `rotate(${degree}deg) translateY(-110px)` }}
        key={degree}
      >
        {degree}
      </span>
    ),
  );
}

export function CompassView({ orientation, onClose }) {
  const heading = displayHeading(orientation);
  const dialRef = useRef(null);
  const angleRef = useRef(null);
  const calibrating = heading == null && orientation.raw.webkitCompassHeading != null;
  const label = calibrating ? "Calibrating…" : heading == null ? "--" : `${Math.round(heading)}° ${cardinalFor(heading)}`;

  useFrameLoop((dtMs) => {
    if (heading == null) return;
    angleRef.current =
      angleRef.current == null ? heading : stepDial(angleRef.current, heading, dtMs);
    dialRef.current.style.transform = `rotate(${-angleRef.current}deg)`;
  });

  return (
    <main className="instrument-screen">
      <header className="instrument-header">
        <h1>My Sensor Reader</h1>
        <button
          className="instrument-close-button"
          type="button"
          onClick={onClose}
          aria-label="Close compass"
        >
          ×
        </button>
      </header>
      <section className="instrument-body compass-body" aria-label="Compass">
        <p className="instrument-value">{label}</p>
        <div className="compass-widget">
          <div className="compass-dial" ref={dialRef}>
            <TickMarks />
            <DegreeLabels />
            <span className="cardinal north">N</span>
            <span className="cardinal east">E</span>
            <span className="cardinal south">S</span>
            <span className="cardinal west">W</span>
          </div>
          <span className="compass-pointer" />
          <span className="compass-center" />
        </div>
      </section>
    </main>
  );
}

const LEVEL_RING_DEGREES = [5, 10, 20];

function LevelRing({ radius, label, className = "" }) {
  const size = radius * 2;
  return (
    <span className={`level-ring ${className}`} style={{ width: size, height: size }}>
      {label && <span className="level-ring-label">{label}</span>}
    </span>
  );
}

function describeZero(zero) {
  const { beta, gamma } = anglesFromUp(zero);
  return `β ${formatValue(beta, 1)}°, γ ${formatValue(gamma, 1)}°`;
}

export function LevelView({ orientation, onClose }) {
  // "Up" measured when the user pressed Set as zero; null = the phone's own zero.
  const [zero, setZero] = useState(() => readStored("level-zero"));
  const [zeroStatus, setZeroStatus] = useState(null); // null | measuring | face-down
  const captureRef = useRef(null);
  const { raw, smoothed } = orientation;
  const alpha = smoothed.alpha;
  const { beta, gamma } = relativeAngles(smoothed.beta, smoothed.gamma, zero);
  const tilt = tiltDegrees(beta, gamma);
  const levelState = getLevelState(beta, gamma);
  const ballRef = useRef(null);
  const bubbleRef = useRef({ x: 0, y: 0, vx: 0, vy: 0 });
  // Raw angles: smoothing beta and gamma separately breaks where gamma flips.
  // The spring does the smoothing here.
  const rawLevel = relativeAngles(raw.beta, raw.gamma, zero);
  const target = bubbleTarget(rawLevel.beta, rawLevel.gamma);

  function changeZero(next) {
    setZero(next);
    setZeroStatus(null);
    writeStored("level-zero", next);
  }

  function startZero() {
    captureRef.current = { elapsed: 0, sum: { x: 0, y: 0, z: 0 } };
    setZeroStatus("measuring");
  }

  function measureZero(dtMs) {
    const capture = captureRef.current;
    capture.elapsed += dtMs;
    if (capture.elapsed < ZERO_SETTLE_MS) return;
    const up = upDirection(raw.beta, raw.gamma);
    ["x", "y", "z"].forEach((axis) => {
      capture.sum[axis] += up[axis];
    });
    if (capture.elapsed < ZERO_SETTLE_MS + ZERO_AVERAGE_MS) return;

    captureRef.current = null;
    const { x, y, z } = capture.sum;
    const length = Math.hypot(x, y, z);
    if (length === 0 || z / length < -0.9) {
      setZeroStatus("face-down");
      return;
    }
    changeZero({ x: x / length, y: y / length, z: z / length });
  }

  useFrameLoop((dtMs) => {
    if (!target) return;
    if (captureRef.current) measureZero(dtMs);
    const { x, y } = stepBubble(bubbleRef.current, target, dtMs);
    ballRef.current.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
  });

  return (
    <main className="instrument-screen">
      <header className="instrument-header">
        <h1>My Sensor Reader</h1>
        <button
          className="instrument-close-button"
          type="button"
          onClick={onClose}
          aria-label="Close level"
        >
          ×
        </button>
      </header>
      <section className="instrument-body level-body" aria-label="Level">
        <div className="level-readouts">
          <span>{`α ${formatValue(alpha, 1)}°`}</span>
          <span>{`β ${formatValue(beta, 1)}°`}</span>
          <span>{`γ ${formatValue(gamma, 1)}°`}</span>
        </div>
        <div className="level-widget">
          <span className="level-line diagonal-a" />
          <span className="level-line diagonal-b" />
          {LEVEL_RING_DEGREES.map((degrees) => (
            <LevelRing radius={tiltToPx(degrees)} label={`${degrees}°`} key={degrees} />
          ))}
          {/* The bubble fits inside this ring exactly when the phone is level. */}
          <LevelRing
            className="target"
            radius={BUBBLE_RADIUS_PX + tiltToPx(LEVEL_THRESHOLD_DEG)}
          />
          <span
            className={`level-ball ${levelState}`}
            style={{ width: BUBBLE_RADIUS_PX * 2, height: BUBBLE_RADIUS_PX * 2 }}
            ref={ballRef}
          />
        </div>
        <p className="level-tilt">
          {`${formatValue(tilt, 1)}° tilt${zero ? " from your zero" : ""}`}
        </p>
        <div className="level-zero">
          <button
            className="small-button"
            type="button"
            onClick={startZero}
            disabled={!target || zeroStatus === "measuring"}
          >
            {zeroStatus === "measuring" ? "Hold still…" : "Set as zero"}
          </button>
          {zero && zeroStatus !== "measuring" && (
            <button className="small-button" type="button" onClick={() => changeZero(null)}>
              Reset
            </button>
          )}
        </div>
        <p className="level-tilt" aria-live="polite">
          {zeroStatus === "face-down"
            ? "Turn the screen up to set the zero."
            : zero
              ? `Zero was set at ${describeZero(zero)}.`
              : ""}
        </p>
      </section>
    </main>
  );
}
