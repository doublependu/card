// Guandan (掼蛋, "Throwing Eggs"), Pagat's main rules (pagat.com/climbing/guan_dan.html), with the common variants as options. Pure:
// runs in Node, in the robots' worker and in the page. The round of leading and following is the shared climbing engine; this file says
// what a set of cards is (with the wild hearts), what beats what, the tribute before a hand, and how a hand ends.
//
//   Two packs with four jokers (108 cards), 27 each, partners opposite: seats 0 and 2 against 1 and 3. Play goes anticlockwise.
//   Each team has a level, 2 to A. A hand is played at the level of the team that won the last one (2 in the first hand). The level's
//   rank ranks above the aces and below the jokers; its two hearts are wild and stand for any card but a joker.
//   Ordinary plays: single, pair (two jokers of one colour are a pair), triple, full house (a triple and any pair, by the triple),
//   straight (exactly five in a row, A low or high, not all one suit), tube (three pairs in a row), plate (two triples in a row).
//   Bombs, low to high: four of a kind, five of a kind, straight flush, six, seven, eight, nine and ten of a kind, four jokers. A bomb
//   beats any ordinary play, a bigger bomb beats a smaller one, and bombs of a size go by rank (straight flushes by their top card).
//   An ordinary play is beaten only by a higher play of the same kind.
//   When a player goes out and everyone passes, the lead goes to that player's partner. The hand ends when both players of a team are out.
//   Tribute (from the second hand): after a 1-2 finish both losers give their highest card (not a wild) to the winners, the higher to the
//   first; otherwise the last player gives theirs to the first. Each receiver gives back a card (any card but the one received; a
//   variant: 10 or lower). Holding both red jokers (together, after a 1-2) cancels it. The payer (the higher payer) leads; with no
//   tribute, the previous hand's winner leads. In the first hand a card turned up in the deal says who leads.
//
// Moves: { type: 'play', seat, cards, as? } (as: the combo's id when the wilds could make more than one play) | { type: 'pass', seat }
//        | { type: 'tribute', seat, card } | { type: 'return', seat, card }

import { rankOf, suitOf, faceOf, isJoker, packs, cardText, RANKS, SUITS, HEARTS } from '@card/shared/cards/ids.js';
import { shuffle, deal as dealCards, randomInt } from '@card/shared/rules/deck.js';
import { climbing } from '@card/shared/rules/climbing.js';
import { without, holds } from '@card/shared/rules/combos.js';

export const ALL = packs(2, { jokers: true });
export const ACE = 12;
export const BJ = 52, RJ = 53;
export const DEFAULT_OPTIONS = { jump: 3, simpleA: false, short: false, returnRule: 'any' };
export const partnerOf = (seat) => (seat + 2) % 4;
export const teamOf = (seat) => seat % 2;

// --- the order of the cards ---

/** Is card c one of this level's wild hearts? */
export const isWild = (c, level) => faceOf(c) === level * 4 + HEARTS;
/** A rank's place in level order: 2 … A as 0 … 12, the level's rank 13 */
export const rankKey = (r, level) => (r === level ? 13 : r);
/** A card's place for singles, pairs and sets: 2 … A as 0 … 12, the level's rank 13 (the wilds too), black joker 14, red joker 15 */
export function levelKey(c, level) {
  const f = faceOf(c);
  if (f === BJ) return 14;
  if (f === RJ) return 15;
  return rankKey(f >> 2, level);
}
/** Sorting a hand in level order: by levelKey, the wilds after the other level cards, then suit */
export const sortKey = (c, level) => levelKey(c, level) * 8 + (isWild(c, level) ? 5 : Math.max(0, suitOf(c)));
export const sortCards = (cards, level) => cards.slice().sort((a, b) => sortKey(a, level) - sortKey(b, level) || a - b);

/** Runs follow the natural order with A at either end: places 0 (A low), 1 (2) … 13 (A high) */
const placesOf = (r) => (r === ACE ? [0, 13] : [r + 1]);
const inWindow = (r, p, len) => placesOf(r).some((x) => x >= p && x < p + len);
/** The rank at a run place */
export const placeRank = (p) => (p === 0 ? ACE : p - 1);

// --- what a set of cards is ---

/** Bomb classes, low to high: 4, 5 of a kind, straight flush, 6 … 10 of a kind, four jokers */
const bombClass = (type, n) => (type === 'sflush' ? 2 : type === 'jokers' ? 8 : n === 4 ? 0 : n === 5 ? 1 : n - 3);
export const TYPES = ['single', 'pair', 'triple', 'fullhouse', 'straight', 'tube', 'plate', 'bomb', 'sflush', 'jokers'];
export const BOMBS = new Set(['bomb', 'sflush', 'jokers']);

