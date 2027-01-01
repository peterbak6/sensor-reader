import React, { useRef, useState } from "react";
import {
  BAND_COUNT,
  FRAME_MS,
  MAX_DB,
  MAX_FRAMES,
  MAX_SECONDS,
  MIN_DB,
  hzToUnit,
  noteName,
  unitToHz,
} from "../lib/sound-analysis.js";
import {
  CHART_LINE as LINE,
  clampUnit,
  drawXTick,
  drawYTick,
  preparePlot,
  strokeLine,
} from "../lib/plot.js";
import { useFrameLoop } from "../lib/use-frame-loop.js";
import PlotCanvas from "./PlotCanvas.jsx";
import RecordButton from "./RecordButton.jsx";
import { formatClock } from "./SoundSection.jsx";

const HZ_TICKS = [100, 200, 500, 1000, 2000, 5000, 10000];
const DB_TICKS = [-100, -80, -60, -40, -20, 0];
const TIME_STEPS = [0.5, 1, 2, 5, 10, 15];
const MAX_LINE = "rgba(255, 255, 255, 0.45)";

// One hue, dark to light: brighter always means louder.
const RAMP = ["#050b10", "#0b3b3c", "#14726c", "#2fb3a5", "#8ff0e2", "#f2fffc"];
const RAMP_RGB = RAMP.map((hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)));

const dbToUnit = (level) => clampUnit((level - MIN_DB) / (MAX_DB - MIN_DB));
const hzLabel = (hz) => (hz >= 1000 ? `${hz / 1000}k` : String(hz));

function rampColor(unit) {
  const position = unit * (RAMP_RGB.length - 1);
  const index = Math.min(RAMP_RGB.length - 2, Math.floor(position));
  return RAMP_RGB[index].map(
    (low, channel) => low + (RAMP_RGB[index + 1][channel] - low) * (position - index),
  );
}

/** Time shown on the x-axis: the full span while recording, then the actual length. */
const timeSpan = (recorder) =>
  recorder.status === "stopped" ? Math.max(0.5, recorder.seconds) : MAX_SECONDS;

