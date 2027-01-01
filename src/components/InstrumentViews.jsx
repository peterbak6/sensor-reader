import React, { useEffect, useRef, useState } from "react";
import { formatValue } from "../lib/sensor-utils.js";
import {
  BUBBLE_RADIUS_PX,
  LEVEL_THRESHOLD_DEG,
  bubbleTarget,
  stepBubble,
  stepDial,
  tiltDegrees,
  tiltToPx,
} from "../lib/instrument-motion.js";

const MAPLIBRE_VERSION = "4.7.1";
const MAPLIBRE_SCRIPT_ID = "maplibre-gl-script";
const MAPLIBRE_STYLE_ID = "maplibre-gl-style";
const FALLBACK_COORDS = [35.093, 32.661];
// OpenFreeMap: OpenStreetMap vector tiles, no API key. Other styles: liberty, bright, dark.
const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
// Vector labels are shaped in the browser; Hebrew/Arabic need this plugin. 0.3.0 fails with MapLibre 4.
const RTL_PLUGIN_URL =
  "https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.2.3/mapbox-gl-rtl-text.js";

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

/** Calls onFrame(dtMs) on every display frame while the component is mounted. */
function useFrameLoop(onFrame) {
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;

  useEffect(() => {
    let last = performance.now();
    let frameId = requestAnimationFrame(function tick(now) {
      // Capped so returning from the background doesn't cause a leap.
      const dtMs = Math.min(100, Math.max(0, now - last));
      last = now;
      onFrameRef.current(dtMs);
      frameId = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frameId);
  }, []);
}

function getLevelState(beta, gamma) {
  if (typeof beta !== "number" || typeof gamma !== "number") return "off";
  const betaLevel = Math.abs(beta) <= LEVEL_THRESHOLD_DEG;
  const gammaLevel = Math.abs(gamma) <= LEVEL_THRESHOLD_DEG;

  if (tiltDegrees(beta, gamma) <= LEVEL_THRESHOLD_DEG) return "exact";
  if (betaLevel || gammaLevel) return "partial";
  return "off";
}

function locationToLngLat(location) {
  if (
    typeof location?.latitude === "number" &&
    typeof location?.longitude === "number"
  ) {
    return [location.longitude, location.latitude];
  }
  return FALLBACK_COORDS;
}

function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);

  return new Promise((resolve, reject) => {
    let link = document.getElementById(MAPLIBRE_STYLE_ID);
    if (!link) {
      link = document.createElement("link");
      link.id = MAPLIBRE_STYLE_ID;
      link.rel = "stylesheet";
      link.href = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.css`;
      document.head.appendChild(link);
    }

    let script = document.getElementById(MAPLIBRE_SCRIPT_ID);
    if (!script) {
      script = document.createElement("script");
      script.id = MAPLIBRE_SCRIPT_ID;
      script.src = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.js`;
      script.async = true;
      script.onload = () => resolve(window.maplibregl);
      script.onerror = () => reject(new Error("MapLibre failed to load"));
      document.head.appendChild(script);
      return;
    }

    script.addEventListener("load", () => resolve(window.maplibregl), { once: true });
    script.addEventListener("error", () => reject(new Error("MapLibre failed to load")), {
      once: true,
    });
  });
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

export function LevelView({ orientation, onClose }) {
  const alpha = orientation.smoothed.alpha;
  const beta = orientation.smoothed.beta;
  const gamma = orientation.smoothed.gamma;
  const tilt = tiltDegrees(beta, gamma);
  const levelState = getLevelState(beta, gamma);
  const ballRef = useRef(null);
  const bubbleRef = useRef({ x: 0, y: 0, vx: 0, vy: 0 });
  // Raw angles: smoothing beta and gamma separately breaks where gamma flips.
  // The spring does the smoothing here.
  const target = bubbleTarget(orientation.raw.beta, orientation.raw.gamma);

  useFrameLoop((dtMs) => {
    if (!target) return;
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
        <p className="level-tilt">{`${formatValue(tilt, 1)}° tilt`}</p>
      </section>
    </main>
  );
}

export function MapView({ location, onClose }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const [mapError, setMapError] = useState(null);
  const lngLat = locationToLngLat(location);
  const hasLocation =
    typeof location?.latitude === "number" &&
    typeof location?.longitude === "number";

  useEffect(() => {
    let cancelled = false;

    loadMapLibre()
      .then((maplibregl) => {
        if (cancelled || !containerRef.current || mapRef.current) return;

        if (maplibregl.getRTLTextPluginStatus() === "unavailable") {
          maplibregl
            .setRTLTextPlugin(RTL_PLUGIN_URL, true)
            .catch((error) => console.warn("RTL text plugin failed to load", error));
        }

        mapRef.current = new maplibregl.Map({
          container: containerRef.current,
          style: MAP_STYLE_URL,
          center: lngLat,
          zoom: hasLocation ? 15 : 12,
          attributionControl: { compact: true },
        });

        markerRef.current = new maplibregl.Marker({ color: "#e50914" })
          .setLngLat(lngLat)
          .addTo(mapRef.current);

        requestAnimationFrame(() => mapRef.current?.resize());
      })
      .catch((error) => {
        if (!cancelled) setMapError(error.message);
      });

    return () => {
      cancelled = true;
      markerRef.current?.remove();
      markerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapRef.current || !markerRef.current) return;
    markerRef.current.setLngLat(lngLat);
    mapRef.current.easeTo({ center: lngLat, duration: 300 });
  }, [lngLat[0], lngLat[1]]);

  return (
    <main className="instrument-screen">
      <header className="instrument-header">
        <h1>My Sensor Reader</h1>
        <button
          className="instrument-close-button"
          type="button"
          onClick={onClose}
          aria-label="Close map"
        >
          ×
        </button>
      </header>
      <section className="instrument-body map-body" aria-label="GPS map">
        <p className="map-readout">
          {hasLocation
            ? `${formatValue(location.latitude, 6)}, ${formatValue(location.longitude, 6)}`
            : "35.093000, 32.661000"}
        </p>
        <div className="map-widget" ref={containerRef}>
          {mapError && <p className="map-error">{mapError}</p>}
        </div>
      </section>
    </main>
  );
}
