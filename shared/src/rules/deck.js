// Shuffling and dealing, for any number of packs. Fisher-Yates with each index drawn by rejection sampling so no card is more likely than
// another (a plain `% n` favours small numbers). Random numbers come from crypto.getRandomValues, or from a seeded generator for tests,
// sims and recordings (?seed=). Pure: runs in Node.

import { packs } from '../cards/ids.js';

/** A source of 32-bit unsigned integers from the platform's cryptographic generator, read 256 at a time */
export function cryptoRng() {
  const buffer = new Uint32Array(256);
  let i = buffer.length;
  return () => {
    if (i === buffer.length) { globalThis.crypto.getRandomValues(buffer); i = 0; }
    return buffer[i++];
  };
}

/** sfc32 from a string or number seed: deterministic, fast, and good enough for games (not for secrets) */
export function seededRng(seed) {
  let h = 1779033703 ^ String(seed).length;
  const text = String(seed);
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  const next = () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
  let a = next(), b = next(), c = next(), d = next();
  return () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    const t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    const out = (t + d) | 0;
    c = (c + out) | 0;
    return out >>> 0;
  };
}

/** A uniform integer in [0, n), n ≤ 2^32 */
export function randomInt(rng, n) {
  const limit = 4294967296 - (4294967296 % n);
  for (;;) {
    const x = rng();
    if (x < limit) return x % n;
  }
}

/** A uniform float in [0, 1) */
export const randomFloat = (rng) => rng() / 4294967296;

/** Shuffles an array in place and returns it */
export function shuffle(array, rng) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = randomInt(rng, i + 1);
    const t = array[i]; array[i] = array[j]; array[j] = t;
  }
  return array;
}

/** A shuffled set of `decks` packs (card ids), with or without jokers */
export const shuffledPacks = (rng, decks = 1, { jokers = false } = {}) => shuffle(packs(decks, { jokers }), rng);

/**
 * A deck stacked for a lesson or a test: the given cards first, in dealing order, then the rest of `all` shuffled. `order` holds card
 * ids, or null for "any card" places.
 */
export function stackedDeck(order, all, rng) {
  const fixed = new Set(order.filter((c) => c !== null));
  const rest = shuffle(all.filter((c) => !fixed.has(c)), rng);
  return order.map((c) => (c === null ? rest.shift() : c)).concat(rest);
}

/**
 * Hands dealt from the top of `deck` one card at a time round the table, starting at seat `first`: deal(deck, 4, 13) gives four hands of
 * 13. Returns { hands, rest }.
 */
export function deal(deck, players, each, first = 0) {
  const hands = Array.from({ length: players }, () => []);
  let k = 0;
  for (let round = 0; round < each; round++) {
    for (let p = 0; p < players; p++) hands[(first + p) % players].push(deck[k++]);
  }
  return { hands, rest: deck.slice(k) };
}

/** A stacked deal: the hands you want (null fills with any card), as a deck that deal() would hand out the same way */
export function deckForHands(hands, all, rng, { first = 0, extra = [] } = {}) {
  const players = hands.length;
  const each = Math.max(...hands.map((h) => h.length));
  const order = [];
  for (let round = 0; round < each; round++) {
    for (let p = 0; p < players; p++) order.push(hands[(first + p) % players][round] ?? null);
  }
  return stackedDeck(order.concat(extra), all, rng);
}

/** A string seed into a fresh rng for one purpose: rngFor(seed, 'deal', 3) */
export const rngFor = (seed, ...parts) => seededRng([seed, ...parts].join(':'));
