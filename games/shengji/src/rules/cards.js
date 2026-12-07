// Shengji's cards: which are trumps, how they rank, what they're worth and how they're named. Pure: runs in Node, the robots' worker
// and the page.
//
// A hand is played with a level (the trump rank, 0-12 for 2…A) and a trump suit (0-3, or -1 for no trumps). Trumps are the four jokers,
// the eight cards of the level, and every card of the trump suit. Their order, high to low: red joker, black joker, the level card of the
// trump suit, the other level cards (equal to each other), then the trump suit from ace down. The level is taken out of every suit, so
// with 5 as the level, 4 and 6 are next to each other. With no trumps: the jokers, then the level cards (equal).
//
// Every card gets a suit class (0-3, or TRUMP) and a key (its height within the class); a pair is two identical cards (the same face,
// from the two packs) and a tractor is pairs with consecutive keys in one class.

import { rankOf, suitOf, faceOf, RANKS, SUITS, SUIT_NAMES, cardText } from '@card/shared/cards/ids.js';

export const TRUMP = 4;
export const NO_TRUMP = -1;
export const LEVEL_NAMES = RANKS;

/** ctx: { level, trump } */
export const isTrump = (c, ctx) => faceOf(c) >= 52 || rankOf(c) === ctx.level || suitOf(c) === ctx.trump;
export const classOf = (c, ctx) => (isTrump(c, ctx) ? TRUMP : suitOf(c));

/** A card's height within its class: plain cards 0-11 (the level taken out), level cards 12, the trump-suit level 13, then the jokers */
export function keyOf(c, ctx) {
  const f = faceOf(c);
  const nt = ctx.trump < 0;
  if (f === 53) return nt ? 14 : 15;
  if (f === 52) return nt ? 13 : 14;
  const r = f >> 2;
  if (r === ctx.level) return !nt && (f & 3) === ctx.trump ? 13 : 12;
  return r < ctx.level ? r : r - 1;
}

/** Points: 5s are 5, 10s and kings 10. Two packs hold 200. */
export function pointsOf(c) {
  const r = rankOf(c);
  return r === 3 ? 5 : r === 8 || r === 11 ? 10 : 0;
}
export const pointsIn = (cards) => cards.reduce((a, c) => a + pointsOf(c), 0);
export const isPoint = (c) => pointsOf(c) > 0;

/** 'hearts', 'trumps' */
export const className = (cls) => (cls === TRUMP ? 'trumps' : SUIT_NAMES[cls]);
export const classSymbol = (cls) => (cls === TRUMP ? 'trumps' : SUITS[cls]);
export const trumpText = (trump) => (trump < 0 ? 'no trumps' : `${SUITS[trump]} trumps`);
export const trumpName = (trump) => (trump < 0 ? 'no trumps' : `${SUIT_NAMES[trump]} are trumps`);
export const levelText = (level) => RANKS[level] ?? 'past A';

/** The order cards are shown in, within a class: low to high, ties by suit then id */
export const byKey = (ctx) => (a, b) => keyOf(a, ctx) - keyOf(b, ctx) || faceOf(a) - faceOf(b) || a - b;

/** Your hand sorted: plain suits (alternating colours: ♠ ♥ ♣ ♦, trumps' suit left out) then trumps, each low to high */
const SUIT_ORDER = [3, 2, 0, 1];
export function sortKey(c, ctx) {
  if (!ctx) return suitOrder(suitOf(c)) * 100 + (rankOf(c) < 0 ? 50 + faceOf(c) : rankOf(c));
  const cls = classOf(c, ctx);
  const block = cls === TRUMP ? 4 : SUIT_ORDER.indexOf(cls);
  // Within trumps, equal level cards sit together by suit
  return block * 1000 + keyOf(c, ctx) * 8 + (suitOf(c) < 0 ? 4 : SUIT_ORDER.indexOf(suitOf(c)));
}
function suitOrder(s) { return s < 0 ? 4 : SUIT_ORDER.indexOf(s); }

/** By suit: the four suits as printed (level cards among them), jokers last */
export function suitSortKey(c) {
  const s = suitOf(c);
  return (s < 0 ? 4 : SUIT_ORDER.indexOf(s)) * 100 + (s < 0 ? 50 + faceOf(c) : rankOf(c));
}

/**
 * Cards as text for one class: '♠ 7-7-8-8' for a plain suit (ranks only), 'trumps 2♣-2♣ BJ' for trumps (each card in full). Pairs are
 * joined with '-'; groups with a space.
 */
export function cardsText(cards, ctx) {
  if (!cards.length) return '';
  const sorted = cards.slice().sort(byKey(ctx));
  const cls = classOf(sorted[0], ctx);
  const mixed = sorted.some((c) => classOf(c, ctx) !== cls);
  if (mixed || cls === TRUMP) return sorted.map((c) => cardText(c)).join(' ');
  return `${SUITS[cls]} ${sorted.map((c) => RANKS[rankOf(c)]).join('-')}`;
}
