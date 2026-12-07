// The lessons' deals, as plain data the tests can check: the hands (South, West, North, East, in spades.hearts.diamonds.clubs; a
// missing hand is dealt from the rest), the dealer, and either the auction the lesson walks through (your calls are the ones Pip asks
// for, the robots' are scripted) or the contract the play starts in.

import { packs, parseCard } from '@card/shared/cards/ids.js';
import { deckForHands, deal, seededRng } from '@card/shared/rules/deck.js';

const ALL = packs(1);
const SUIT_AT = [3, 2, 1, 0];
const RANKS = '23456789TJQKA';

/** 'AKQ2.K43.-.Q7' (spades.hearts.diamonds.clubs, - for a void, T or 10 for the ten) → card ids */
export function hand(pbn) {
  const parts = pbn.split('.');
  if (parts.length !== 4) throw new Error(`Not a hand: ${pbn}`);
  const out = [];
  parts.forEach((p, i) => {
    const t = p.replace(/10/g, 'T');
    if (t === '-' || t === '') return;
    for (const ch of t) {
      const r = RANKS.indexOf(ch.toUpperCase());
      if (r < 0) throw new Error(`Not a hand: ${pbn}`);
      out.push(r * 4 + SUIT_AT[i]);
    }
  });
  return out;
}

/** 'Kc 8s 10h' → card ids */
export const cards = (text) => text.trim().split(/\s+/).filter(Boolean).map(parseCard);

/** A lesson deal's deck (create() deals it from the dealer's left) and its four hands */
export function lessonDeck(id, d) {
  const given = d.hands.map((x) => (x ? hand(x) : []));
  const seen = new Set();
  for (const [i, x] of given.entries()) {
    if (x.length && x.length !== 13) throw new Error(`${id}: hand ${i} has ${x.length} cards`);
    for (const c of x) { if (seen.has(c)) throw new Error(`${id}: card ${c} twice`); seen.add(c); }
  }
  const first = (d.dealer + 1) % 4;
  const deck = deckForHands(given, ALL, seededRng(`lesson-${id}`), { first });
  return { deck, hands: deal(deck, 4, 13, first).hands };
}

const S = 0, W = 1, N = 2, E = 3;

export const DEALS = {
  // --- MiniBridge ---
  tricks: {
    dealer: E, contract: { level: 1, strain: 4, declarer: E, game: false },
    hands: ['AKQJ.8765.-.98765', '1098.432.10987.432', '765.J109.65432.JT', '432.AKQ.AKQJ.AKQ'],
    plays: { [E]: '8s 2s 9s 3s 2h Ah Ad 7d', [N]: '5s 6s 9h 2d' }
  },
  trumps: {
    dealer: E, contract: { level: 1, strain: 3, declarer: E, game: false },
    hands: ['54.AKQ3.-.KJ109876', '876.J1098.109876.5', '32.76542.5432.43', 'AKQJ109.-.AKQJ.AQ2'],
    plays: { [E]: '8h 9s Ad 6d', [N]: '2h 2d 3d' }
  },
  dummy: {
    dealer: W, contract: { level: 1, strain: 4, declarer: S, game: false },
    hands: ['AK4.543.AKQ2.765', 'J109.QJ109.J109.QJ10', 'Q32.AK2.543.A432', '8765.876.876.K98'],
    plays: { [W]: 'Qh Jd 10d 9d Jh 10h', [E]: '6h 6d 7d 8d 7h 8h' }
  },
  points: {
    dealer: W,
    hands: ['AQ4.K73.KJ82.Q65', null, 'K82.A954.73.J842', null]
  },
  choose: {
    dealer: N,
    hands: ['A4.KQ1065.KJ3.Q72', null, 'K832.AJ74.Q52.84', null]
  },
  declarer: {
    dealer: W, contract: { level: 4, strain: 3, declarer: S, game: true },
    hands: ['AKQJ5.432.AK4.74', '98.KJ109.QJ9.KQJ10', '763.AQ5.7653.A65', '1042.876.1082.9832'],
    plays: { [W]: 'Kc 8s 9s 10c 9h 10h Jh Qc Jc 9d Jd Qd Kh', [E]: '2c 2s 4s 10s 6h 7h 8h 3c 8c 9c 2d 8d 10d' }
  },
  lead: {
    dealer: E, contract: { level: 3, strain: 4, declarer: E, game: true },
    hands: ['KQJ104.732.85.964', null, null, 'A85.AKQ.AKJ3.K87']
  },
  // --- Bridge ---
  open: {
    dealer: S,
    hands: ['AQ1053.K4.Q83.K72', null, '864.Q752.A94.J65', null],
    auction: ['1S', 'P', '2S', 'P', 'P', 'P']
  },
  respond: {
    dealer: N,
    hands: ['KJ84.Q6.A752.943', null, 'Q1073.AK1085.K4.86', null],
    auction: ['1H', 'P', '1S', 'P', '2S', 'P', '3S', 'P', 'P', 'P']
  },
  fit: {
    dealer: S,
    hands: ['6.KJ84.AQ1063.K92', 'K843.92.752.A1043', 'AQ72.Q1063.K4.J85', 'J1095.A75.J98.Q76'],
    auction: ['1D', 'P', '1H', 'P', '2H', 'P', '4H', 'P', 'P', 'P']
  },
  game: {
    dealer: N,
    hands: ['KQ4.AJ3.KQ62.K85', null, 'A83.KQ5.A74.QJ43', null],
    auction: ['1N', 'P', '6N', 'P', 'P', 'P']
  },
  transfer: {
    dealer: N,
    hands: ['52.QJ1084.743.952', 'QJ63.A95.K106.K107', 'AK4.K73.AQ82.J64', '10987.62.J95.AQ83'],
    auction: ['1N', 'P', '2D', 'P', '2H', 'P', 'P', 'P']
  },
  stayman: {
    dealer: N,
    hands: ['KJ84.Q73.K52.J96', null, 'AQ62.K84.AJ3.Q85', null],
    auction: ['1N', 'P', '2C', 'P', '2S', 'P', '4S', 'P', 'P', 'P']
  },
  compete: {
    dealer: E,
    hands: ['AQJ95.K84.72.Q63', '10642.103.Q63.A1092', 'K73.Q952.854.J74', '8.AJ76.AKJ109.K85'],
    auction: ['1D', '1S', 'P', '2S', 'P', 'P', 'P']
  },
  scoring: {
    dealer: S, contract: { level: 4, strain: 3, declarer: S, game: true },
    hands: ['AKQJ10.AKQ.AKQ.AK', '54.J109.J1098.QJ109', '9876.5432.432.32', '32.876.765.87654']
  }
};

/** The calls of a lesson auction, seat by seat, in order: { [seat]: [call, …] } */
export function callsBySeat(d) {
  const out = { 0: [], 1: [], 2: [], 3: [] };
  d.auction.forEach((call, i) => out[(d.dealer + i) % 4].push(call));
  return out;
}
