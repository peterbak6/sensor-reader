import React, { useEffect, useRef, useState } from "react";
import { MAX_ACCURACY_M, circleRing } from "../lib/gps-track.js";
import { CHART_LINE, drawXTick, drawYTick, niceTicks, preparePlot, strokeLine } from "../lib/plot.js";
import { formatValue } from "../lib/sensor-utils.js";
import PlotCanvas from "./PlotCanvas.jsx";

const MAPLIBRE_VERSION = "4.7.1";
const MAPLIBRE_SCRIPT_ID = "maplibre-gl-script";
const MAPLIBRE_STYLE_ID = "maplibre-gl-style";
const FALLBACK_COORDS = [35.093, 32.661];
// OpenFreeMap: OpenStreetMap vector tiles, no API key. Other styles: liberty, bright, dark.
const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
// Vector labels are shaped in the browser; Hebrew/Arabic need this plugin. 0.3.0 fails with MapLibre 4.
const RTL_PLUGIN_URL =
  "https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.2.3/mapbox-gl-rtl-text.js";

const TRACK_COLOR = "#0b6e99";
const POSITION_COLOR = "#e50914";
const TIME_STEPS_S = [5, 10, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];
const MIN_SPEED_RANGE_KMH = 5;
const MIN_ALTITUDE_RANGE_M = 20;

const toKmh = (speed) => (speed == null ? null : speed * 3.6);

function formatElapsed(seconds) {
  const whole = Math.round(seconds);
  const pad = (value) => String(value).padStart(2, "0");
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(whole % 60)}`
    : `${minutes}:${pad(whole % 60)}`;
}

const formatDistance = (meters) =>
  meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(2)} km`;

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
      document.head.appendChild(script);
    }
    script.addEventListener("load", () => resolve(window.maplibregl), { once: true });
    script.addEventListener(
      "error",
      () => {
        script.remove(); // so that opening the map again retries
        reject(new Error("MapLibre failed to load"));
      },
      { once: true },
    );
  });
}

const feature = (type, coordinates) => ({
  type: "Feature",
  properties: {},
  geometry: { type, coordinates },
});
const collection = (features) => ({ type: "FeatureCollection", features });

/** Accuracy below, then the track, then the moment picked in the charts. */
function addLayers(map) {
  ["accuracy", "track", "picked"].forEach((id) =>
    map.addSource(id, { type: "geojson", data: collection([]) }),
  );
  map.addLayer({
    id: "accuracy-fill",
    type: "fill",
    source: "accuracy",
    paint: { "fill-color": POSITION_COLOR, "fill-opacity": 0.1 },
  });
  map.addLayer({
    id: "accuracy-line",
    type: "line",
    source: "accuracy",
    paint: { "line-color": POSITION_COLOR, "line-opacity": 0.5, "line-width": 1 },
  });
  map.addLayer({
    id: "track-line",
    type: "line",
    source: "track",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": TRACK_COLOR, "line-width": 4 },
  });
  map.addLayer({
    id: "picked-point",
    type: "circle",
    source: "picked",
    paint: {
      "circle-radius": 7,
      "circle-color": CHART_LINE,
      "circle-stroke-color": "#07121f",
      "circle-stroke-width": 2,
    },
  });
}

