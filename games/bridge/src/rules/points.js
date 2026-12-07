// Counting a hand: high-card points (ace 4, king 3, queen 2, jack 1), suit lengths and shape. Pure: shared by the rules (MiniBridge's
// announcements), the robots, the hints and the lessons.

import { rankOf, suitOf } from '@card/shared/cards/ids.js';

export const ACE = 12, KING = 11, QUEEN = 10, JACK = 9, TEN = 8;
export const cardHcp = (c) => Math.max(0, rankOf(c) - 8);
export const hcp = (cards) => cards.reduce((a, c) => a + cardHcp(c), 0);

/** [clubs, diamonds, hearts, spades] */
export function lengths(cards) {
  const len = [0, 0, 0, 0];
  for (const c of cards) len[suitOf(c)]++;
  return len;
}

/** 4-3-3-3, 4-4-3-2 or 5-3-3-2 */
export function isBalanced(len) {
  const s = len.slice().sort((a, b) => b - a).join('');
  return s === '4333' || s === '4432' || s === '5332';
}

/** '5-3-3-2' style, longest first */
export const shapeText = (len) => len.slice().sort((a, b) => b - a).join('-');

/** The cards of one suit, highest first */
export const suitCards = (cards, s) => cards.filter((c) => suitOf(c) === s).sort((a, b) => rankOf(b) - rankOf(a));

/** A hand's points by suit, e.g. for "your 12 points: ♠A K, ♥Q J" */
export function hcpBySuit(cards) {
  const out = [0, 0, 0, 0];
  for (const c of cards) out[suitOf(c)] += cardHcp(c);
  return out;
}