function makeCombo(type, size, rank, wilds, extra = {}) {
  const bomb = BOMBS.has(type);
  const power = bomb ? bombClass(type, size) * 20 + rank : rank;
  return { type, size, rank, bomb, power, wilds: wilds.slice(), id: `${type}${type === 'bomb' ? size : ''}:${rank}`, ...extra };
}

const strongestFirst = (a, b) => (b.bomb - a.bomb) || b.power - a.power || TYPES.indexOf(b.type) - TYPES.indexOf(a.type);

/**
 * Every play a set of cards can be, at this level (the wilds may make several): combos { type, size, rank, bomb, power, wilds, id },
 * strongest first. `rank` is the level-order key for singles, pairs, sets and bombs of a kind, the run's first place for straights,
 * tubes, plates and straight flushes. An empty list: not a play.
 */
export function interpret(cards, level) {
  const n = cards.length;
  if (!n || n > 10) return [];
  const wilds = [], nat = [], jok = [];
  for (const c of cards) {
    if (isWild(c, level)) wilds.push(c);
    else if (isJoker(c)) jok.push(c);
    else nat.push(c);
  }
  const w = wilds.length;
  const out = [];
  const add = (type, rank, extra) => out.push(makeCombo(type, n, rank, wilds, extra));
  if (n === 1) {
    add('single', levelKey(cards[0], level));
    return out;
  }
  const cnt = new Array(13).fill(0);
  for (const c of nat) cnt[rankOf(c)]++;
  const present = [];
  for (let r = 0; r < 13; r++) if (cnt[r]) present.push(r);
  if (jok.length) {
    const bj = jok.filter((c) => faceOf(c) === BJ).length, rj = jok.length - bj;
    if (n === 4 && bj === 2 && rj === 2) add('jokers', 0);
    else if (n === 2 && (bj === 2 || rj === 2)) add('pair', bj === 2 ? 14 : 15);
    // A full house whose pair is two jokers of one colour: the other three a triple (a wild can't stand for a joker)
    else if (n === 5 && (bj === 2 || rj === 2) && jok.length === 2 && present.length === 1 && cnt[present[0]] <= 3) add('fullhouse', rankKey(present[0], level));
    return out;
  }
  // All one rank (the wilds filling in): a pair, a triple, or a bomb
  if (present.length <= 1) {
    const r = present.length ? present[0] : level;
    const k = rankKey(r, level);
    if (n === 2) add('pair', k);
    else if (n === 3) add('triple', k);
    else if (n >= 4) add('bomb', k);
  }
  if (n === 5) {
    // Full houses: a triple of one rank and a pair of another, by the triple
    for (const t of present) {
      if (cnt[t] > 3) continue;
      const others = present.filter((r) => r !== t);
      if (others.length > 1) continue;
      const need2 = others.length ? 2 - cnt[others[0]] : 2;
      if (need2 < 0) continue;
      if (3 - cnt[t] + need2 === w) add('fullhouse', rankKey(t, level));
    }
    // Straights and straight flushes: five places in a row
    if (present.every((r) => cnt[r] === 1)) {
      const suits = new Set(nat.map(suitOf));
      for (let p = 0; p <= 9; p++) {
        if (!present.every((r) => inWindow(r, p, 5))) continue;
        if (suits.size === 1) add('sflush', p, { suit: [...suits][0] });
        if (suits.size > 1 || w > 0) add('straight', p);
      }
    }
  }
  if (n === 6) {
    for (const [type, len, width] of [['tube', 3, 2], ['plate', 2, 3]]) {
      for (let p = 0; p + len <= 14; p++) {
        if (present.every((r) => cnt[r] <= width && inWindow(r, p, len))) add(type, p);
      }
    }
  }
  const seen = new Set();
  return out.filter((c) => !seen.has(c.id) && seen.add(c.id)).sort(strongestFirst);
}

/**
 * The cards of a play in the order to show them: runs in run order (each wild in the place it stands for), a full house's three before
 * its pair, anything else in level order
 */