/** One value over time; missing values and pauses leave a gap. */
function drawTimeChart(canvas, track, { valueOf, bandOf, minRange, fromZero }, picked) {
  const plot = preparePlot(canvas);
  const { context, left, top, width, height } = plot;
  const { samples } = track;
  const values = samples.flatMap((sample) => {
    const value = valueOf(sample);
    if (value == null) return [];
    const band = bandOf?.(sample) ?? 0;
    return [value - band, value + band];
  });
  if (values.length === 0) return;

  let low = fromZero ? 0 : values.reduce((a, b) => Math.min(a, b));
  let high = values.reduce((a, b) => Math.max(a, b));
  const missing = minRange - (high - low);
  if (missing > 0) {
    high += fromZero ? missing : missing / 2;
    low -= fromZero ? 0 : missing / 2;
  }
  const span = Math.max(1, track.seconds);
  const xOf = (sample) => left + ((sample.time - samples[0].time) / 1000 / span) * width;
  const yOf = (value) => top + (1 - (value - low) / (high - low)) * height;

  niceTicks(low, high, 3).forEach((value) => drawYTick(plot, yOf(value), String(value)));
  const step = TIME_STEPS_S.find((candidate) => span / candidate <= 5) ?? 14400;
  for (let time = 0; time <= span; time += step) drawXTick(plot, time / span, formatElapsed(time));

  const runs = [];
  samples.forEach((sample) => {
    if (valueOf(sample) == null) {
      runs.push([]);
      return;
    }
    if (runs.length === 0 || sample.afterGap) runs.push([]);
    runs.at(-1).push(sample);
  });

  context.save();
  context.beginPath();
  context.rect(left, top - 2, width + 2, height + 4);
  context.clip();
  context.lineJoin = "round";
  runs.filter((run) => run.length > 0).forEach((run) => {
    if (bandOf) {
      context.fillStyle = "rgba(77, 214, 198, 0.18)";
      context.beginPath();
      run.forEach((sample) => context.lineTo(xOf(sample), yOf(valueOf(sample) + bandOf(sample))));
      [...run].reverse().forEach((sample) =>
        context.lineTo(xOf(sample), yOf(valueOf(sample) - bandOf(sample))),
      );
      context.fill();
    }
    context.strokeStyle = CHART_LINE;
    context.lineWidth = 2;
    context.beginPath();
    run.forEach((sample) => context.lineTo(xOf(sample), yOf(valueOf(sample))));
    context.stroke();
  });
  context.restore();

  if (picked) {
    strokeLine(context, "rgba(255, 255, 255, 0.9)", xOf(picked), top, xOf(picked), top + height);
  }
}

const SPEED_CHART = {
  valueOf: (sample) => toKmh(sample.speed),
  minRange: MIN_SPEED_RANGE_KMH,
  fromZero: true,
};
const ALTITUDE_CHART = {
  valueOf: (sample) => sample.altitude,
  bandOf: (sample) => sample.altitudeAccuracy ?? 0,
  minRange: MIN_ALTITUDE_RANGE_M,
};

