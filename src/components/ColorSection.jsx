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
 * Camera color meter with a palette of captured colors. The parent keeps the
 * palette: { id, rgb, target, capturedAt, still }, where `still` (the picture)
 * is missing for colors from before the last reload.
 * `withCamera(action)` runs the action and handles permission errors.
 */
export default function ColorSection({ colors, onColorsChange, withCamera }) {
  const [status, setStatus] = useState("off"); // off | starting | live
  const [selectedId, setSelectedId] = useState(colors.at(-1)?.id ?? null);
  const [target, setTarget] = useState(colors.at(-1)?.target ?? DEFAULT_TARGET);
  const [liveRgb, setLiveRgb] = useState(null);
  const videoRef = useRef(null);
  const stillRef = useRef(null);
  const streamRef = useRef(null);
  const mountedRef = useRef(false);
  const elapsedRef = useRef(0);
  const live = status === "live";
  const isOff = status === "off";
  const selected = isOff ? colors.find((color) => color.id === selectedId) : null;
  const still = selected?.still;
  const rgb = isOff ? selected?.rgb : liveRgb;

  function turnOff() {
    closeCamera(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      turnOff();
    };
  }, []);

  useEffect(() => {
    if (still) copyStill(still, stillRef.current);
  }, [still]);

  function start() {
    setStatus("starting");
    setLiveRgb(null);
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

  /** Add this color and its picture to the palette, and switch the camera off. */
  function capture() {
    const color = measureTarget(videoRef.current, target);
    if (color) {
      const picture = document.createElement("canvas");
      copyStill(videoRef.current, picture);
      const now = new Date();
      const id = now.getTime();
      onColorsChange([
        ...colors,
        { id, rgb: color, target, capturedAt: now.toISOString(), still: picture },
      ]);
      setSelectedId(id);
    }
    turnOff();
    setStatus("off");
  }

  function select(color) {
    setSelectedId(color.id);
    setTarget(color.target);
  }

  function removeSelected() {
    const index = colors.indexOf(selected);
    const rest = colors.filter((color) => color !== selected);
    onColorsChange(rest);
    const next = rest[Math.min(index, rest.length - 1)];
    if (next) select(next);
    else setSelectedId(null);
  }

  function clearPalette() {
    if (!window.confirm("Remove all colors from the palette?")) return;
    onColorsChange([]);
    setSelectedId(null);
  }

  // Leaving the browser must not keep the camera on.
  useEffect(() => {
    if (!live) return undefined;
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") return;
      turnOff();
      setStatus("off");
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
    if (color) setLiveRgb(color);
  });

  /** On a captured picture, resizing the target measures that picture again. */
  function resize(patch) {
    const next = { ...target, ...patch };
    setTarget(next);
    if (still) {
      const changed = { ...selected, rgb: measureTarget(still, next), target: next };
      onColorsChange(colors.map((color) => (color === selected ? changed : color)));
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
          <canvas ref={stillRef} hidden={!still} aria-label="Captured picture" />
          {!live && !still && (
            <p>
              {status === "starting"
                ? "Starting camera"
                : selected
                  ? "Picture not kept"
                  : "Camera is off"}
            </p>
          )}
          {(live || still) && (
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
      {colors.length > 0 && (
        <div className="palette">
          <div className="palette-colors">
            {colors.map((color) => (
              <button
                type="button"
                key={color.id}
                style={{ background: rgbToHex(color.rgb) }}
                onClick={() => select(color)}
                disabled={!isOff}
                aria-pressed={color === selected}
                aria-label={`Show ${rgbToHex(color.rgb)}`}
              />
            ))}
          </div>
          {isOff && (
            <div className="copy-row">
              <span>
                {selected
                  ? `Captured ${new Date(selected.capturedAt).toLocaleString()}`
                  : "Tap a color to see its values."}
              </span>
              {selected && (
                <button className="small-button" type="button" onClick={removeSelected}>
                  Remove
                </button>
              )}
              <button className="small-button" type="button" onClick={clearPalette}>
                Clear all
              </button>
            </div>
          )}
        </div>
      )}
      <p className="settings-note sensor-note">
        Color as the camera shows it, not the true color in nature: the light, the exposure and
        the phone&apos;s image processing all change it.
      </p>
    </section>
  );
}