export function arrange(cards, combo, level) {
  const sorted = sortCards(cards, level);
  if (!combo) return sorted;
  const wilds = sorted.filter((c) => isWild(c, level));
  const nat = sorted.filter((c) => !isWild(c, level));
  if (['straight', 'tube', 'plate', 'sflush'].includes(combo.type)) {
    const width = combo.type === 'tube' ? 2 : combo.type === 'plate' ? 3 : 1;
    const len = combo.size / width;
    const out = [];
    const spare = wilds.slice();
    for (let p = combo.rank; p < combo.rank + len; p++) {
      const here = nat.filter((c) => !isJoker(c) && placesOf(rankOf(c)).includes(p));
      out.push(...here, ...spare.splice(0, width - here.length));
    }
    return out.length === cards.length ? out : sorted;
  }
  if (combo.type === 'fullhouse') {
    const three = nat.filter((c) => levelKey(c, level) === combo.rank);
    const rest = nat.filter((c) => levelKey(c, level) !== combo.rank);
    const fill = wilds.slice(0, Math.max(0, 3 - three.length));
    return [...three, ...fill, ...rest, ...wilds.slice(fill.length)];
  }
  return sorted;
}

/** Does play a beat play b? (interpret() results) */
export function beats(a, b) {
  if (!a || !b) return false;
  if (a.bomb) return !b.bomb || a.power > b.power;
  if (b.bomb) return false;
  return a.type === b.type && a.rank > b.rank;
}

/**
 * The plays a set of cards can be now, with the ones no one would choose dropped: a lower play of the same kind, and an ordinary play
 * when the same cards make a bomb. More than one left (a tube or a plate, say) and the player chooses.
 */
export function options(cards, level, top = null) {
  const all = interpret(cards, level).filter((c) => !top || beats(c, top));
  if (all.some((c) => c.bomb)) return [all.find((c) => c.bomb)];
  const best = new Map();
  for (const c of all) if (!best.has(c.type) || best.get(c.type).rank < c.rank) best.set(c.type, c);
  return [...best.values()].sort(strongestFirst);
}

// --- in words ---