/** Live position with its accuracy, the route so far, and speed and altitude. */
export default function MapView({ location, track, onClose }) {
  const containerRef = useRef(null);
  const speedRef = useRef(null);
  const altitudeRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState(null);
  const [following, setFollowing] = useState(true);
  const [picked, setPicked] = useState(null);
  const [layoutKey, setLayoutKey] = useState(0);

  const { longitude, latitude, accuracy } = location;
  const hasLocation = typeof latitude === "number" && typeof longitude === "number";
  const hasPath = track.segments.some((segment) => segment.length > 1);

  useEffect(() => {
    let cancelled = false;
    const onResize = () => setLayoutKey((key) => key + 1);
    window.addEventListener("resize", onResize);

    loadMapLibre()
      .then((maplibregl) => {
        if (cancelled || !containerRef.current || mapRef.current) return;

        if (maplibregl.getRTLTextPluginStatus() === "unavailable") {
          maplibregl
            .setRTLTextPlugin(RTL_PLUGIN_URL, true)
            .catch((error) => console.warn("RTL text plugin failed to load", error));
        }

        const map = new maplibregl.Map({
          container: containerRef.current,
          style: MAP_STYLE_URL,
          center: FALLBACK_COORDS,
          zoom: 12,
          attributionControl: { compact: true },
        });
        mapRef.current = map;
        markerRef.current = new maplibregl.Marker({ color: POSITION_COLOR });
        map.on("dragstart", () => setFollowing(false));
        map.on("load", () => {
          addLayers(map);
          setMapReady(true);
        });
        requestAnimationFrame(() => mapRef.current?.resize());
      })
      .catch((error) => {
        if (!cancelled) setMapError(error.message);
      });

    return () => {
      cancelled = true;
      window.removeEventListener("resize", onResize);
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  const shownRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !hasLocation) return;
    const center = [longitude, latitude];
    markerRef.current.setLngLat(center).addTo(map);
    map.getSource("accuracy").setData(
      collection(
        accuracy ? [feature("Polygon", [circleRing(longitude, latitude, accuracy)])] : [],
      ),
    );
    if (!shownRef.current) map.jumpTo({ center, zoom: 16 });
    else if (following) map.easeTo({ center, duration: 300 });
    shownRef.current = true;
  }, [mapReady, longitude, latitude, accuracy, following]);

  useEffect(() => {
    if (!mapReady) return;
    const lines = track.segments
      .filter((segment) => segment.length > 1)
      .map((segment) => segment.map(({ lng, lat }) => [lng, lat]));
    mapRef.current
      .getSource("track")
      .setData(collection(lines.length ? [feature("MultiLineString", lines)] : []));
  }, [mapReady, track.version]);

  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current;
    const point = picked && [picked.lng, picked.lat];
    map.getSource("picked").setData(collection(point ? [feature("Point", point)] : []));
    if (point && !map.getBounds().contains(point)) {
      setFollowing(false);
      map.easeTo({ center: point, duration: 300 });
    }
  }, [mapReady, picked]);

  useEffect(() => {
    drawTimeChart(speedRef.current, track, SPEED_CHART, picked);
    drawTimeChart(altitudeRef.current, track, ALTITUDE_CHART, picked);
  }, [track.version, picked, layoutKey]);

  const pick = ({ x }) => setPicked(track.sampleAt(x * track.seconds));

  function showWholeTrack() {
    const points = track.segments.flat();
    const lngs = points.map((point) => point.lng);
    const lats = points.map((point) => point.lat);
    const edge = (values, compare) => values.reduce((a, b) => compare(a, b));
    setFollowing(false);
    mapRef.current.fitBounds(
      [
        [edge(lngs, Math.min), edge(lats, Math.min)],
        [edge(lngs, Math.max), edge(lats, Math.max)],
      ],
      { padding: 40, maxZoom: 17, duration: 500 },
    );
  }

  function clearTrack() {
    if (!window.confirm("Clear the track? It can't be brought back.")) return;
    track.clear();
    setPicked(null);
    setLayoutKey((key) => key + 1);
  }

  let status = "Waiting for GPS. Is Location turned on?";
  if (hasLocation) {
    status = `${formatValue(latitude, 6)}, ${formatValue(longitude, 6)} (±${Math.round(accuracy)} m)`;
  }
  const shown = picked ?? track.samples.at(-1);
  const when = picked ? `at ${formatElapsed((picked.time - track.samples[0].time) / 1000)}` : "now";
  const speed = toKmh(shown?.speed);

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
        <p className="map-readout">{status}</p>
        <div className="map-widget" ref={containerRef}>
          {mapError && <p className="map-error">{mapError}</p>}
        </div>

        <div className="track-bar">
          <strong>{`${formatDistance(track.distance)} in ${formatElapsed(track.seconds)}`}</strong>
          {mapReady && hasLocation && !following && (
            <button className="small-button" type="button" onClick={() => setFollowing(true)}>
              Follow me
            </button>
          )}
          {mapReady && hasPath && (
            <button className="small-button" type="button" onClick={showWholeTrack}>
              Whole track
            </button>
          )}
          {track.samples.length > 0 && (
            <button className="small-button" type="button" onClick={clearTrack}>
              Clear
            </button>
          )}
        </div>
        {hasLocation && accuracy > MAX_ACCURACY_M && (
          <p className="track-note">
            {`GPS is less certain than ±${MAX_ACCURACY_M} m, so the track is waiting.`}
          </p>
        )}

        <div className="chart-heading">
          <h2>Speed, km/h</h2>
          <span>{speed == null ? "Not reported" : `${speed.toFixed(1)} ${when}`}</span>
        </div>
        <PlotCanvas
          className="sound-chart track"
          canvasRef={speedRef}
          label="Speed over time"
          onPick={pick}
        />
        <div className="chart-heading">
          <h2>Altitude, m</h2>
          <span>
            {shown?.altitude == null
              ? "Not reported"
              : `${Math.round(shown.altitude)} ±${Math.round(shown.altitudeAccuracy ?? 0)} ${when}`}
          </span>
        </div>
        <PlotCanvas
          className="sound-chart track"
          canvasRef={altitudeRef}
          label="Altitude over time, with its accuracy as a band"
          onPick={pick}
        />
        <div className="track-bar">
          <span className="track-note">
            {picked ? "The dot on the map shows this moment." : "Tap a chart to find that moment on the map."}
          </span>
          {picked && (
            <button className="small-button" type="button" onClick={() => setPicked(null)}>
              Back to now
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
