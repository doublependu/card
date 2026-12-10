// Tweens on one clock. Rendering is on demand: while any tween runs, the stage draws every frame; when none does, it stops.
// Durations are in seconds at normal speed and scaled by the animation-speed setting. A group can be finished at once (a tap skips the
// shuffle).

import { speedScale } from '../save.js';

const active = new Set();
// Groups being skipped: their tweens, running or new, end at once until resume(group)
const skipping = new Set();
let now = performance.now() / 1000;
let wake = () => {};

export const ease = {
  linear: (t) => t,
  inOut: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  out: (t) => 1 - (1 - t) ** 3,
  in: (t) => t * t * t,
  outBack: (t) => { const c1 = 1.4, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; },
  sine: (t) => 0.5 - Math.cos(Math.PI * t) / 2
};

/** The stage calls this so a new tween starts the render loop */
export function onWake(fn) {
  wake = fn;
}

/**
 * Runs update(eased t, raw t) from 0 to 1 over `duration` seconds, after `delay`. Resolves when done (or finished early).
 * `scaled: false` ignores the speed setting (the camera, UI feedback).
 */
export function tween(duration, update, { easing = ease.inOut, delay = 0, group = null, scaled = true } = {}) {
  const k = group && skipping.has(group) ? 0 : scaled ? speedScale() : 1;
  return new Promise((resolve) => {
    const item = { start: performance.now() / 1000 + delay * k, duration: Math.max(1e-3, duration * k), update, easing, group, resolve, begun: false };
    active.add(item);
    wake();
  });
}

/** A pause that the render loop knows about (and that a skip can cut short) */
export const wait = (seconds, options) => tween(seconds, () => {}, options);

/** Jumps every tween in a group to its end, and keeps ending new ones at once until resume(group) */
export function finish(group) {
  skipping.add(group);
  for (const item of active) if (item.group === group) item.start = -Infinity;
  wake();
}

export function resume(group) {
  skipping.delete(group);
}

export const isSkipping = (group) => skipping.has(group);
/** Whether a group is being skipped (a show can then go straight to its end) */
export const skipped = isSkipping;

export const running = () => active.size > 0;

/** Called by the stage once per frame. True while anything is still moving. */
export function tick(seconds) {
  now = seconds;
  for (const item of [...active]) {
    if (now < item.start) continue;
    const t = Math.min(1, (now - item.start) / item.duration);
    item.update(item.easing(t), t);
    if (t >= 1) { active.delete(item); item.resolve(); }
  }
  return active.size > 0;
}

export const clock = () => now;
