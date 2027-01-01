import React, { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_PARAMS, SensorSmoother } from "./lib/sensor-noise-reduction.js";
import {
  CompassActionIcon,
  LevelActionIcon,
  MapActionIcon,
  MenuIcon,
} from "./components/Icons.jsx";
import { CompassView, LevelView } from "./components/InstrumentViews.jsx";
import MapView from "./components/MapView.jsx";
import StartScreen from "./components/StartScreen.jsx";
import SettingsModal from "./components/SettingsModal.jsx";
import SensorTable from "./components/SensorTable.jsx";
import ColorSection from "./components/ColorSection.jsx";
import DebugSection from "./components/DebugSection.jsx";
import SoundSection from "./components/SoundSection.jsx";
import SoundView from "./components/SoundView.jsx";
import {
  SoundRecorder,
  isMicrophoneSupported,
  requestMicrophonePermission,
} from "./lib/sound-recorder.js";
import { isCameraSupported, requestCameraPermission } from "./lib/camera.js";
import { loadSelection, saveSelection } from "./lib/sensor-selection.js";
import { GpsTrack } from "./lib/gps-track.js";
import { MAX_RECORDED_SAMPLES, buildExport, takeSample } from "./lib/export-json.js";
import { readStored, writeStored } from "./lib/storage.js";
import {
  buildFilterParamsForNoiseReduction,
  buildNoiseReductionSettings,
  getFieldState,
  getHeadingSource,
  getPermissionTone,
  getNoiseProfile,
  getProcessingIntervalMs,
  initialReadingFor,
  motionRawFromEvent,
  orientationRawFromEvent,
  round,
  formatSmoothedMotion,
  formatSmoothedOrientation,
  requestDevicePermission,
} from "./lib/sensor-utils.js";

const DEFAULT_NOISE_REDUCTION = 55;
const DEFAULT_DISPLAY_FPS = 4;
const DEFAULT_DISPLAY_DIGITS = 3;
const DEFAULT_PROCESSING_MODE = "native";

