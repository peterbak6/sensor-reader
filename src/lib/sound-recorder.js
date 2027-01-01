import {
  BAND_COUNT,
  FFT_SIZE,
  FRAME_MS,
  MAX_FRAMES,
  MIN_DB,
  fillBands,
  measure,
} from "./sound-analysis.js";

const EMPTY = { loudness: null, peak: null, tone: null, brightness: null };
/** A tone counts once it holds within a semitone for this many frames. */
const TONE_STABLE_FRAMES = 3;
const SEMITONE = 2 ** (1 / 12);

/**
 * Ask for the microphone. `raw` turns off the phone's voice processing, for
 * this stream only: nothing is changed in the browser or on the phone.
 */
function openMicrophone(raw) {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: !raw,
      noiseSuppression: !raw,
      autoGainControl: !raw,
    },
  });
}

const closeStream = (stream) => stream?.getTracks().forEach((track) => track.stop());

export const isMicrophoneSupported = () =>
  Boolean(navigator.mediaDevices?.getUserMedia && (window.AudioContext || window.webkitAudioContext));

/** Trigger the permission prompt, then release the microphone right away. */
export async function requestMicrophonePermission() {
  closeStream(await openMicrophone(true));
}

/**
 * Analyzes the microphone live. Keeps only band levels in memory, never audio.
 * `onChange(snapshot)` is called for every frame and every status change.
 */
export class SoundRecorder {
  constructor(onChange) {
    this.onChange = onChange;
    this.status = "idle"; // idle | requesting | recording | stopped
    this.recordingId = 0;
    this.levels = new Float32Array(MAX_FRAMES * BAND_COUNT);
    this.maxLevels = new Float32Array(BAND_COUNT);
    this._clear();
    this._stop = this.stop.bind(this);
    this._onVisibility = () => {
      if (document.visibilityState === "hidden") this.stop();
    };
  }

  _clear() {
    this.frameCount = 0;
    this.measures = []; // loudness, peak, tone, brightness of every frame
    this.startedAt = null;
    this.maxLevels.fill(MIN_DB);
    this.current = EMPTY;
    this.max = EMPTY;
    this.processing = null;
    this._lastTone = null;
    this._toneRun = 0;
  }

  get seconds() {
    return (this.frameCount * FRAME_MS) / 1000;
  }

  /** Band levels of one frame. */
  frame(index) {
    return this.levels.subarray(index * BAND_COUNT, (index + 1) * BAND_COUNT);
  }

  snapshot() {
    const { status, seconds, current, max, processing } = this;
    return { status, seconds, current, max, processing };
  }

  _emit() {
    this.onChange(this.snapshot());
  }

  /** Must be called from a tap: iOS only starts audio from a user gesture. */
  async start(raw) {
    if (this.status === "requesting" || this.status === "recording") return;
    this._clear();
    this.recordingId += 1;
    this.status = "requesting";
    this._emit();

    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      this._context = new AudioContextClass();
      const resumed = this._context.resume();
      this._stream = await openMicrophone(raw);
      await resumed;

      const [track] = this._stream.getAudioTracks();
      track.addEventListener("ended", this._stop);
      const settings = track.getSettings?.() ?? {};
      this.processing = {
        echoCancellation: settings.echoCancellation ?? null,
        noiseSuppression: settings.noiseSuppression ?? null,
        autoGainControl: settings.autoGainControl ?? null,
      };

      const analyser = this._context.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      analyser.smoothingTimeConstant = 0;
      // Silent path to the output, so every browser keeps pulling samples through.
      const mute = this._context.createGain();
      mute.gain.value = 0;
      this._context.createMediaStreamSource(this._stream).connect(analyser);
      analyser.connect(mute).connect(this._context.destination);

      this._analyser = analyser;
      this._samples = new Float32Array(analyser.fftSize);
      this._spectrum = new Float32Array(analyser.frequencyBinCount);
      this._startedAt = null;
      document.addEventListener("visibilitychange", this._onVisibility);
      this.status = "recording";
      this._timer = setInterval(() => this._tick(), FRAME_MS);
      this._emit();
    } catch (error) {
      this._release();
      this.status = "idle";
      this._emit();
      throw error;
    }
  }

  _tick() {
    // iOS interrupts audio for calls and Siri.
    if (this._context.state === "interrupted") {
      this.stop();
      return;
    }
    this._analyser.getFloatTimeDomainData(this._samples);
    if (this._startedAt == null) {
      // The clock starts once the window is filled with real samples.
      if (this._samples[0] === 0) return;
      this._startedAt = performance.now();
      this.startedAt = new Date().toISOString();
    }
    this._analyser.getFloatFrequencyData(this._spectrum);

    const due = Math.floor((performance.now() - this._startedAt) / FRAME_MS) + 1;
    const end = Math.min(due, MAX_FRAMES);
    if (end > this.frameCount) {
      const { sampleRate } = this._context;
      const bands = fillBands(this._spectrum, sampleRate, this.frame(this.frameCount));
      // A late timer leaves a gap; hold this frame so the time axis stays true.
      for (let index = this.frameCount + 1; index < end; index += 1) {
        this.frame(index).set(bands);
      }
      this.frameCount = end;
      bands.forEach((level, band) => {
        if (level > this.maxLevels[band]) this.maxLevels[band] = level;
      });
      this._summarize(measure(this._samples, this._spectrum, sampleRate));
      while (this.measures.length < end) this.measures.push(this.current);
      this._emit();
    }
    if (due >= MAX_FRAMES) this.stop();
  }

  _summarize(now) {
    const ratio = now.tone && this._lastTone ? now.tone / this._lastTone : 0;
    const steady = ratio > 1 / SEMITONE && ratio < SEMITONE;
    this._toneRun = now.tone ? (steady ? this._toneRun + 1 : 1) : 0;
    this._lastTone = now.tone;

    this.current = {
      ...now,
      tone: this._toneRun >= TONE_STABLE_FRAMES ? now.tone : null,
    };
    const max = {};
    for (const key of Object.keys(EMPTY)) {
      const values = [this.max[key], this.current[key]].filter((value) => value != null);
      max[key] = values.length ? Math.max(...values) : null;
    }
    this.max = max;
  }

  stop() {
    if (this.status !== "recording") return;
    this._release();
    this.status = "stopped";
    this._emit();
  }

  /** Let go of the microphone completely; its settings end with the stream. */
  _release() {
    clearInterval(this._timer);
    document.removeEventListener("visibilitychange", this._onVisibility);
    closeStream(this._stream);
    this._context?.close().catch(() => {});
    this._stream = null;
    this._context = null;
    this._analyser = null;
  }
}

