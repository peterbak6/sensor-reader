import React, { useEffect, useRef, useState } from "react";
import { closeCamera, copyStill, measureTarget, openCamera } from "../lib/camera.js";
import { rgbToHex, rgbToLch } from "../lib/color-math.js";
import { useFrameLoop } from "../lib/use-frame-loop.js";
import ColorWheel from "./ColorWheel.jsx";
import { CameraActionIcon } from "./Icons.jsx";

const MEASURE_EVERY_MS = 120;
const DEFAULT_TARGET = { width: 0.25, height: 0.25 };
/** Below this chroma a color is practically gray and its hue is noise. */
const GRAY_CHROMA = 2;

function TargetSlider({ label, value, onChange }) {
  return (
    <label className="target-slider">
      <span>{label}</span>
      <input
        type="range"
        min="4"
        max="100"
        value={Math.round(value * 100)}
        onChange={(event) => onChange(Number(event.target.value) / 100)}
      />
    </label>
  );
}

/**
 * Camera color meter. `captured` ({ rgb, target, still }) is kept by the parent,
 * so the last measurement survives opening another widget.
 * `withCamera(action)` runs the action and handles permission errors.
 */
export default function ColorSection({ captured, onCapture, withCamera }) {
  const [status, setStatus] = useState("off"); // off | starting | live
  const [target, setTarget] = useState(captured?.target ?? DEFAULT_TARGET);
  const [rgb, setRgb] = useState(captured?.rgb ?? null);
  const videoRef = useRef(null);
  const stillRef = useRef(null);
  const streamRef = useRef(null);
  const mountedRef = useRef(false);
  const elapsedRef = useRef(0);
  const live = status === "live";

  function turnOff() {
    closeCamera(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  useEffect(() => {
    mountedRef.current = true;
    if (captured) copyStill(captured.still, stillRef.current);
    return () => {
      mountedRef.current = false;
      turnOff();
    };
  }, []);

  function start() {
    setStatus("starting");
    withCamera(async () => {
      try {
        const stream = await openCamera();
        if (!mountedRef.current) {
          closeCamera(stream);
          return;
        }
        streamRef.current = stream;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        elapsedRef.current = MEASURE_EVERY_MS;
        setStatus("live");
      } catch (error) {
        turnOff();
        if (mountedRef.current) setStatus("off");
        throw error;
      }
    });
  }

  /** Keep this picture and its color, and switch the camera off. */
  function capture() {
    const color = measureTarget(videoRef.current, target);
    if (color) {
      copyStill(videoRef.current, stillRef.current);
      const still = document.createElement("canvas");
      copyStill(stillRef.current, still);
      setRgb(color);
      onCapture({ rgb: color, target, still });
    }
    turnOff();
    setStatus("off");
  }

  // Leaving the browser must not keep the camera on.
  const captureRef = useRef(capture);
  captureRef.current = capture;
  useEffect(() => {
    if (!live) return undefined;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") captureRef.current();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [live]);

  useFrameLoop((dtMs) => {
    if (!live) return;
    elapsedRef.current += dtMs;
    if (elapsedRef.current < MEASURE_EVERY_MS) return;
    elapsedRef.current = 0;
    const color = measureTarget(videoRef.current, target);
    if (color) setRgb(color);
  });

  /** On a captured picture, resizing the target measures that picture again. */
  function resize(patch) {
    const next = { ...target, ...patch };
    setTarget(next);
    if (!live && captured) {
      const color = measureTarget(captured.still, next);
      setRgb(color);
      onCapture({ ...captured, rgb: color, target: next });
    }
  }

  const hex = rgb && rgbToHex(rgb);
  const lch = rgb && rgbToLch(rgb);
  const isGray = lch && lch.c < GRAY_CHROMA;
  const rows = [
    ["RGB", rgb ? rgb.join(", ") : "–"],
    ["HEX", hex ?? "–"],
    ["L", lch ? lch.l.toFixed(1) : "–"],
    ["C", lch ? lch.c.toFixed(1) : "–"],
    ["h", lch ? (isGray ? "gray" : `${lch.h.toFixed(0)}°`) : "–"],
  ];

  return (
    <section className="sensor-section">
      <div className="section-header">
        <h2 className="section-title">Color</h2>
        <div className="section-controls">
          <span className="record-clock">
            {live ? "Capture" : status === "starting" ? "Starting" : "Start camera"}
          </span>
          <button
            className={`record-button ${live ? "shutter" : ""}`}
            type="button"
            onClick={live ? capture : start}
            disabled={status === "starting"}
            aria-label={live ? "Capture color" : "Start camera"}
          >
            {live ? <span /> : <CameraActionIcon />}
          </button>
        </div>
      </div>

      <div className="color-meter">
        <div className="camera-window">
          <video ref={videoRef} hidden={!live} playsInline muted aria-label="Camera" />
          <canvas ref={stillRef} hidden={live || !captured} aria-label="Captured picture" />
          {!live && !captured && <p>{status === "starting" ? "Starting camera" : "Camera is off"}</p>}
          {(live || captured) && (
            <span
              className="camera-target"
              style={{ width: `${target.width * 100}%`, height: `${target.height * 100}%` }}
            />
          )}
        </div>
        <ColorWheel lch={lch} hex={hex} />
        <div className="target-sliders">
          <TargetSlider label="Width" value={target.width} onChange={(width) => resize({ width })} />
          <TargetSlider label="Height" value={target.height} onChange={(height) => resize({ height })} />
          <span className="color-swatch" style={{ background: hex ?? "transparent" }} />
        </div>
        <dl className="color-values">
          {rows.map(([label, value]) => (
            <React.Fragment key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </React.Fragment>
          ))}
        </dl>
      </div>
      <p className="settings-note sensor-note">
        Color as the camera shows it, not the true color in nature: the light, the exposure and
        the phone&apos;s image processing all change it.
      </p>
    </section>
  );
}
