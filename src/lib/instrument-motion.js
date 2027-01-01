/**
 * Motion helpers for the instrument widgets (compass dial, level bubble).
 *
 * The widgets are animated from requestAnimationFrame, not CSS transitions:
 * a transition that gets a new target on every sensor event is restarted
 * before it can progress, so the element stalls and then jumps.
 */

const RAD = Math.PI / 180;

const isNumber = (value) => typeof value === "number" && !Number.isNaN(value);

/** Bubble size, and the farthest its center travels, in px. */
export const BUBBLE_RADIUS_PX = 20;
const BUBBLE_RANGE_PX = 102;
const BUBBLE_SCALE_DEG = 10;

/** Within this tilt the phone counts as level. */
export const LEVEL_THRESHOLD_DEG = 0.5;

/**
 * Distance from the center for a tilt. Deliberately nonlinear: about 10 px per
 * degree near level, where precision matters, flattening out at steep angles.
 */
export function tiltToPx(tiltDeg) {
  return BUBBLE_RANGE_PX * (1 - Math.exp(-tiltDeg / BUBBLE_SCALE_DEG));
}

/** Bubble feel: higher stiffness = quicker, lower damping = more slosh. */
const BUBBLE_STIFFNESS = 90; // 1/s²
const BUBBLE_DAMPING = 11; // 1/s (critical damping would be ~19)
const SPRING_STEP_S = 1 / 240;

/** How quickly the dial catches up with the heading, in ms. */
const DIAL_TAU_MS = 70;

/** Signed shortest rotation from one angle to another, in (-180, 180]. */
export function shortestDegreeDelta(from, to) {
  const delta = (((to - from) % 360) + 360) % 360;
  return delta > 180 ? delta - 360 : delta;
}

/** "Up" in device axes: x right, y towards the top edge, z out of the screen. */
function upDirection(beta, gamma) {
  const b = beta * RAD;
  const g = gamma * RAD;
  return {
    x: -Math.cos(b) * Math.sin(g),
    y: Math.sin(b),
    z: Math.cos(b) * Math.cos(g),
  };
}

/** True angle between the phone and flat, 0-180 degrees; null without a reading. */
export function tiltDegrees(beta, gamma) {
  if (!isNumber(beta) || !isNumber(gamma)) return null;
  const up = upDirection(beta, gamma);
  return Math.atan2(Math.hypot(up.x, up.y), up.z) / RAD;
}

/**
 * Where the bubble should rest, in px from the center (screen axes, y down).
 *
 * Works from the "up" direction in device axes instead of from beta/gamma
 * directly: gamma flips sign as the phone passes upright (beta = 90°), but the
 * up direction stays continuous. Like a real bubble, it goes to the high side.
 *
 * @returns {{x:number,y:number}|null} null when there is no reading yet.
 */
export function bubbleTarget(beta, gamma) {
  const tilt = tiltDegrees(beta, gamma);
  if (tilt == null) return null;
  const up = upDirection(beta, gamma);
  const flat = Math.hypot(up.x, up.y);
  if (flat < 1e-9) return { x: 0, y: 0 };
  const radius = tiltToPx(tilt);
  return { x: (up.x / flat) * radius, y: (-up.y / flat) * radius };
}

/** Advance the bubble (a lightly damped spring) by dtMs. Mutates `state`. */
export function stepBubble(state, target, dtMs) {
  let remaining = dtMs / 1000;
  while (remaining > 0) {
    const dt = Math.min(SPRING_STEP_S, remaining);
    state.vx += (BUBBLE_STIFFNESS * (target.x - state.x) - BUBBLE_DAMPING * state.vx) * dt;
    state.vy += (BUBBLE_STIFFNESS * (target.y - state.y) - BUBBLE_DAMPING * state.vy) * dt;
    state.x += state.vx * dt;
    state.y += state.vy * dt;
    remaining -= dt;
  }
  return state;
}

/** Ease an unwrapped dial angle towards a 0-360 heading, the short way round. */
export function stepDial(angle, heading, dtMs) {
  return angle + shortestDegreeDelta(angle, heading) * (1 - Math.exp(-dtMs / DIAL_TAU_MS));
}
