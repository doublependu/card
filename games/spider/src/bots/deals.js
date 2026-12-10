// Picking a deal: from the baked list of winnable deals (seeds.js, checked by the solver) for one suit or two, never one of the last few
// played; or a random deal number, which may not be winnable (four suits always: it has no list). Loaded lazily, with the list.
import { BAKED } from './seeds.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const cache = new Map();

/** Each baked deal's bit for a suit mode (1 = won by the solver); none for four suits */
export function bits(suits) {
  const key = Number(suits);
  if (cache.has(key)) return cache.get(key);
  const text = key === 1 ? BAKED.suits1 : key === 2 ? BAKED.suits2 : '';
  const out = new Uint8Array(text ? BAKED.count : 0);
  for (let i = 0; i < text.length; i++) {
    const v = ALPHABET.indexOf(text[i]);
    for (let k = 0; k < 6 && i * 6 + k < out.length; k++) out[i * 6 + k] = (v >> k) & 1;
  }
  cache.set(key, out);
  return out;
}

/** The deal numbers winnable in a suit mode */
export function winnable(suits) {
  const b = bits(suits);
  const out = [];
  for (let i = 0; i < b.length; i++) if (b[i]) out.push(i + 1);
  return out;
}

/** Was this deal checked winnable in this suit mode? */
export function isWinnable(seed, suits) {
  const b = bits(suits);
  return seed >= 1 && seed <= b.length && b[seed - 1] === 1;
}

/** Deal numbers past this weren't checked: a random deal is drawn from above it */
export const BAKED_COUNT = BAKED.count;

/** A deal number. rng() gives uint32s. Winnable deals avoid the `recent` ones while there are others. */
export function pickDeal({ suits = 1, random = false, recent = [], rng }) {
  const list = random ? [] : winnable(suits);
  if (!list.length) return { seed: BAKED_COUNT + 1 + (rng() % 2000000000), winnable: false };
  const fresh = list.filter((s) => !recent.includes(s));
  const from = fresh.length ? fresh : list;
  return { seed: from[rng() % from.length], winnable: true };
}
