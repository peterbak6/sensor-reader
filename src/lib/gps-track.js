/** Positions less certain than this (often indoors) would only draw noise. */
export const MAX_ACCURACY_M = 50;
const MIN_INTERVAL_MS = 900;
/** No position for this long: the page was in the background. Don't invent a path. */
const GAP_MS = 60000;
const MIN_STEP_M = 5;
const MAX_SAMPLES = 20000; // over 5 hours at one per second
const EARTH_RADIUS_M = 6371008.8;
const RAD = Math.PI / 180;

/** Distance over ground in meters. */
export function distanceMeters(a, b) {
  const sinLat = Math.sin(((b.lat - a.lat) * RAD) / 2);
  const sinLng = Math.sin(((b.lng - a.lng) * RAD) / 2);
  const h = sinLat ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * sinLng ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Ring of [lng, lat] around a point, for the accuracy circle. */
export function circleRing(lng, lat, radiusM, steps = 64) {
  const dLat = radiusM / EARTH_RADIUS_M / RAD;
  const dLng = dLat / Math.cos(lat * RAD);
  return Array.from({ length: steps + 1 }, (_, index) => {
    const angle = ((index % steps) / steps) * 2 * Math.PI;
    return [lng + dLng * Math.cos(angle), lat + dLat * Math.sin(angle)];
  });
}

/**
 * The route since location was turned on. Memory only.
 * `samples` feed the charts (every good position); `segments` are the drawn
 * path, which only grows after real movement so standing still adds no distance.
 */
export class GpsTrack {
  constructor() {
    this.version = 0;
    this.clear();
  }

  clear() {
    this.samples = [];
    this.segments = [];
    this.distance = 0;
    this.version += 1;
  }

  /** @param {GeolocationPosition} position */
  add({ coords, timestamp }) {
    if (!(coords.accuracy <= MAX_ACCURACY_M)) return;
    const last = this.samples.at(-1);
    if (last && timestamp - last.time < MIN_INTERVAL_MS) return;

    const sample = {
      time: timestamp,
      lng: coords.longitude,
      lat: coords.latitude,
      accuracy: coords.accuracy,
      altitude: coords.altitude ?? null,
      altitudeAccuracy: coords.altitudeAccuracy ?? null,
      speed: coords.speed >= 0 ? (coords.speed ?? null) : null,
      afterGap: Boolean(last) && timestamp - last.time > GAP_MS,
    };
    this.samples.push(sample);
    if (this.samples.length > MAX_SAMPLES) this.samples.splice(0, 1000);

    const segment = this.segments.at(-1);
    if (!segment || sample.afterGap) {
      this.segments.push([sample]);
    } else {
      const step = distanceMeters(segment.at(-1), sample);
      if (step >= Math.max(MIN_STEP_M, sample.accuracy / 2)) {
        segment.push(sample);
        this.distance += step;
      }
    }
    this.version += 1;
  }

  /** Seconds between the first and the last position. */
  get seconds() {
    if (this.samples.length < 2) return 0;
    return (this.samples.at(-1).time - this.samples[0].time) / 1000;
  }

  /** The sample closest to a moment, in seconds from the start. */
  sampleAt(seconds) {
    if (this.samples.length === 0) return null;
    const time = this.samples[0].time + seconds * 1000;
    return this.samples.reduce((best, sample) =>
      Math.abs(sample.time - time) < Math.abs(best.time - time) ? sample : best,
    );
  }
}
