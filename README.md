# Sensor Reader

Mobile-first React/Vite app for reading browser sensor APIs, smoothing noisy values, and displaying raw/smoothed data plus focused instrument widgets.

Live app: https://sensor-reader.pages.dev/

AI summary: https://sensor-reader.pages.dev/llms.txt

## 1. Install

```bash
npm install
npm run dev -- --port 5174
```

Production build:

```bash
npm run build
```

Sensor access requires a secure context. Use `localhost`, HTTPS, or a hosted URL such as Cloudflare Pages. On iPhone, Motion/Orientation permissions must be requested from a direct user tap; the start screen has one button per sensor around the center button that opens the app, and Settings can turn each sensor on and off later. The choice is remembered in the browser, but browsers may ask for permission again after a reload: a filled button is allowed now, an outlined one is the remembered choice; microphone and camera only run while recording or measuring.

## 2. Sensors

The app reads:

- `DeviceMotionEvent`: acceleration, acceleration including gravity, rotation rate.
- `DeviceOrientationEvent`: alpha, beta, gamma, absolute orientation.
- iOS compass fields when available: `webkitCompassHeading`, `webkitCompassAccuracy`.
- `navigator.geolocation.watchPosition`: latitude, longitude, accuracy, altitude, speed, heading.
- `getUserMedia` + Web Audio `AnalyserNode`: microphone loudness, peak, strongest tone, brightness, spectrum. Only band levels are kept in memory; no audio is stored or sent.
- `getUserMedia` camera: average color of an adjustable target. Pictures stay in memory; nothing is stored or sent.
- `navigator.wakeLock`: optional screen wake lock.

## 3. Data Processing Pipeline

Methods:

- Time-based EMA: smooths scalar and vector signals with `alpha = 1 - exp(-dt / tauMs)`. This reduces sensor noise while keeping behavior consistent across changing browser event rates. Used for acceleration, gravity, rotation rate, beta, and gamma.
- Circular EMA: smooths angles by converting degrees to a unit vector, filtering `x/y`, then converting back to degrees. This avoids false jumps near `0/360`. Used for compass heading and alpha/yaw-like orientation.
- Soft deadband: suppresses tiny values around zero but leaves larger values continuous. This removes idle jitter and gyro/acceleration noise without a visible snap at the threshold. Used for linear acceleration and rotation rate.
- Compass accuracy gate: ignores `webkitCompassHeading` samples when iOS reports poor or invalid (negative) accuracy. This prevents bad magnetometer samples from polluting the circular EMA. The current trust limit is `35°`.
- Sample throttling: optionally drops samples before filtering when they arrive faster than the selected processing mode. This reduces CPU/GC cost when battery saving matters.
- Display throttling: limits table redraw frequency independently from sensor processing. Tables stay readable and cheaper to render; compass and level widgets bypass this while open for native-speed feedback.

Base filter params:

| Signal | Method | `tauMs` | Deadband / extra |
| --- | --- | ---: | --- |
| Linear acceleration `x/y/z` | EMA vector | `50` | `0.04 m/s²` |
| Acceleration + gravity `x/y/z` | EMA vector | `300` | none |
| Rotation rate `alpha/beta/gamma` | EMA vector | `39` | `0.75 °/s` |
| Orientation `beta` | EMA scalar | `180` | none |
| Orientation `gamma` | EMA scalar | `180` | none |
| Orientation `alpha` | circular EMA | `150` | no deadband |
| `webkitCompassHeading` | circular EMA | `150` | ignore iOS samples with accuracy `>= 35°` |

Runtime tuning:

- Noise reduction slider scales `tauMs` and selected deadbands.
- Lower noise reduction = more responsive, noisier.
- Higher noise reduction = smoother, more lag.
- Processing modes: `native` processes every sample, `balanced` caps processing at about `30 Hz`, `saver` caps at about `10 Hz`.

Runtime controls:

- Noise reduction level.
- Display refresh rate.
- Decimal precision.
- Sensor processing mode: native, balanced, saver.

## 4. Widgets

Widgets open from small action buttons in the relevant sections:

- Compass: opens from `Orientation`; uses smoothed compass heading, falling back to alpha. The dial turns under a fixed red pointer, easing the short way round on every display frame.
- Level: opens from `Rotation Rate`; the bubble is a lightly damped spring that rises to the high side, driven by the up direction derived from raw beta/gamma; the numbers and color use smoothed beta/gamma. The scale is nonlinear (about 10 px per degree near level) with rings at 5, 10 and 20 degrees; the bubble sits inside the bold center ring when tilt is within 0.5 degrees. Bubble color: green when level, yellow when one axis is level, red otherwise. `Set as zero` averages one second and makes that position the new zero, for example to cancel the camera bump; it is remembered in the browser until `Reset`.
- Sound: opens from `Sound`; spectrogram (log frequency over time) and spectrum (current and max). Tap either chart to read values; tapping the spectrogram shows the spectrum of that moment. Recording stops after 85 s, on stop, or when the page is hidden. Levels are dBFS, not calibrated dB SPL.
- Color: camera color meter in the `Color` section. Averages the target in linear light and shows RGB, HEX, CIE LCh (D50, as CSS `lch()`) and the position on the hue/chroma wheel at that lightness. Shows the color as the camera renders it, not the true color in nature. Captured colors form a palette: tap one to see its values. The palette is remembered in the browser, its pictures only until a reload.
- Debug JSON: records `motion`, `orientation` and `location` of all sensors at the display rate into `recording.samples`, in the same structure as the live JSON. `Copy to clipboard` copies the live JSON plus `recording`, `colors` and `sound` (the last microphone recording as levels per frequency band, no audio).
- Map: opens from `GPS`; uses MapLibre loaded from CDN at runtime with the OpenFreeMap `positron` style (OpenStreetMap data, no API key), with the live position, its accuracy circle, the route so far, and speed and altitude over time. Tap a chart to see that moment on the map. The route is kept in memory from the moment location is turned on; positions less certain than 50 m are skipped, and it pauses while the page is in the background.
