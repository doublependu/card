// The win: the cards on the foundations rise and cascade, a nod to the classic. In the order the game gives (Klondike: the kings first,
// then the queens and down, round the four foundations), each card lifts off its pile and bounds away across the carpet, falling towards
// the bottom of the screen and bouncing off it (and off the sides), with gold trails where the level has them and sparks on High. A tap
// skips it.

import { Vector3 } from 'three';
import { tween, finish, resume } from '../render/anim.js';
import { FELT_Y, CARD_W, CARD_H, CARD_T } from '../table/layout.js';
import { faceUp } from '../cards/deck-view.js';

export const FLOURISH = 'flourish';

/** Simulates one card's flight: positions (x, z) every step of `dt` for `seconds` */
function flight({ x, z }, { vx, vz }, box, seconds, dt = 1 / 90) {
  const out = [];
  const g = 1.4;
  let px = x, pz = z, ux = vx, uz = vz;
  const floor = box.z1 - CARD_H / 2, left = box.x0 + CARD_W / 2, right = box.x1 - CARD_W / 2;
  for (let t = 0; t <= seconds + 1e-9; t += dt) {
    out.push(px, pz);
    uz += g * dt;
    px += ux * dt;
    pz += uz * dt;
    if (pz > floor) { pz = floor - (pz - floor) * 0.6; uz = -Math.abs(uz) * 0.62; ux *= 0.92; }
    if (px < left) { px = left + (left - px); ux = Math.abs(ux) * 0.8; }
    if (px > right) { px = right - (px - right); ux = -Math.abs(ux) * 0.8; }
  }
  return out;
}

/**
 * Runs the cascade over `order` (cards, first to leave first), inside `box` (the table's region: x0, x1, z0, z1). Resolves when the last
 * card comes to rest, or at once after skipCascade().
 */
export async function cascade(table, order, box, { seconds = 2.4, gap = 0.07 } = {}) {
  const deck = table.deck;
  const dt = 1 / 90;
  // Two packs' worth go twice as fast, so the whole lasts about as long
  const step = order.length > 60 ? gap * 52 / order.length : gap;
  table.trails?.set(true, { width: 0.004 });
  const quat = faceUp(0);
  const pos = new Vector3();
  let bounced = 0;
  const flights = order.map((c, i) => {
    const start = deck.pose(c).pos.clone();
    const side = (Math.sin(c * 7.31 + i) > 0 ? 1 : -1);
    const speed = 0.12 + ((Math.sin(c * 3.7) + 1) / 2) * 0.22;
    const path = flight({ x: start.x, z: start.z }, { vx: side * speed, vz: -0.12 - ((Math.cos(c * 1.9) + 1) / 2) * 0.18 }, box, seconds, dt);
    const steps = path.length / 2 - 1;
    const restY = FELT_Y + CARD_T * (i + 1) * 1.2 + 0.0004;
    let lastZ = start.z;
    return tween(seconds, (k, t) => {
      const f = Math.min(steps, t * steps);
      const a = Math.floor(f), b = Math.min(steps, a + 1), u = f - a;
      const x = path[a * 2] + (path[b * 2] - path[a * 2]) * u;
      const z = path[a * 2 + 1] + (path[b * 2 + 1] - path[a * 2 + 1]) * u;
      // It rises off the foundation first, then settles to its own height above the cards before it
      const rise = Math.sin(Math.min(1, t * 6) * Math.PI * 0.5) * 0.03 * (1 - t);
      pos.set(x, restY + rise + (1 - Math.min(1, t * 4)) * (start.y - FELT_Y), z);
      deck.set(c, { pos, quat });
      if (table.sparks && z < lastZ - 0.002 && lastZ > box.z1 - CARD_H * 0.7 && bounced < 40) { bounced++; table.sparks.burst(pos.clone(), 6); }
      lastZ = z;
    }, { delay: i * step, easing: (x) => x, group: FLOURISH });
  });
  try {
    await Promise.all(flights);
  } finally {
    table.trails?.set(false);
    resume(FLOURISH);
  }
}

/** Ends the cascade at once (a tap) */
export const skipCascade = () => finish(FLOURISH);