const PLURALS = ['2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', 'jacks', 'queens', 'kings', 'aces'];
const COUNT_WORDS = ['', '', '', '', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** The rank for a level-order key: '7', 'black joker' */
export const keyRank = (k, level) => (k === 14 ? 'black joker' : k === 15 ? 'red joker' : RANKS[k === 13 ? level : k]);
export const keyPlural = (k, level) => (k === 14 ? 'black jokers' : k === 15 ? 'red jokers' : PLURALS[k === 13 ? level : k]);
export const placeText = (p) => RANKS[placeRank(p)];
export const levelText = (level) => RANKS[level];

/**
 * A play in words: 'Pair of 9s', 'Straight, 5 to 9', 'Tube, 3s to 5s', 'Plate, 7s and 8s', 'Bomb: six 9s', 'Straight flush, ♠ 5 to 9',
 * with ', using ♥7' when it holds a wild. `cards` (optional) names a single by its card.
 */
export function describe(combo, level, cards = null) {
  if (!combo) return '';
  const k = combo.rank;
  let text;
  switch (combo.type) {
    case 'single': text = cards?.length === 1 ? (isWild(cards[0], level) ? `${cardText(cards[0])} (wild)` : isJoker(cards[0]) ? (k === 15 ? 'Red joker' : 'Black joker') : cardText(cards[0])) : `Single ${keyRank(k, level)}`; break;
    case 'pair': text = `Pair of ${keyPlural(k, level)}`; break;
    case 'triple': text = `Three ${keyPlural(k, level)}`; break;
    case 'fullhouse': text = `Full house, three ${keyPlural(k, level)}`; break;
    case 'straight': text = `Straight, ${placeText(k)} to ${placeText(k + 4)}`; break;
    case 'tube': text = `Tube, ${PLURALS[placeRank(k)]} to ${PLURALS[placeRank(k + 2)]}`; break;
    case 'plate': text = `Plate, ${PLURALS[placeRank(k)]} and ${PLURALS[placeRank(k + 1)]}`; break;
    case 'bomb': text = `Bomb: ${COUNT_WORDS[combo.size]} ${keyPlural(k, level)}`; break;
    case 'sflush': text = `Straight flush, ${combo.suit >= 0 ? `${SUITS[combo.suit]} ` : ''}${placeText(k)} to ${placeText(k + 4)}`; break;
    case 'jokers': text = 'Four jokers'; break;
    default: text = '';
  }
  // A wild in a set of the level's rank is simply one of them
  const itself = ['pair', 'triple', 'bomb'].includes(combo.type) && k === 13;
  if (combo.wilds?.length && combo.type !== 'single' && !itself) text += `, using ${combo.wilds.map(cardText).join(' ')}`;
  return text;
}

/** The kind of play, for messages: 'a single', 'a straight', 'a bomb' */
export const KIND_WORDS = { single: 'a single', pair: 'a pair', triple: 'a triple', fullhouse: 'a full house', straight: 'a straight', tube: 'a tube', plate: 'a plate', bomb: 'a bomb', sflush: 'a straight flush', jokers: 'four jokers' };

/** Why a set of cards isn't a play, in words */
export function whyNotACombo(cards, level) {
  const n = cards.length;
  const jokers = cards.filter(isJoker);
  if (jokers.length && n === 2) return 'Two jokers make a pair only if they’re the same colour.';
  if (jokers.length && n !== 4 && n !== 5) return 'Jokers go in singles, pairs of one colour, a full house’s pair, or the four-joker bomb.';
  if (n === 2) return 'A pair is two cards of the same rank.';
  if (n === 3) return 'A triple is three cards of the same rank.';
  if (n === 4) return 'Four cards play only as a bomb: four of a kind, or the four jokers.';
  if (n === 5) return 'Five cards: a full house, a straight (five in a row), a straight flush, or five of a kind.';
  if (n === 6) return 'Six cards: a tube (three pairs in a row), a plate (two triples in a row), or six of a kind.';
  if (n > 6 && n <= 10) return `${COUNT_WORDS[n].replace(/^./, (x) => x.toUpperCase())} cards play only as a bomb of one rank.`;
  return `That isn’t a play at level ${levelText(level)}.`;
}

// --- every play in a hand ---

/** A hand sorted into ranks: naturals by rank (cards likely to make a straight flush last), the wilds, and the jokers */
export function buckets(hand, level) {
  const byRank = Array.from({ length: 13 }, () => []);
  const wilds = [], bj = [], rj = [];
  for (const c of hand) {
    if (isWild(c, level)) wilds.push(c);
    else if (faceOf(c) === BJ) bj.push(c);
    else if (faceOf(c) === RJ) rj.push(c);
    else byRank[rankOf(c)].push(c);
  }
  // Cards in a suit that has four of any five places in a row are kept back when a set needs only some of a rank
  const flushy = new Set();
  for (let s = 0; s < 4; s++) {
    const has = new Array(14).fill(false);
    for (let r = 0; r < 13; r++) if (byRank[r].some((c) => suitOf(c) === s)) for (const p of placesOf(r)) has[p] = true;
    for (let p = 0; p <= 9; p++) {
      let k = 0;
      for (let i = p; i < p + 5; i++) if (has[i]) k++;
      if (k >= 4) for (let i = p; i < p + 5; i++) if (has[i]) flushy.add(`${placeRank(i)}:${s}`);
    }
  }
  for (const list of byRank) list.sort((a, b) => (flushy.has(`${rankOf(a)}:${suitOf(a)}`) - flushy.has(`${rankOf(b)}:${suitOf(b)}`)) || a - b);
  for (const list of [wilds, bj, rj]) list.sort((a, b) => a - b);
  return { byRank, wilds, bj, rj };
}

/**
 * Every play in `hand` (one way of making each: suits don't matter but in straight flushes), as [{ cards, combo }], weakest first.
 * With `top`, only those that beat it.
 */
export function allPlays(hand, level, top = null) {
  const { byRank, wilds, bj, rj } = buckets(hand, level);
  const w = wilds.length;
  const sets = [];
  // Following, only plays of the same kind (and bombs, below) can beat the table
  const ordinaryOk = (type) => !top || (!top.bomb && top.type === type);
  if (ordinaryOk('single')) {
    for (let r = 0; r < 13; r++) if (byRank[r].length) sets.push([byRank[r][0]]);
    if (w && !byRank[level].length) sets.push([wilds[0]]);
    if (bj.length) sets.push([bj[0]]);
    if (rj.length) sets.push([rj[0]]);
  }
  const pairOf = (r, maxW = w) => {
    if (byRank[r].length >= 2) return byRank[r].slice(0, 2);
    if (byRank[r].length === 1 && maxW >= 1) return [byRank[r][0], wilds[w - maxW]];
    if (r === level && maxW >= 2) return wilds.slice(0, 2);
    return null;
  };
  const tripleOf = (r, maxW = w) => {
    const nat = byRank[r];
    if (nat.length >= 3) return nat.slice(0, 3);
    if (nat.length && 3 - nat.length <= maxW) return nat.concat(wilds.slice(0, 3 - nat.length));
    return null;
  };
  if (ordinaryOk('pair')) {
    for (let r = 0; r < 13; r++) { const p = pairOf(r); if (p) sets.push(p); }
    if (bj.length === 2) sets.push(bj.slice());
    if (rj.length === 2) sets.push(rj.slice());
  }
  if (ordinaryOk('triple')) for (let r = 0; r < 13; r++) { const t = tripleOf(r); if (t) sets.push(t); }
  if (ordinaryOk('fullhouse')) {
    for (let t = 0; t < 13; t++) {
      const triple = tripleOf(t);
      if (!triple) continue;
      const usedW = triple.filter((c) => isWild(c, level)).length;
      const left = w - usedW;
      for (let p = 0; p < 13; p++) {
        if (p === t) continue;
        let pair = null;
        if (byRank[p].length >= 2) pair = byRank[p].slice(0, 2);
        else if (byRank[p].length === 1 && left >= 1) pair = [byRank[p][0], wilds[usedW]];
        if (pair) sets.push(triple.concat(pair));
      }
      if (bj.length === 2) sets.push(triple.concat(bj));
      if (rj.length === 2) sets.push(triple.concat(rj));
      if (left === 2 && !triple.some((c) => isWild(c, level))) sets.push(triple.concat(wilds));
    }
  }
  // Runs: one card (two, three) at each place, natural where there is one, the gaps from the wilds
  const runOf = (p, len, width) => {
    const cards = [];
    let need = 0;
    for (let i = p; i < p + len; i++) {
      const nat = byRank[placeRank(i)];
      const take = nat.slice(0, width);
      cards.push(...take);
      need += width - take.length;
    }
    if (need > w || cards.length === 0) return null;
    return cards.concat(wilds.slice(0, need));
  };
  if (ordinaryOk('straight')) {
    for (let p = 0; p <= 9; p++) {
      const run = runOf(p, 5, 1);
      if (!run) continue;
      // Not all one suit (that's a straight flush): swap in another suit where there is one
      const nat = run.filter((c) => !isWild(c, level));
      if (!run.some((c) => isWild(c, level)) && new Set(nat.map(suitOf)).size === 1) {
        let swapped = false;
        for (let i = 0; i < run.length && !swapped; i++) {
          const other = byRank[rankOf(run[i])].find((c) => suitOf(c) !== suitOf(run[i]));
          if (other !== undefined) { run[i] = other; swapped = true; }
        }
        if (!swapped) continue;
      }
      sets.push(run);
    }
  }
  if (ordinaryOk('tube')) for (let p = 0; p <= 11; p++) { const run = runOf(p, 3, 2); if (run) sets.push(run); }
  if (ordinaryOk('plate')) for (let p = 0; p <= 12; p++) { const run = runOf(p, 2, 3); if (run) sets.push(run); }
  // Bombs: every size of each rank, then straight flushes and the four jokers
  {
    for (let r = 0; r < 13; r++) {
      const nat = byRank[r];
      if (!nat.length) continue;
      for (let k = 4; k <= Math.min(10, nat.length + w); k++) sets.push(nat.slice(0, Math.min(k, nat.length)).concat(wilds.slice(0, Math.max(0, k - nat.length))));
    }
    for (let s = 0; s < 4; s++) {
      for (let p = 0; p <= 9; p++) {
        const cards = [];
        let need = 0;
        for (let i = p; i < p + 5; i++) {
          const c = byRank[placeRank(i)].find((x) => suitOf(x) === s);
          if (c === undefined) need++; else cards.push(c);
        }
        if (need <= w && cards.length) sets.push(cards.concat(wilds.slice(0, need)));
      }
    }
    if (bj.length === 2 && rj.length === 2) sets.push([...bj, ...rj]);
  }
  const out = [];
  const seen = new Set();
  for (const cards of sets) {
    for (const combo of options(cards, level, top)) {
      const key = `${combo.id}|${cards.slice().sort((a, b) => a - b).join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ cards: sortCards(cards, level), combo });
    }
  }
  return out.sort((a, b) => a.combo.bomb - b.combo.bomb || a.combo.power - b.combo.power || a.cards.length - b.cards.length || TYPES.indexOf(a.combo.type) - TYPES.indexOf(b.combo.type));
}

/** The play moves for `seat` holding `hand`, with `top` (a combo or null) to beat */
export function playMoves(hand, level, top, seat) {
  const moves = allPlays(hand, level, top).map(({ cards, combo }) => ({ type: 'play', seat, cards, as: combo.id, combo }));
  if (top) moves.push({ type: 'pass', seat });
  return moves;
}

// --- tribute ---

/** The cards a player may give as tribute: their highest by level order, not a wild (one of each face) */
export function tributeOptions(hand, level) {
  const cards = hand.filter((c) => !isWild(c, level));
  if (!cards.length) return [];
  const top = Math.max(...cards.map((c) => levelKey(c, level)));
  const seen = new Set();
  return sortCards(cards.filter((c) => levelKey(c, level) === top), level).filter((c) => !seen.has(faceOf(c)) && seen.add(faceOf(c)));
}

/** The cards a receiver may give back for `received`: any but that card (by face); with the "10 or lower" rule a natural 2-10 that isn't a level card */
export function returnOptions(hand, level, received, rule = 'any') {
  let cards = hand.filter((c) => faceOf(c) !== faceOf(received));
  if (rule === 'ten') {
    const low = cards.filter((c) => !isJoker(c) && rankOf(c) <= 8 && rankOf(c) !== level);
    if (low.length) cards = low;
  }
  const seen = new Set();
  return sortCards(cards, level).filter((c) => !seen.has(faceOf(c)) && seen.add(faceOf(c)));
}

/**
 * Who pays whom, from the last hand's finishing order: { kind: 'double' | 'single', payers, receivers }. After a 1-2 both losers pay
 * (payers in play order from the winner); otherwise the last player pays the first (in a 1-4, the winner's own partner).
 */
export function tributePlan(order) {
  if (!order) return null;
  if (order[1] === partnerOf(order[0])) {
    const payers = [1, 2, 3].map((k) => (order[0] + k) % 4).filter((s) => teamOf(s) !== teamOf(order[0]));
    return { kind: 'double', payers, receivers: [order[0], order[1]] };
  }
  return { kind: 'single', payers: [order[3]], receivers: [order[0]] };
}

// --- the round: the shared climbing engine ---

/** What a set of cards plays as now: the declared combo if the move named one, else the strongest that beats the table */
function classifyNow(cards, state) {
  const all = interpret(cards, state.level);
  if (state.declared) return all.find((c) => c.id === state.declared) ?? null;
  const top = state.top?.combo;
  return (top ? all.find((c) => beats(c, top)) : null) ?? all[0] ?? null;
}

export const engine = climbing({
  classify: classifyNow,
  beats: (a, b) => beats(a, b),
  plays: (hand, top, state) => allPlays(hand, state.level, top).map((p) => p.cards),
  // Jiefeng: when the round's winner has gone out, the lead goes to their partner
  leadAfterOut: (state, seat) => [2, 1, 3].map((k) => (seat + k) % 4).find((s) => !state.out.includes(s)),
  handOver: (state) => [0, 1].some((t) => state.out.includes(t) && state.out.includes(t + 2)),
  notAPlay: (cards, state) => whyNotACombo(cards, state.level),
  doesNotBeat: (combo, top, state) => (top.bomb ? `Only a bigger bomb beats ${describe(top, state.level).toLowerCase()}.`
    : !combo.bomb && combo.type !== top.type ? `The play to beat is ${KIND_WORDS[top.type]}: play a higher one, or a bomb, or pass.`
      : `${describe(combo, state.level)} doesn’t beat ${describe(top, state.level).replace(/^[A-Z][a-z]/, (x) => x.toLowerCase())}.`)
});

/**
 * A new hand. opts: { deck (stacked, top first), dealer, level (rank 0-12), previous (the last hand's finishing order: tribute), leader
 * (who leads, overriding the turned-up card or the tribute: lessons) }. Dealt one card at a time from the dealer's right, 27 each.
 */
export function create(options = {}, rng, { deck = null, dealer = 0, level = 0, previous = null, leader = null } = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const cards = deck ? deck.slice() : shuffle(ALL.slice(), rng);
  const first = (dealer + 1) % 4;
  const { hands } = dealCards(cards, 4, 27, first);
  const state = { n: 4, options: o, dealer, level, hands, played: [], log: [], phase: 'play', tribute: null, turnUp: null, previous };
  engine.start(state, 0);
  let lead = leader;
  const plan = tributePlan(previous);
  if (plan) {
    const reds = plan.payers.reduce((a, s) => a + state.hands[s].filter((c) => faceOf(c) === RJ).length, 0);
    if (reds >= 2) {
      state.tribute = { ...plan, anti: true, paid: {}, given: [], returned: [], queue: [] };
      lead ??= previous[0];
    } else {
      state.tribute = { ...plan, anti: false, paid: {}, given: [], returned: [], queue: plan.payers.slice() };
      state.phase = 'tribute';
      state.turn = plan.payers[0];
    }
  } else if (lead === null) {
    // The first hand: a card turned up in the deal; whoever gets it leads
    const at = rng ? randomInt(rng, 108) : 0;
    state.turnUp = cards[at];
    lead = state.hands.findIndex((h) => h.includes(state.turnUp));
  }
  if (state.phase === 'play') engine.start(state, lead ?? 0);
  state.leader = lead;
  return state;
}

/** Every legal move for `seat` */
export function legal(state, seat) {
  if (state.over || seat !== state.turn) return [];
  if (state.phase === 'tribute') {
    const t = state.tribute;
    if (t.step === 'return') return returnOptions(state.hands[seat], state.level, t.given.find((g) => g.to === seat).card, state.options.returnRule).map((card) => ({ type: 'return', seat, card }));
    return tributeOptions(state.hands[seat], state.level).map((card) => ({ type: 'tribute', seat, card }));
  }
  return playMoves(state.hands[seat], state.level, state.top?.combo ?? null, seat).map(({ combo, ...m }) => m);
}

/** Why a move can't be made, or null */
export function check(state, move) {
  if (state.over) return 'The hand is over.';
  if (move.seat !== state.turn) return 'It isn’t your turn.';
  if (state.phase === 'tribute') {
    const t = state.tribute;
    if (t.step === 'return') {
      if (move.type !== 'return') return 'Give a card back for the tribute.';
      if (!state.hands[move.seat].includes(move.card)) return 'That card isn’t in your hand.';
      const got = t.given.find((g) => g.to === move.seat).card;
      if (faceOf(move.card) === faceOf(got)) return 'Give back a different card from the one you received.';
      if (!returnOptions(state.hands[move.seat], state.level, got, state.options.returnRule).some((c) => faceOf(c) === faceOf(move.card))) return 'Give back a 10 or lower.';
      return null;
    }
    if (move.type !== 'tribute') return 'Give your tribute first.';
    if (!state.hands[move.seat].includes(move.card)) return 'That card isn’t in your hand.';
    if (isWild(move.card, state.level)) return 'A wild heart is never tribute: give your highest other card.';
    if (!tributeOptions(state.hands[move.seat], state.level).some((c) => faceOf(c) === faceOf(move.card))) return 'Tribute is your highest card (not a wild).';
    return null;
  }
  if (move.type === 'play') {
    const cards = move.cards ?? [];
    if (move.as && cards.length && holds(state.hands[move.seat], cards) && !interpret(cards, state.level).some((c) => c.id === move.as)) return 'Those cards can’t make that play.';
    return engine.check({ ...state, declared: move.as ?? null }, move);
  }
  if (move.type === 'pass') return engine.check(state, move);
  return 'Play or pass.';
}

/** Applies a move: { state, events } or { error } (never throws for an illegal move) */
export function apply(state0, move) {
  const error = check(state0, move);
  if (error) return { error };
  if (state0.phase === 'tribute') return applyTribute(state0, move);
  const res = engine.apply({ ...state0, declared: move.type === 'play' ? (move.as ?? null) : null }, move);
  if (res.error) return res;
  const { state, events } = res;
  delete state.declared;
  if (move.type === 'play') {
    const combo = state.top?.combo ?? events.find((e) => e.type === 'play').combo;
    const cards = arrange(move.cards, combo, state.level);
    state.played.push(...cards);
    state.log.push({ seat: move.seat, cards, combo, lead: state0.top === null });
    if (state.top) state.top.cards = cards;
    for (const e of events) if (e.type === 'play') Object.assign(e, { cards, lead: state0.top === null, beat: state0.top ? { seat: state0.top.seat, combo: state0.top.combo } : null });
  } else {
    state.log.push({ seat: move.seat, pass: true });
  }
  // Jiefeng: the round's winner is out, so the lead went to their partner
  for (const e of events) if (e.type === 'round') e.jiefeng = state.out.includes(e.winner);
  if (state.over) {
    state.order = finishOrder(state);
    state.result = handResult(state.order, state.options);
    const over = events.find((e) => e.type === 'over');
    if (over) Object.assign(over, { order: state.order, result: state.result, left: state.hands.map((h) => h.slice()) });
  }
  return { state, events };
}

function applyTribute(state0, move) {
  const state = structuredClone(state0);
  const t = state.tribute;
  const events = [];
  const seat = move.seat;
  state.hands[seat] = without(state.hands[seat], [move.card]);
  if (move.type === 'tribute') {
    t.paid[seat] = move.card;
    t.queue.shift();
    events.push({ type: 'tribute', seat, card: move.card });
    if (t.queue.length) { state.turn = t.queue[0]; return { state, events }; }
    // Every tribute is in: the higher to the first player; equal cards go in play order from the winner
    let order = t.payers.slice();
    if (t.kind === 'double') {
      const [a, b] = order;
      const ka = levelKey(t.paid[a], state.level), kb = levelKey(t.paid[b], state.level);
      if (kb > ka) order = [b, a];
    }
    t.given = order.map((from, k) => ({ from, to: t.receivers[k], card: t.paid[from] }));
    for (const g of t.given) state.hands[g.to].push(g.card);
    t.step = 'return';
    t.queue = t.receivers.slice();
    state.turn = t.queue[0];
    events.push({ type: 'assign', given: t.given.map((g) => ({ ...g })) });
    return { state, events };
  }
  // A card back to whoever paid this receiver
  const g = t.given.find((x) => x.to === seat);
  state.hands[g.from].push(move.card);
  t.returned.push({ from: seat, to: g.from, card: move.card });
  t.queue.shift();
  events.push({ type: 'return', seat, to: g.from, card: move.card });
  if (t.queue.length) { state.turn = t.queue[0]; return { state, events }; }
  // The payer leads (after a double tribute, the one who paid the higher card: it went to the first player)
  const leader = t.given[0].from;
  state.phase = 'play';
  engine.start(state, leader);
  state.leader = leader;
  events.push({ type: 'lead', seat: leader });
  return { state, events };
}

/** The finishing order once the hand is over: those out, in order, then those still holding cards (in seat order) */
export function finishOrder(state) {
  const rest = [0, 1, 2, 3].filter((s) => !state.out.includes(s));
  return [...state.out, ...rest];
}

/**
 * The hand's result from the finishing order: { team, first, finish (2: a 1-2, 3: a 1-3, 4: a 1-4), gain (levels up: 1-2 jump (3, or
 * 4), 1-3 two, 1-4 one) }
 */
export function handResult(order, options = DEFAULT_OPTIONS) {
  const first = order[0];
  const finish = order.indexOf(partnerOf(first)) + 1;
  const gain = finish === 2 ? (options.jump ?? 3) : finish === 3 ? 2 : 1;
  return { team: teamOf(first), first, finish, gain };
}

/** What a seat may see: its own hand, the others' counts, everything played, the tribute (public), and the round so far */
export function view(state, seat) {
  const t = state.tribute;
  return {
    seat, n: 4, options: state.options, level: state.level, phase: state.phase, hand: sortCards(state.hands[seat], state.level),
    counts: state.hands.map((h) => h.length), turn: state.turn, leads: state.leads, passed: state.passed.slice(),
    top: state.top ? { seat: state.top.seat, cards: state.top.cards.slice(), combo: state.top.combo } : null,
    last: state.last.map((x) => (Array.isArray(x) ? x.slice() : x)), out: state.out.slice(), over: state.over,
    played: state.played.slice(), log: state.log.slice(-60),
    tribute: t ? {
      kind: t.kind, anti: t.anti, payers: t.payers.slice(), receivers: t.receivers.slice(), step: t.step ?? 'pay',
      given: t.given.map((g) => ({ ...g })), returned: t.returned.map((g) => ({ ...g })),
      // Before the cards are handed over, a payer knows only its own tribute
      paid: t.paid[seat] !== undefined ? { [seat]: t.paid[seat] } : {}
    } : null
  };
}

/** The legal moves from a view (the same as legal(), from what the seat can see) */
export function legalFromView(v) {
  if (v.over || v.turn !== v.seat) return [];
  if (v.phase === 'tribute') {
    const t = v.tribute;
    if (t.step === 'return') return returnOptions(v.hand, v.level, t.given.find((g) => g.to === v.seat).card, v.options.returnRule).map((card) => ({ type: 'return', seat: v.seat, card }));
    return tributeOptions(v.hand, v.level).map((card) => ({ type: 'tribute', seat: v.seat, card }));
  }
  return playMoves(v.hand, v.level, v.top?.combo ?? null, v.seat).map(({ combo, ...m }) => m);
}

/** The hand's result once it's over (see handResult), else null */
export function score(state) {
  return state.over ? state.result : null;
}

/** The plays a selection could be now (for the Play button and the chooser): the options that beat the table, or why there are none */
export function readSelection(state, seat, cards) {
  if (!cards.length) return { options: [], why: 'Choose some cards.' };
  if (!holds(state.hands[seat], cards)) return { options: [], why: 'Those aren’t all in your hand.' };
  const top = state.top?.combo ?? null;
  const opts = options(cards, state.level, top);
  if (opts.length) return { options: opts, why: null };
  const any = interpret(cards, state.level);
  if (!any.length) return { options: [], why: whyNotACombo(cards, state.level) };
  return { options: [], why: engine.check({ ...state, declared: null }, { type: 'play', seat, cards }) ?? 'That doesn’t beat the play on the table.' };
}