/** One pixel per frame and band, painted only for frames not painted yet. */
function paintFrames(cache, recorder) {
  if (!cache.canvas) {
    cache.canvas = document.createElement("canvas");
    cache.canvas.width = MAX_FRAMES;
    cache.canvas.height = BAND_COUNT;
  }
  const context = cache.canvas.getContext("2d");
  if (cache.recordingId !== recorder.recordingId) {
    context.clearRect(0, 0, MAX_FRAMES, BAND_COUNT);
    cache.recordingId = recorder.recordingId;
    cache.painted = 0;
  }
  const count = recorder.frameCount - cache.painted;
  if (count <= 0) return;
  const image = context.createImageData(count, BAND_COUNT);
  for (let column = 0; column < count; column += 1) {
    const levels = recorder.frame(cache.painted + column);
    for (let band = 0; band < BAND_COUNT; band += 1) {
      const at = ((BAND_COUNT - 1 - band) * count + column) * 4;
      const [red, green, blue] = rampColor(dbToUnit(levels[band]));
      image.data[at] = red;
      image.data[at + 1] = green;
      image.data[at + 2] = blue;
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, cache.painted, 0);
  cache.painted = recorder.frameCount;
}

function drawSpectrogram(canvas, cache, recorder, selection) {
  paintFrames(cache, recorder);
  const plot = preparePlot(canvas);
  const { context, left, top, width, height } = plot;
  const span = timeSpan(recorder);

  context.fillStyle = RAMP[0];
  context.fillRect(left, top, width, height);
  if (recorder.frameCount > 0) {
    context.imageSmoothingEnabled = false;
    context.drawImage(
      cache.canvas,
      0, 0, recorder.frameCount, BAND_COUNT,
      left, top, (recorder.seconds / span) * width, height,
    );
  }

  HZ_TICKS.forEach((hz) => drawYTick(plot, top + (1 - hzToUnit(hz)) * height, hzLabel(hz)));
  const step = TIME_STEPS.find((candidate) => span / candidate <= 7) ?? 15;
  for (let time = 0; time <= span; time += step) drawXTick(plot, time / span, `${time}s`);

  if (selection) {
    const mark = "rgba(255, 255, 255, 0.9)";
    if (selection.seconds != null) {
      const x = left + (selection.seconds / span) * width;
      strokeLine(context, mark, x, top, x, top + height);
    }
    const y = top + (1 - hzToUnit(selection.hz)) * height;
    strokeLine(context, mark, left, y, left + width, y);
  }
}

function drawSpectrum(canvas, recorder, levels, selection) {
  const plot = preparePlot(canvas);
  const { context, left, top, width, height } = plot;
  const yOf = (level) => top + (1 - dbToUnit(level)) * height;

  DB_TICKS.forEach((level) => drawYTick(plot, yOf(level), String(level)));
  HZ_TICKS.forEach((hz) => drawXTick(plot, hzToUnit(hz), hzLabel(hz)));
  if (!levels) return;

  const drawSeries = (series, color, lineWidth) => {
    context.strokeStyle = color;
    context.lineWidth = lineWidth;
    context.lineJoin = "round";
    context.beginPath();
    series.forEach((level, band) => {
      context.lineTo(left + ((band + 0.5) / BAND_COUNT) * width, yOf(level));
    });
    context.stroke();
  };
  drawSeries(recorder.maxLevels, MAX_LINE, 1.5);
  drawSeries(levels, LINE, 2);

  if (selection) {
    const x = left + hzToUnit(selection.hz) * width;
    context.lineWidth = 1;
    strokeLine(context, "rgba(255, 255, 255, 0.9)", x, top, x, top + height);
  }
}

const frameAt = (recorder, seconds) =>
  Math.min(recorder.frameCount - 1, Math.floor((seconds * 1000) / FRAME_MS));

export default function SoundView({ recorder, sound, permission, onStart, onStop, onClose }) {
  const heatRef = useRef(null);
  const lineRef = useRef(null);
  const cacheRef = useRef({ canvas: null, recordingId: null, painted: 0 });
  // { seconds: number | null, hz }; seconds null = follow the live sound.
  const [selection, setSelection] = useState(null);
  const hasData = recorder.frameCount > 0;

  const levelsNow = () => {
    if (recorder.frameCount === 0) return null;
    return recorder.frame(
      selection?.seconds != null
        ? frameAt(recorder, selection.seconds)
        : recorder.frameCount - 1,
    );
  };

  useFrameLoop(() => {
    const shown = recorder.frameCount > 0 ? selection : null;
    drawSpectrogram(heatRef.current, cacheRef.current, recorder, shown);
    drawSpectrum(lineRef.current, recorder, levelsNow(), shown);
  });

  const start = () => {
    setSelection(null);
    onStart();
  };
  const pickMoment = ({ x, y }) => {
    if (!hasData) return;
    const seconds = Math.min(x * timeSpan(recorder), recorder.seconds - FRAME_MS / 1000);
    setSelection({ seconds: Math.max(0, seconds), hz: unitToHz(1 - y) });
  };
  const pickFrequency = ({ x }) => {
    if (hasData) setSelection((now) => ({ seconds: now?.seconds ?? null, hz: unitToHz(x) }));
  };

  let readout = hasData
    ? "Tap a chart to read its values"
    : permission === "denied" || permission === "unsupported" || permission === "error"
      ? `Microphone: ${permission}`
      : "Tap the red dot to start";
  if (hasData && selection) {
    const band = Math.min(BAND_COUNT - 1, Math.floor(hzToUnit(selection.hz) * BAND_COUNT));
    const when = selection.seconds == null ? "latest" : `${selection.seconds.toFixed(1)} s`;
    readout = `${when} · ${Math.round(selection.hz)} Hz (${noteName(selection.hz)}) · ${Math.round(levelsNow()[band])} dB`;
  }
  const lineName =
    selection?.seconds != null
      ? `At ${selection.seconds.toFixed(1)} s`
      : sound.status === "recording"
        ? "Now"
        : "Last moment";

  return (
    <main className="instrument-screen">
      <header className="instrument-header">
        <h1>My Sensor Reader</h1>
        <button
          className="instrument-close-button"
          type="button"
          onClick={onClose}
          aria-label="Close sound charts"
        >
          ×
        </button>
      </header>
      <section className="instrument-body sound-body" aria-label="Sound charts">
        <div className="sound-controls">
          <RecordButton status={sound.status} onStart={start} onStop={onStop} />
          <strong>{`${formatClock(sound.seconds)} / ${formatClock(MAX_SECONDS)}`}</strong>
          <span className="sound-readout">{readout}</span>
          {hasData && selection && (
            <button className="small-button" type="button" onClick={() => setSelection(null)}>
              Clear
            </button>
          )}
        </div>

        <div className="chart-heading">
          <h2>Spectrogram, Hz over time</h2>
          <div className="ramp-legend">
            <span>{`${MIN_DB}`}</span>
            <i style={{ background: `linear-gradient(to right, ${RAMP.join(", ")})` }} />
            <span>{`${MAX_DB} dB`}</span>
          </div>
        </div>
        <PlotCanvas
          className="sound-chart heat"
          canvasRef={heatRef}
          label="Spectrogram: time across, frequency up, brighter is louder"
          onPick={pickMoment}
        />

        <div className="chart-heading">
          <h2>Spectrum, dB over Hz</h2>
          <div className="line-legend">
            <span><i style={{ background: LINE }} />{lineName}</span>
            <span><i style={{ background: MAX_LINE }} />Max</span>
          </div>
        </div>
        <PlotCanvas
          className="sound-chart line"
          canvasRef={lineRef}
          label="Spectrum: frequency across, level up"
          onPick={pickFrequency}
        />
      </section>
    </main>
  );
}