export default function App() {
  const [started, setStarted] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [selectedSensors, setSelectedSensors] = useState(loadSelection);
  const [pendingSensor, setPendingSensor] = useState(null);
  const [cameraSession, setCameraSession] = useState(0);
  const [filterParams, setFilterParams] = useState(DEFAULT_PARAMS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeInstrument, setActiveInstrument] = useState(null);
  const [status, setStatus] = useState("Starting");
  const [errors, setErrors] = useState([]);
  const [noiseReduction, setNoiseReduction] = useState(DEFAULT_NOISE_REDUCTION);
  const [displayFps, setDisplayFps] = useState(DEFAULT_DISPLAY_FPS);
  const [displayDigits, setDisplayDigits] = useState(DEFAULT_DISPLAY_DIGITS);
  const [processingMode, setProcessingMode] = useState(DEFAULT_PROCESSING_MODE);
  const [wakeLock, setWakeLock] = useState({
    supported: "wakeLock" in navigator,
    active: false,
    desired: false,
    status: "inactive",
    error: null,
  });
  const [reading, setReading] = useState(() =>
    initialReadingFor(DEFAULT_PARAMS, DEFAULT_NOISE_REDUCTION),
  );

  const [colors, setColors] = useState(() => readStored("palette") ?? []);
  // { startedAt, stoppedAt, samples }; samples grow in place, the count redraws.
  const recordingRef = useRef(null);
  const [isRecording, setIsRecording] = useState(false);
  const [, setSampleCount] = useState(0);
  const [rawMicrophone, setRawMicrophone] = useState(true);
  const recorderRef = useRef(null);
  if (!recorderRef.current) recorderRef.current = new SoundRecorder(handleSoundChange);
  const [sound, setSound] = useState(() => recorderRef.current.snapshot());

  const activeInstrumentRef = useRef(null);
  const watchIdRef = useRef(null);
  const trackRef = useRef(null);
  if (!trackRef.current) trackRef.current = new GpsTrack();
  const listenersRef = useRef({ motion: [], orientation: [] });
  const motionListeningRef = useRef(false);
  const orientationListeningRef = useRef(false);
  const wakeLockRef = useRef(null);
  const wakeLockDesiredRef = useRef(false);
  const smootherRef = useRef(
    new SensorSmoother(
      buildFilterParamsForNoiseReduction(DEFAULT_PARAMS, DEFAULT_NOISE_REDUCTION),
    ),
  );
  const displayRef = useRef({
    motion: 0,
    orientation: 0,
    sound: 0,
    soundStatus: "idle",
    eventCounts: { motion: 0, orientation: 0 },
    updateMs: Math.round(1000 / DEFAULT_DISPLAY_FPS),
  });

  const noiseProfile = useMemo(
    () => getNoiseProfile(noiseReduction),
    [noiseReduction],
  );

  useEffect(() => () => recorderRef.current.stop(), []);

  useEffect(() => saveSelection(selectedSensors), [selectedSensors]);

  // Colors are remembered, their pictures are not: too large for this storage.
  useEffect(() => {
    writeStored("palette", colors.map(({ still, ...color }) => color));
  }, [colors]);

  const readingRef = useRef(reading);
  readingRef.current = reading;

  // A steady clock, so all sensors share the same moments in the recording.
  useEffect(() => {
    if (!isRecording) return undefined;
    const timer = setInterval(() => {
      const { samples } = recordingRef.current;
      samples.push(takeSample(readingRef.current));
      setSampleCount(samples.length);
      if (samples.length >= MAX_RECORDED_SAMPLES) stopRecording();
    }, 1000 / displayFps);
    return () => clearInterval(timer);
  }, [isRecording, displayFps]);

  // The browser drops the wake lock whenever the page is hidden.
  useEffect(() => {
    const onVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        wakeLockDesiredRef.current &&
        !wakeLockRef.current
      ) {
        requestWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    activeInstrumentRef.current = activeInstrument;
  }, [activeInstrument]);

  const tables = useMemo(() => {
    const motion = reading.motion;
    const orientation = reading.orientation;

    return {
      acceleration: [
        ["x", motion.raw.acceleration?.x, motion.smoothed.acceleration?.x],
        ["y", motion.raw.acceleration?.y, motion.smoothed.acceleration?.y],
        ["z", motion.raw.acceleration?.z, motion.smoothed.acceleration?.z],
      ].map(([label, raw, smoothed]) => ({ label, raw, smoothed })),
      gravity: [
        [
          "x",
          motion.raw.accelerationIncludingGravity?.x,
          motion.smoothed.accelerationIncludingGravity?.x,
        ],
        [
          "y",
          motion.raw.accelerationIncludingGravity?.y,
          motion.smoothed.accelerationIncludingGravity?.y,
        ],
        [
          "z",
          motion.raw.accelerationIncludingGravity?.z,
          motion.smoothed.accelerationIncludingGravity?.z,
        ],
      ].map(([label, raw, smoothed]) => ({ label, raw, smoothed })),
      rotation: [
        [
          "alpha",
          motion.raw.rotationRate?.alpha,
          motion.smoothed.rotationRate?.alpha,
        ],
        ["beta", motion.raw.rotationRate?.beta, motion.smoothed.rotationRate?.beta],
        [
          "gamma",
          motion.raw.rotationRate?.gamma,
          motion.smoothed.rotationRate?.gamma,
        ],
      ].map(([label, raw, smoothed]) => ({ label, raw, smoothed })),
      orientation: [
        ["alpha", orientation.raw.alpha, orientation.smoothed.alpha],
        ["beta", orientation.raw.beta, orientation.smoothed.beta],
        ["gamma", orientation.raw.gamma, orientation.smoothed.gamma],
        [
          "compass",
          orientation.raw.webkitCompassHeading,
          orientation.smoothed.webkitCompassHeading,
        ],
        [
          "compass accuracy",
          orientation.raw.webkitCompassAccuracy,
          orientation.smoothed.webkitCompassAccuracy,
        ],
      ].map(([label, raw, smoothed]) => ({ label, raw, smoothed })),
    };
  }, [reading.motion, reading.orientation]);

  useEffect(() => {
    let cancelled = false;

    async function loadFilterParams() {
      try {
        const response = await fetch("/sensor-filter-params.json", {
          cache: "no-store",
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const params = await response.json();
        if (cancelled) return;
        setFilterParams(params);
        smootherRef.current.setParams(
          buildFilterParamsForNoiseReduction(params, noiseReduction, processingMode),
        );
        setReading((current) => ({
          ...current,
          filter: buildNoiseReductionSettings(params, noiseReduction),
        }));
      } catch (error) {
        console.warn("Using default sensor filter params", error);
      }
    }

    loadFilterParams();
    return () => {
      cancelled = true;
    };
  }, []);

  function addError(message) {
    setErrors((current) => [...current, message]);
  }

  function clearErrorsFor(prefix) {
    setErrors((current) =>
      current.filter((message) => !message.startsWith(`${prefix}:`)),
    );
  }

  function setPermission(key, value) {
    setReading((current) => ({
      ...current,
      permissions: { ...current.permissions, [key]: value },
    }));
  }

  function updateReading(patcher) {
    setReading((current) => ({
      ...patcher(current),
      timestamp: new Date().toISOString(),
    }));
  }

  function listen(sensor, eventName, handler) {
    window.addEventListener(eventName, handler);
    listenersRef.current[sensor].push(() => {
      window.removeEventListener(eventName, handler);
    });
  }

  function stopListening(sensor) {
    listenersRef.current[sensor].forEach((remove) => remove());
    listenersRef.current[sensor] = [];
  }

  function shouldUpdateDisplay(key, now) {
    if (now - displayRef.current[key] < displayRef.current.updateMs) return false;
    displayRef.current[key] = now;
    return true;
  }

  function updateNoiseReduction(level) {
    const nextLevel = Math.min(100, Math.max(0, Number(level)));
    const nextParams = buildFilterParamsForNoiseReduction(
      filterParams,
      nextLevel,
      processingMode,
    );

    setNoiseReduction(nextLevel);
    smootherRef.current.setParams(nextParams);
    setReading((current) => ({
      ...current,
      filter: buildNoiseReductionSettings(filterParams, nextLevel),
      timestamp: new Date().toISOString(),
    }));
  }

  function updateDisplayFps(fps) {
    const nextFps = Math.max(1, Number(fps));
    setDisplayFps(nextFps);
    displayRef.current.updateMs = Math.round(1000 / nextFps);
  }

  function updateDisplayDigits(digits) {
    setDisplayDigits(Math.max(1, Math.min(4, Number(digits))));
  }

  function updateProcessingMode(mode) {
    setProcessingMode(mode);
    const nextParams = buildFilterParamsForNoiseReduction(
      filterParams,
      noiseReduction,
      mode,
    );
    smootherRef.current.setParams(nextParams);
    setReading((current) => ({
      ...current,
      filter: buildNoiseReductionSettings(filterParams, noiseReduction),
      performance: {
        processingMode: mode,
        minSampleIntervalMs: getProcessingIntervalMs(mode),
      },
      timestamp: new Date().toISOString(),
    }));
  }

  function updateWakeLockReading(nextWakeLock) {
    setReading((current) => ({
      ...current,
      wakeLock: {
        supported: nextWakeLock.supported,
        active: nextWakeLock.active,
        desired: nextWakeLock.desired,
        status: nextWakeLock.status,
        error: nextWakeLock.error,
      },
      timestamp: new Date().toISOString(),
    }));
  }

  function setWakeLockState(patch) {
    setWakeLock((current) => {
      const next = { ...current, ...patch };
      wakeLockDesiredRef.current = next.desired;
      updateWakeLockReading(next);
      return next;
    });
  }

  async function requestWakeLock() {
    if (!("wakeLock" in navigator)) {
      setWakeLockState({
        supported: false,
        active: false,
        desired: false,
        status: "unsupported",
        error: "Screen Wake Lock API is not available in this browser.",
      });
      return;
    }

    try {
      if (wakeLockRef.current) {
        setWakeLockState({
          supported: true,
          active: true,
          desired: true,
          status: "active",
          error: null,
        });
        return;
      }

      const lock = await navigator.wakeLock.request("screen");
      wakeLockRef.current = lock;
      lock.addEventListener("release", () => {
        wakeLockRef.current = null;
        setWakeLockState({ active: false, status: "inactive" });
      });
      setWakeLockState({
        supported: true,
        active: true,
        desired: true,
        status: "active",
        error: null,
      });
    } catch (error) {
      wakeLockRef.current = null;
      setWakeLockState({
        supported: true,
        active: false,
        desired: false,
        status: "error",
        error: error.message,
      });
      addError(`Wake Lock: ${error.message}`);
    }
  }

  async function releaseWakeLock() {
    wakeLockDesiredRef.current = false;
    const lock = wakeLockRef.current;
    wakeLockRef.current = null;
    if (lock) {
      try {
        await lock.release();
      } catch (error) {
        addError(`Wake Lock release: ${error.message}`);
      }
    }
    setWakeLockState({
      active: false,
      desired: false,
      status: "inactive",
      error: null,
    });
  }

  async function startMotion() {
    if (!("DeviceMotionEvent" in window)) {
      setPermission("motion", "unsupported");
      return;
    }

    const permission = await requestDevicePermission(window.DeviceMotionEvent);
    setPermission("motion", permission);
    if (permission !== "granted" && permission !== "not-required") return;
    if (motionListeningRef.current) return;

    listen("motion", "devicemotion", (event) => {
      displayRef.current.eventCounts.motion += 1;
      const now = performance.now();
      const raw = motionRawFromEvent(event);
      const smoothed =
        smootherRef.current.updateMotion(raw, now) ??
        smootherRef.current.getLastSmoothedMotion();
      if (!shouldUpdateDisplay("motion", now)) return;

      updateReading((current) => ({
        ...current,
        motion: {
          eventCount: displayRef.current.eventCounts.motion,
          lastEventAt: new Date().toISOString(),
          raw,
          smoothed: formatSmoothedMotion(smoothed) ?? current.motion.smoothed,
          availability: {
            acceleration: getFieldState(raw.acceleration),
            accelerationIncludingGravity: getFieldState(
              raw.accelerationIncludingGravity,
            ),
            rotationRate: getFieldState(raw.rotationRate),
          },
        },
      }));
    });
    motionListeningRef.current = true;
  }

  async function startOrientation() {
    if (!("DeviceOrientationEvent" in window)) {
      setPermission("orientation", "unsupported");
      return;
    }

    const permission = await requestDevicePermission(
      window.DeviceOrientationEvent,
      true,
    );
    setPermission("orientation", permission);
    if (permission !== "granted" && permission !== "not-required") return;
    if (orientationListeningRef.current) return;

    // Android fires both event types with different alpha references. Use the
    // north-based one once it delivers, so the two never mix in one filter.
    let hasAbsolute = false;
    const handleOrientation = (event) => {
      if (event.type === "deviceorientationabsolute") {
        if (event.alpha == null) return;
        hasAbsolute = true;
      } else if (hasAbsolute) {
        return;
      }

      displayRef.current.eventCounts.orientation += 1;
      const now = performance.now();
      const raw = orientationRawFromEvent(event);
      const smoothed =
        smootherRef.current.updateOrientation(raw, now) ??
        smootherRef.current.getLastSmoothedOrientation();
      const instrumentNeedsNativeOrientation =
        activeInstrumentRef.current === "compass" ||
        activeInstrumentRef.current === "level";
      if (
        !instrumentNeedsNativeOrientation &&
        !shouldUpdateDisplay("orientation", now)
      ) {
        return;
      }
      if (instrumentNeedsNativeOrientation) {
        displayRef.current.orientation = now;
      }

      updateReading((current) => ({
        ...current,
        orientation: {
          eventCount: displayRef.current.eventCounts.orientation,
          lastEventAt: new Date().toISOString(),
          raw,
          smoothed: formatSmoothedOrientation(smoothed) ?? current.orientation.smoothed,
          headingSource: getHeadingSource(raw),
          availability: {
            alpha: raw.alpha == null ? "reported-null" : "available",
            beta: raw.beta == null ? "reported-null" : "available",
            gamma: raw.gamma == null ? "reported-null" : "available",
            webkitCompassHeading:
              raw.webkitCompassHeading == null ? "missing" : "available",
          },
        },
      }));
    };

    listen("orientation", "deviceorientation", handleOrientation);
    listen("orientation", "deviceorientationabsolute", handleOrientation);
    orientationListeningRef.current = true;
  }

  function startLocation() {
    if (!("geolocation" in navigator)) {
      setPermission("geolocation", "unsupported");
      return;
    }

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    setPermission("geolocation", "prompt");
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        setPermission("geolocation", "granted");
        trackRef.current.add(position);
        updateReading((current) => ({
          ...current,
          location: {
            latitude: round(position.coords.latitude, 6),
            longitude: round(position.coords.longitude, 6),
            accuracy: round(position.coords.accuracy, 2),
            altitude: round(position.coords.altitude, 2),
            altitudeAccuracy: round(position.coords.altitudeAccuracy, 2),
            speed: round(position.coords.speed, 3),
            heading: round(position.coords.heading, 3),
            timestamp: new Date(position.timestamp).toISOString(),
          },
        }));
      },
      (error) => {
        setPermission("geolocation", "denied-or-unavailable");
        addError(`Geolocation: ${error.message}`);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
  }

  // Called for every analyzed frame; numbers refresh at the chosen display rate.
  function handleSoundChange(snapshot) {
    const statusChanged = displayRef.current.soundStatus !== snapshot.status;
    displayRef.current.soundStatus = snapshot.status;
    if (!statusChanged && !shouldUpdateDisplay("sound", performance.now())) return;
    setSound(snapshot);
  }

  /** Run an action that opens the microphone or camera, and report the outcome. */
  async function withDevice(key, label, isSupported, action) {
    clearErrorsFor(label);
    if (!isSupported()) {
      setPermission(key, "unsupported");
      addError(`${label}: not available in this browser.`);
      return;
    }
    try {
      await action();
      setPermission(key, "granted");
    } catch (error) {
      const denied = error.name === "NotAllowedError";
      setPermission(key, denied ? "denied" : "error");
      addError(
        denied
          ? `${label}: access was not allowed. On iPhone, check Settings > Apps > your browser > ${label}, then try again.`
          : `${label}: ${error.message}`,
      );
    }
  }

  function withMicrophone(action) {
    return withDevice("microphone", "Microphone", isMicrophoneSupported, action);
  }

  function withCamera(action) {
    return withDevice("camera", "Camera", isCameraSupported, action);
  }

  function startRecording() {
    const samples = [takeSample(reading)];
    recordingRef.current = { startedAt: samples[0].timestamp, stoppedAt: null, samples };
    setSampleCount(1);
    setIsRecording(true);
  }

  function stopRecording() {
    recordingRef.current.stoppedAt = new Date().toISOString();
    setIsRecording(false);
  }

  function startSound() {
    return withMicrophone(() => recorderRef.current.start(rawMicrophone));
  }

  function stopSound() {
    recorderRef.current.stop();
  }

  function enableMicrophoneOnly() {
    return withMicrophone(requestMicrophonePermission);
  }

  async function enableMotionOnly() {
    clearErrorsFor("Motion");
    setStatus("Requesting motion");
    try {
      await startMotion();
      setStatus("Listening");
    } catch (error) {
      setPermission("motion", "error");
      addError(`Motion: ${error.message}`);
      setStatus("Motion error");
    }
  }

  async function enableOrientationOnly() {
    clearErrorsFor("Orientation");
    setStatus("Requesting orientation");
    try {
      await startOrientation();
      setStatus("Listening");
    } catch (error) {
      setPermission("orientation", "error");
      addError(`Orientation: ${error.message}`);
      setStatus("Orientation error");
    }
  }

  function enableLocationOnly() {
    clearErrorsFor("Geolocation");
    setStatus("Requesting location");
    startLocation();
  }

  function stopMotion() {
    stopListening("motion");
    motionListeningRef.current = false;
  }

  function stopOrientation() {
    stopListening("orientation");
    orientationListeningRef.current = false;
  }

  function stopLocation() {
    if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
    watchIdRef.current = null;
  }

  // Microphone and camera are only released here: they run while recording or
  // measuring, and `enable` just asks for permission ahead of time.
  const sensors = {
    motion: { enable: enableMotionOnly, disable: stopMotion, reading: "motion" },
    orientation: {
      enable: enableOrientationOnly,
      disable: stopOrientation,
      reading: "orientation",
    },
    geolocation: { enable: enableLocationOnly, disable: stopLocation, reading: "location" },
    microphone: { enable: enableMicrophoneOnly, disable: stopSound },
    camera: {
      enable: () => withCamera(requestCameraPermission),
      // A new key remounts the color section, which closes the camera.
      disable: () => setCameraSession((session) => session + 1),
    },
    wakeLock: { enable: requestWakeLock, disable: releaseWakeLock },
  };
  const sensorStates = { ...reading.permissions, wakeLock: wakeLock.status };

  async function enableSensor(key) {
    setSelectedSensors((current) => [...current.filter((item) => item !== key), key]);
    setPendingSensor(key);
    await sensors[key].enable();
    setPendingSensor(null);
  }

  function disableSensor(key) {
    setSelectedSensors((current) => current.filter((item) => item !== key));
    sensors[key].disable();
    if (key !== "wakeLock") setPermission(key, "idle");
    const field = sensors[key].reading;
    if (field) {
      const empty = initialReadingFor(filterParams, noiseReduction)[field];
      setReading((current) => ({ ...current, [field]: empty }));
    }
  }

  /** On means allowed right now; anything else is turned on by a tap. */
  function toggleSensor(key) {
    if (getPermissionTone(sensorStates[key]) === "good") disableSensor(key);
    else enableSensor(key);
  }

  // Bring back last time's sensors where that needs no question. The rest stay
  // outlined: iOS forgets motion and orientation whenever the page is reloaded.
  useEffect(() => {
    const needsNoQuestion = (EventType) => typeof EventType?.requestPermission !== "function";
    const isGranted = async (name) => {
      try {
        return (await navigator.permissions.query({ name })).state === "granted";
      } catch {
        return false;
      }
    };
    const has = (key) => selectedSensors.includes(key);

    if (has("motion") && needsNoQuestion(window.DeviceMotionEvent)) enableMotionOnly();
    if (has("orientation") && needsNoQuestion(window.DeviceOrientationEvent)) {
      enableOrientationOnly();
    }
    if (has("geolocation")) {
      isGranted("geolocation").then((granted) => granted && enableLocationOnly());
    }
    ["microphone", "camera"].filter(has).forEach((key) => {
      isGranted(key).then((granted) => granted && setPermission(key, "granted"));
    });
  }, []);

  /**
   * Open the app. Sensors remembered from last time still have to be started,
   * and iOS only allows that from a tap. Microphone and camera ask when used.
   */
  async function openApp() {
    setIsStarting(true);
    const isWaiting = (key) =>
      selectedSensors.includes(key) && getPermissionTone(sensorStates[key]) !== "good";
    if (isWaiting("motion")) await enableMotionOnly();
    if (isWaiting("orientation")) await enableOrientationOnly();
    if (isWaiting("geolocation")) enableLocationOnly();
    if (isWaiting("wakeLock")) await requestWakeLock();
    setStatus(selectedSensors.length > 0 ? "Listening" : "No sensors enabled");
    setStarted(true);
    setIsStarting(false);
  }

  if (!started) {
    return (
      <StartScreen
        selected={selectedSensors}
        states={sensorStates}
        pending={pendingSensor}
        isStarting={isStarting}
        onToggle={toggleSensor}
        onOpen={openApp}
      />
    );
  }

  if (activeInstrument === "compass") {
    return (
      <CompassView
        orientation={reading.orientation}
        onClose={() => setActiveInstrument(null)}
      />
    );
  }

  if (activeInstrument === "level") {
    return (
      <LevelView
        orientation={reading.orientation}
        onClose={() => setActiveInstrument(null)}
      />
    );
  }

  if (activeInstrument === "sound") {
    return (
      <SoundView
        recorder={recorderRef.current}
        sound={sound}
        permission={reading.permissions.microphone}
        onStart={startSound}
        onStop={stopSound}
        onClose={() => setActiveInstrument(null)}
      />
    );
  }

  if (activeInstrument === "map") {
    return (
      <MapView
        location={reading.location}
        track={trackRef.current}
        onClose={() => setActiveInstrument(null)}
      />
    );
  }

  return (
    <main className="app">
      <header className="app-header">
        <h1 className="app-title">My Sensor Reader</h1>
        <button
          className="menu-button"
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="Open settings"
        >
          <MenuIcon />
        </button>
      </header>

      <SettingsModal
        open={settingsOpen}
        permissions={reading.permissions}
        wakeLock={wakeLock}
        noiseReduction={noiseReduction}
        noiseProfile={noiseProfile}
        displayFps={displayFps}
        displayDigits={displayDigits}
        processingMode={processingMode}
        rawMicrophone={rawMicrophone}
        status={status}
        onNoiseChange={updateNoiseReduction}
        onDisplayFpsChange={updateDisplayFps}
        onDisplayDigitsChange={updateDisplayDigits}
        onProcessingModeChange={updateProcessingMode}
        onEnableMotion={() => toggleSensor("motion")}
        onEnableOrientation={() => toggleSensor("orientation")}
        onEnableLocation={() => toggleSensor("geolocation")}
        onEnableMicrophone={() => toggleSensor("microphone")}
        onEnableCamera={() => toggleSensor("camera")}
        onRawMicrophoneChange={setRawMicrophone}
        onToggleWakeLock={() => toggleSensor("wakeLock")}
        onClose={() => setSettingsOpen(false)}
      />

      <section className="data-view">
        {errors.length > 0 && (
          <div className="error-list">
            {errors.map((error) => (
              <p className="error-message" key={error}>
                {error}
              </p>
            ))}
          </div>
        )}

        <div className="summary-grid">
          <div className="summary-item">
            <span>Motion</span>
            <strong>{reading.motion.eventCount}</strong>
          </div>
          <div className="summary-item">
            <span>Orientation</span>
            <strong>{reading.orientation.eventCount}</strong>
          </div>
          <div className="summary-item wide gps-summary">
            <div className="summary-header">
              <span>GPS</span>
              <button
                className="table-action-button summary-action-button"
                type="button"
                onClick={() => setActiveInstrument("map")}
                aria-label="Open map"
                title="Open map"
              >
                <MapActionIcon />
              </button>
            </div>
            <strong>
              {reading.location.latitude == null
                ? reading.permissions.geolocation
                : `Lat-Lon: ${reading.location.latitude}, ${reading.location.longitude} (±${reading.location.accuracy}m)`}
            </strong>
            <strong>
              {reading.location.altitude != null && `Altitude: ${reading.location.altitude}m (±${reading.location.altitudeAccuracy}m)`}
            </strong>
          </div>
        </div>

        <SensorTable
          title="Acceleration m/s²"
          rows={tables.acceleration}
          digits={displayDigits}
        />
        <SensorTable
          title="Acceleration + Gravity m/s²"
          rows={tables.gravity}
          digits={displayDigits}
        />
        <SensorTable
          title="Rotation Rate °/s"
          rows={tables.rotation}
          digits={displayDigits}
          actionLabel="Open level"
          actionIcon={<LevelActionIcon />}
          onAction={() => setActiveInstrument("level")}
        />
        <SensorTable
          title="Orientation °"
          rows={tables.orientation}
          digits={displayDigits}
          actionLabel="Open compass"
          actionIcon={<CompassActionIcon />}
          onAction={() => setActiveInstrument("compass")}
        />

        <SoundSection
          sound={sound}
          onStart={startSound}
          onStop={stopSound}
          onOpen={() => setActiveInstrument("sound")}
        />
        <ColorSection
          key={cameraSession}
          colors={colors}
          onColorsChange={setColors}
          withCamera={withCamera}
        />

        <DebugSection
          reading={reading}
          recording={recordingRef.current}
          isRecording={isRecording}
          rate={displayFps}
          colorCount={colors.length}
          soundSeconds={sound.seconds}
          onStart={startRecording}
          onStop={stopRecording}
          buildText={() =>
            buildExport({
              reading,
              recording: recordingRef.current,
              colors,
              recorder: recorderRef.current,
            })
          }
        />
      </section>
    </main>
  );
}
