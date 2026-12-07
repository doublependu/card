// Picking a deal: from the baked list of winnable deals (seeds.js, checked by the solver), to suit the Draw and Passes settings, never
// one of the last few played; or a random deal number, which may not be winnable. Loaded lazily, with the list.
import { BAKED } from './seeds.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const cache = new Map();

/** Every baked deal's code for a draw mode: 3 won within one pass, 2 within three, 1 unlimited, 0 no win found */
export function codes(draw) {
  const key = Number(draw) === 3 ? 3 : 1;
  if (cache.has(key)) return cache.get(key);
  const text = key === 3 ? BAKED.draw3 : BAKED.draw1;
  const count = key === 3 ? BAKED.count3 : BAKED.count1;
  const out = new Uint8Array(count);
  for (let i = 0; i < text.length; i++) {
    const v = ALPHABET.indexOf(text[i]);
    for (let k = 0; k < 3 && i * 3 + k < count; k++) out[i * 3 + k] = (v >> (2 * k)) & 3;
  }
  cache.set(key, out);
  return out;
}

/** The code a deal needs for these passes (0 = unlimited, 3, 1) */
export const needFor = (passes) => (Number(passes) === 1 ? 3 : Number(passes) === 3 ? 2 : 1);

/** The deal numbers winnable with these rules */
export function winnable(draw, passes) {
  const need = needFor(passes);
  const c = codes(draw);
  const out = [];
  for (let i = 0; i < c.length; i++) if (c[i] >= need) out.push(i + 1);
  return out;
}

/** Was this deal checked winnable with these rules? */
export function isWinnable(seed, draw, passes) {
  const c = codes(draw);
  return seed >= 1 && seed <= c.length && c[seed - 1] >= needFor(passes);
}

/**
 * A deal number. rng() gives uint32s. Winnable deals avoid the `recent` ones while there are others; a random deal is a number past the
 * checked range, so it reads as one.
 */
export function pickDeal({ draw = 1, passes = 0, random = false, recent = [], rng }) {
  if (random) return { seed: BAKED_COUNT + 1 + (rng() % 2000000000), winnable: false };
  const list = winnable(draw, passes);
  const fresh = list.filter((s) => !recent.includes(s));
  const from = fresh.length ? fresh : list;
  if (!from.length) return { seed: BAKED_COUNT + 1 + (rng() % 2000000000), winnable: false };
  return { seed: from[rng() % from.length], winnable: true };
}

/** Deal numbers past this weren't checked: a random deal is drawn from above it */
export const BAKED_COUNT = Math.max(BAKED.count1, BAKED.count3);
