// Dou Dizhu (斗地主, Fight the Landlord), Pagat's three-player rules (pagat.com/climbing/doudizhu.html). Pure: runs in Node, in the
// robots' worker and in the page. The round of leading and following is the shared climbing engine; this file says what a set of cards
// is, what beats what, how the auction runs, and how a hand is dealt and scored.
//
//   54 cards: the pack and both jokers. Suits don't matter. Ranks, high to low: red joker, black joker, 2, A, K … 4, 3.
//   17 cards each; the last three lie face down: the landlord's cards. One card is turned face up as the deal goes round, and whoever
//   draws it bids first.
//   The auction: in turn (anticlockwise) each player passes or bids 1, 2 or 3, higher than the bid so far. It ends at a bid of 3, or when
//   two players in a row pass after a bid; the highest bidder is the landlord. If all three pass, the cards are thrown in and dealt again.
//   The landlord's three cards are turned up for everyone to see (a setting: older practice keeps them hidden), and go to the landlord,
//   who leads first. The other two are peasants, and play together.
//   The play: lead any combination; each player in turn plays a higher combination of the same type and size, or passes (and may play
//   again later in the round). A bomb beats anything but a higher bomb or the rocket; the rocket beats everything. When two players in a
//   row pass, the last to play leads again. The first to play all their cards wins the hand for their side.
//   Combinations: a single; a pair; three of a rank, alone, with a single or with a pair; a straight of five or more ranks (3 to A, no 2s
//   or jokers); three or more pairs in a row (3 to A); an airplane of two or more triples in a row (3 to A), alone, with one single per
//   triple (different ranks from the triples; they may pair; not both jokers) or with one pair per triple (all different ranks); four of
//   a rank with two singles of different ranks (not both jokers) or two pairs of different ranks; a bomb (four of a rank); the rocket
//   (both jokers). Plays of the same type and size compare by the main rank (the triples', the four's, a run's top).
//   Scoring, in points (never money: Decision 8): the stake is the bid, doubled for each bomb or rocket played, and doubled again for a
//   spring (the landlord wins and the peasants never played a card) or an anti-spring (a peasant goes out and the landlord played only
//   their first lead). The landlord wins or loses the stake from each peasant.
//
// Moves: { type: 'bid', seat, bid } (bid 0 passes) | { type: 'play', seat, cards } | { type: 'pass', seat }

import { packs, suitOf, faceOf } from '@card/shared/cards/ids.js';
import { shuffle, randomInt, deal as dealCards } from '@card/shared/rules/deck.js';
import { climbing } from '@card/shared/rules/climbing.js';
import { holds } from '@card/shared/rules/combos.js';

export const DEFAULT_OPTIONS = { reveal: true, hands: 10 };
export const ALL = packs(1, { jokers: true });
export const PLAYERS = 3;
export const HAND = 17;

// --- the order of the cards ---

/** Rank keys: 3 → 0 … A → 11, 2 → 12, the black joker 13, the red joker 14 */
export const rankKey = (c) => { const f = faceOf(c); return f === 52 ? 13 : f === 53 ? 14 : ((f >> 2) + 12) % 13; };
export const ACE = 11, TWO = 12, BLACK = 13, RED = 14, RANKS_N = 15;
/** A card's place in the order, suits breaking ties for a steady display (3♣ 0 … 2♠ 51, the black joker 52, the red 56) */
export const value = (c) => rankKey(c) * 4 + Math.max(0, suitOf(c));
export const byValue = (a, b) => value(a) - value(b);
export const sortCards = (cards) => cards.slice().sort(byValue);

export const RANK_TEXT = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2', 'black joker', 'red joker'];
const PLURALS = ['3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', 'jacks', 'queens', 'kings', 'aces', '2s', 'black jokers', 'red jokers'];
const SINGLE = ['a 3', 'a 4', 'a 5', 'a 6', 'a 7', 'an 8', 'a 9', 'a 10', 'a jack', 'a queen', 'a king', 'an ace', 'a 2', 'the black joker', 'the red joker'];
/** '9s', 'kings', '2s' */
export const plural = (r) => PLURALS[r];
/** 'a 4', 'an 8', 'the red joker' */
export const singleName = (r) => SINGLE[r];
/** 'K', '10', 'black joker' */
export const rankText = (r) => RANK_TEXT[r];
/** How many cards of each rank key: an array of 15 */
export function countsOf(cards) {
  const a = new Array(RANKS_N).fill(0);
  for (const c of cards) a[rankKey(c)]++;
  return a;
}

// --- what a set of cards is ---

export const TYPES = ['single', 'pair', 'triple', 'triple1', 'triple2', 'straight', 'pairs', 'plane', 'plane1', 'plane2', 'four2', 'four4', 'bomb', 'rocket'];
const isRun = (ranks) => ranks.length > 0 && ranks[ranks.length - 1] <= ACE && ranks.every((r, i) => i === 0 || r === ranks[i - 1] + 1);

/**
 * What a set of cards is: { type, size (cards), len (triples, pairs or ranks in a run; 1 otherwise), rank (the main rank: a run's top),
 * kick (the attached ranks) } or null. Plays compare when type and size match, by rank; bombs and the rocket are apart (beats).
 */
export function classify(cards) {
  if (!cards.length) return null;
  return classifyCounts(countsOf(cards), cards.length);
}

export function classifyCounts(cnt, n) {
  const by = [[], [], [], [], []];
  for (let r = 0; r < RANKS_N; r++) if (cnt[r]) by[cnt[r]].push(r);
  const [, ones, twos, threes, fours] = by;
  const make = (type, rank, len = 1, kick = []) => ({ type, size: n, len, rank, kick });
  if (n === 1) return make('single', ones[0]);
  if (n === 2) {
    if (cnt[BLACK] && cnt[RED]) return make('rocket', RED);
    if (twos.length === 1) return make('pair', twos[0]);
    return null;
  }
  if (n === 3) return threes.length === 1 ? make('triple', threes[0]) : null;
  if (n === 4) {
    if (fours.length === 1) return make('bomb', fours[0]);
    if (threes.length === 1) return make('triple1', threes[0], 1, ones);
    return null;
  }
  if (n === 5 && threes.length === 1 && twos.length === 1) return make('triple2', threes[0], 1, twos);
  // Runs: every rank once (5+), twice (3+ pairs) or three times (2+ triples), 3 to A
  if (n >= 5 && ones.length === n && isRun(ones)) return make('straight', ones[n - 1], n);
  if (n >= 6 && twos.length * 2 === n && twos.length >= 3 && isRun(twos)) return make('pairs', twos[twos.length - 1], twos.length);
  if (n >= 6 && threes.length * 3 === n && threes.length >= 2 && isRun(threes)) return make('plane', threes[threes.length - 1], threes.length);
  // Four of a rank with two singles of different ranks (not both jokers), or with two pairs
  if (n === 6 && fours.length === 1 && ones.length === 2 && !(cnt[BLACK] && cnt[RED])) return make('four2', fours[0], 1, ones);
  if (n === 8 && fours.length === 1 && twos.length === 2) return make('four4', fours[0], 1, twos);
  // Airplanes with wings: k triples in a row and k singles (not of the triples' ranks; a pair among them is fine; not both jokers) or k
  // pairs (all different ranks). The highest reading wins if there's more than one.
  if (n >= 8 && n % 4 === 0) {
    const k = n / 4;
    for (let top = ACE; top >= k - 1; top--) {
      let ok = true;
      for (let r = top - k + 1; r <= top && ok; r++) ok = cnt[r] === 3;
      if (!ok) continue;
      const kick = [];
      let fine = true;
      for (let r = 0; r < RANKS_N && fine; r++) {
        if (r > top - k && r <= top) continue;
        if (cnt[r] > 2) fine = false;
        for (let i = 0; i < cnt[r]; i++) kick.push(r);
      }
      if (fine && !(cnt[BLACK] && cnt[RED])) return make('plane1', top, k, kick);
    }
  }
  if (n >= 10 && n % 5 === 0) {
    const k = n / 5;
    if (threes.length === k && twos.length === k && ones.length === 0 && fours.length === 0 && isRun(threes)) return make('plane2', threes[k - 1], k, twos);
  }
  return null;
}

/** Does play `a` beat play `b`? (both classify() results) */
export function beats(a, b) {
  if (!a || !b) return false;
  if (b.type === 'rocket') return false;
  if (a.type === 'rocket') return true;
  if (a.type === 'bomb') return b.type !== 'bomb' || a.rank > b.rank;
  if (b.type === 'bomb') return false;
  return a.type === b.type && a.size === b.size && a.rank > b.rank;
}

const ORDER = Object.fromEntries(TYPES.map((t, i) => [t, i]));
/** Weakest first, for sorting plays that compare: same shape by rank, then bombs by rank, then the rocket */
export const compareCombos = (a, b) => {
  const pa = a.type === 'rocket' ? 2 : a.type === 'bomb' ? 1 : 0, pb = b.type === 'rocket' ? 2 : b.type === 'bomb' ? 1 : 0;
  return pa - pb || ORDER[a.type] - ORDER[b.type] || a.size - b.size || a.rank - b.rank;
};

const lowFirst = (s) => s.replace(/^./, (x) => x.toLowerCase());
const upFirst = (s) => s.replace(/^./, (x) => x.toUpperCase());
const kickWords = (kick) => {
  const n = new Map();
  for (const r of kick) n.set(r, (n.get(r) ?? 0) + 1);
  return [...n.entries()].map(([r, k]) => (k === 2 ? `two ${plural(r)}` : singleName(r))).join(', ').replace(/, ([^,]*)$/, ' and $1');
};

/** In words: 'Pair of 9s', 'Three kings and a 4', 'Straight, 3 to 7', 'Airplane, 7s and 8s, with two singles', 'Bomb, four 9s' */
export function describe(c) {
  if (!c) return '';
  const r = c.rank, lo = r - c.len + 1;
  switch (c.type) {
    case 'single': return r >= BLACK ? upFirst(rankText(r)) : rankText(r);
    case 'pair': return `Pair of ${plural(r)}`;
    case 'triple': return `Three ${plural(r)}`;
    case 'triple1': return `Three ${plural(r)} and ${singleName(c.kick[0])}`;
    case 'triple2': return `Three ${plural(r)} and a pair of ${plural(c.kick[0])}`;
    case 'straight': return `Straight, ${rankText(lo)} to ${rankText(r)}`;
    case 'pairs': return `${['', '', '', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'][c.len]} pairs in a row, ${plural(lo)} to ${plural(r)}`;
    case 'plane': return `Airplane, ${runWords(lo, r)}`;
    case 'plane1': return `Airplane, ${runWords(lo, r)}, with ${kickWords(c.kick)}`;
    case 'plane2': return `Airplane, ${runWords(lo, r)}, with pairs of ${c.kick.map(plural).join(' and ').replace(/ and (?=.* and )/g, ', ')}`;
    case 'four2': return `Four ${plural(r)} with ${kickWords(c.kick)}`;
    case 'four4': return `Four ${plural(r)} with pairs of ${plural(c.kick[0])} and ${plural(c.kick[1])}`;
    case 'bomb': return `Bomb, four ${plural(r)}`;
    case 'rocket': return 'Rocket';
    default: return '';
  }
}

const runWords = (lo, hi) => (hi - lo === 1 ? `${plural(lo)} and ${plural(hi)}` : `${plural(lo)} to ${plural(hi)}`);

/** A short name for a play, for a seat's plate: the cards for small sets, the kind for the rest */
export function shortName(c) {
  if (!c) return '';
  switch (c.type) {
    case 'triple1': case 'triple2': return `Three ${plural(c.rank)} +`;
    case 'straight': return `Straight to ${rankText(c.rank)}`;
    case 'pairs': return `Pairs to ${plural(c.rank)}`;
    case 'plane': case 'plane1': case 'plane2': return 'Airplane';
    case 'four2': case 'four4': return `Four ${plural(c.rank)} +`;
    case 'bomb': return 'Bomb!';
    case 'rocket': return 'Rocket!';
    default: return describe(c);
  }
}

/** The shape a play must have to follow: 'a pair', 'a straight of 6', 'three pairs in a row', 'an airplane of two triples with singles' */
export function shapeWords(c) {
  const k = ['', 'one', 'two', 'three', 'four', 'five', 'six'][c.len] ?? String(c.len);
  switch (c.type) {
    case 'single': return 'a single';
    case 'pair': return 'a pair';
    case 'triple': return 'three of a rank';
    case 'triple1': return 'three of a rank with a single';
    case 'triple2': return 'three of a rank with a pair';
    case 'straight': return `a straight of ${c.len}`;
    case 'pairs': return `${k} pairs in a row`;
    case 'plane': return `an airplane of ${k} triples`;
    case 'plane1': return `an airplane of ${k} triples with ${k} singles`;
    case 'plane2': return `an airplane of ${k} triples with ${k} pairs`;
    case 'four2': return 'four of a rank with two singles';
    case 'four4': return 'four of a rank with two pairs';
    case 'bomb': return 'a bomb';
    case 'rocket': return 'the rocket';
    default: return 'a play';
  }
}

/** Why a set of cards isn't a play, in words */
export function whyNotACombo(cards) {
  const n = cards.length;
  const cnt = countsOf(cards);
  if (n === 2) return 'Two cards must be a pair (the two jokers together are the rocket).';
  if (n === 3) return 'Three cards must be three of a rank.';
  if (n === 4) return 'Four cards: a bomb (four of a rank), or three of a rank with a single.';
  if (n >= 5 && (cnt[TWO] || cnt[BLACK] || cnt[RED]) && new Set(cards.map(rankKey)).size >= 3) {
    const ranks = cnt.map((x, r) => (x ? r : -1)).filter((r) => r >= 0);
    const lowRun = ranks.filter((r) => r <= ACE);
    if (lowRun.length >= ranks.length - 2 && isRun(lowRun)) return 'Runs go from 3 up to A: a 2 or a joker can’t be part of one.';
  }
  if (n === 5) return 'Five cards: a straight (five ranks in a row) or three of a rank with a pair.';
  if (n === 6) return 'Six cards: a straight, three pairs in a row, two triples in a row, or four of a rank with two singles.';
  return 'That isn’t a combination: see Rules for the list.';
}

// --- every play in a hand ---

/** The hand's cards by rank key, each rank's cards in suit order */
function groups(hand) {
  const g = Array.from({ length: RANKS_N }, () => []);
  for (const c of sortCards(hand)) g[rankKey(c)].push(c);
  return g;
}

/** Every way to choose `k` wing cards from `avail` ([rank, max]) as rank lists, ascending (each rank up to its max) */
function wingChoices(avail, k, start = 0, acc = [], out = []) {
  if (acc.length === k) { out.push(acc.slice()); return out; }
  for (let i = start; i < avail.length; i++) {
    const [r, max] = avail[i];
    let used = 0;
    for (const x of acc) if (x === r) used++;
    if (used >= max) continue;
    acc.push(r);
    wingChoices(avail, k, used + 1 < max ? i : i + 1, acc, out);
    acc.pop();
  }
  return out;
}

/**
 * Every play in `hand`, one per shape and ranks (suits don't matter: each uses the lowest-sorted cards of its ranks), weakest first.
 * `only` (a combo) limits it to the plays that could follow it: the same type and size, bombs and the rocket.
 */
export function allPlays(hand, only = null) {
  const g = groups(hand);
  const cnt = g.map((x) => x.length);
  const out = [];
  const take = (spec) => {
    const cards = [];
    for (const [r, k] of spec) cards.push(...g[r].slice(0, k));
    out.push(cards);
  };
  const want = (type, size = null) => !only || (only.type === type && (size === null || only.size === size));
  const n = hand.length;
  if (want('single')) for (let r = 0; r < RANKS_N; r++) if (cnt[r]) take([[r, 1]]);
  if (want('pair')) for (let r = 0; r <= TWO; r++) if (cnt[r] >= 2) take([[r, 2]]);
  if (want('triple') || want('triple1') || want('triple2')) {
    for (let t = 0; t <= TWO; t++) {
      if (cnt[t] < 3) continue;
      if (want('triple')) take([[t, 3]]);
      if (want('triple1')) for (let r = 0; r < RANKS_N; r++) if (r !== t && cnt[r]) take([[t, 3], [r, 1]]);
      if (want('triple2')) for (let r = 0; r <= TWO; r++) if (r !== t && cnt[r] >= 2) take([[t, 3], [r, 2]]);
    }
  }
  // Runs of width w (1, 2, 3), every start and length; airplanes with their wings
  const runsOf = (w, min, emit) => {
    for (let lo = 0; lo <= ACE; lo++) {
      for (let hi = lo; hi <= ACE && cnt[hi] >= w; hi++) if (hi - lo + 1 >= min) emit(lo, hi);
    }
  };
  if (only === null || only.type === 'straight') runsOf(1, 5, (lo, hi) => { if (want('straight', hi - lo + 1)) take(range(lo, hi).map((r) => [r, 1])); });
  if (only === null || only.type === 'pairs') runsOf(2, 3, (lo, hi) => { if (want('pairs', 2 * (hi - lo + 1))) take(range(lo, hi).map((r) => [r, 2])); });
  if (only === null || ['plane', 'plane1', 'plane2'].includes(only.type)) {
    runsOf(3, 2, (lo, hi) => {
      const k = hi - lo + 1;
      const core = range(lo, hi).map((r) => [r, 3]);
      if (want('plane', 3 * k)) take(core);
      if (want('plane1', 4 * k) && n >= 4 * k) {
        const avail = [];
        for (let r = 0; r < RANKS_N; r++) if ((r < lo || r > hi) && cnt[r]) avail.push([r, Math.min(2, cnt[r])]);
        for (const w of wingChoices(avail, k)) {
          if (w.includes(BLACK) && w.includes(RED)) continue;
          take([...core, ...w.map((r) => [r, 1])].reduce(merge, []));
        }
      }
      if (want('plane2', 5 * k) && n >= 5 * k) {
        const avail = [];
        for (let r = 0; r <= TWO; r++) if ((r < lo || r > hi) && cnt[r] >= 2) avail.push([r, 1]);
        for (const w of wingChoices(avail, k)) take([...core, ...w.map((r) => [r, 2])]);
      }
    });
  }
  for (let q = 0; q <= TWO; q++) {
    if (cnt[q] < 4) continue;
    if (want('four2')) {
      for (let a = 0; a < RANKS_N; a++) for (let b = a + 1; b < RANKS_N; b++) {
        if (a === q || b === q || !cnt[a] || !cnt[b] || (a === BLACK && b === RED)) continue;
        take([[q, 4], [a, 1], [b, 1]]);
      }
    }
    if (want('four4')) {
      for (let a = 0; a <= TWO; a++) for (let b = a + 1; b <= TWO; b++) {
        if (a === q || b === q || cnt[a] < 2 || cnt[b] < 2) continue;
        take([[q, 4], [a, 2], [b, 2]]);
      }
    }
    take([[q, 4]]);
  }
  if (cnt[BLACK] && cnt[RED]) take([[BLACK, 1], [RED, 1]]);
  return out.map((cards) => ({ cards: sortCards(cards), combo: classify(cards) }))
    .filter((p) => p.combo && (!only || p.combo.type === 'bomb' || p.combo.type === 'rocket' || (p.combo.type === only.type && p.combo.size === only.size)))
    .sort((a, b) => compareCombos(a.combo, b.combo) || kickOrder(a.combo, b.combo));
}

const range = (lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
const merge = (acc, [r, k]) => {
  const e = acc.find((x) => x[0] === r);
  if (e) e[1] += k; else acc.push([r, k]);
  return acc;
};
const kickOrder = (a, b) => {
  for (let i = 0; i < Math.max(a.kick.length, b.kick.length); i++) if ((a.kick[i] ?? -1) !== (b.kick[i] ?? -1)) return (a.kick[i] ?? -1) - (b.kick[i] ?? -1);
  return 0;
};

/** Every play from `hand` that beats `top` (a combo), or every lead when top is null: arrays of cards, weakest first */
export function plays(hand, top) {
  const list = allPlays(hand, top);
  return (top ? list.filter((p) => beats(p.combo, top)) : list).map((p) => p.cards);
}

/** The legal moves for a seat holding `hand`, with `top` ({ combo } or null) to beat */
export function movesFor(hand, top, seat) {
  const moves = plays(hand, top?.combo ?? null).map((cards) => ({ type: 'play', seat, cards }));
  if (top) moves.push({ type: 'pass', seat });
  return moves;
}

// --- the round: the shared climbing engine ---

export const engine = climbing({
  classify: (cards) => classify(cards),
  beats,
  plays: (hand, top) => plays(hand, top),
  notAPlay: (cards) => whyNotACombo(cards),
  doesNotBeat: (combo, top) => {
    if (top.type === 'rocket') return 'Nothing beats the rocket: pass.';
    if (top.type === 'bomb') return `Only a higher bomb or the rocket beats ${lowFirst(describe(top))}.`;
    if (combo.type !== top.type || combo.size !== top.size) return `The play to beat is ${shapeWords(top)}: play a higher one, a bomb or the rocket, or pass.`;
    return `${describe(combo)} doesn’t beat ${lowFirst(describe(top))}.`;
  }
});

// --- the hand: the deal, the auction, the play ---

/** The seat after `seat` in play order (anticlockwise round the table) */
export const nextSeat = (seat) => (seat + 1) % PLAYERS;

/**
 * A new hand. `deck` (optional) is the stacked order, top first: dealt one card at a time from the dealer's right (the next seat in
 * play order), 17 each, and the last three are the landlord's. A card part way through the deal is turned up: whoever draws it bids
 * first (`first` overrides, for lessons and tests).
 */
export function create(options = {}, rng, { deck = null, dealer = 0, first = null } = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const cards = deck ? deck.slice() : shuffle(ALL.slice(), rng);
  const start = nextSeat(dealer);
  const { hands, rest } = dealCards(cards, PLAYERS, HAND, start);
  // The face-up card: one of the 51 dealt, at random (or the first if there's no rng)
  const k = rng ? randomInt(rng, PLAYERS * HAND) : 0;
  const marker = cards[k];
  const holder = first ?? hands.findIndex((h) => h.includes(marker));
  return {
    n: PLAYERS, options: o, dealer, hands, kitty: rest.slice(0, 3), marker: first === null ? marker : null,
    phase: 'bid', first: holder, turn: holder, bids: [], high: 0, highSeat: -1, landlord: -1, bid: 0,
    // The play fields (the climbing engine's) are set when the auction ends
    top: null, passes: 0, passed: [false, false, false], out: [], last: [null, null, null], leads: 0,
    over: false, redeal: false, played: [], playCount: [0, 0, 0], bombs: 0, log: [], winner: -1, scores: null
  };
}

/** Every legal move for `seat` */
export function legal(state, seat) {
  if (state.phase === 'bid') return bidMoves(state, seat);
  return engine.legal(state, seat);
}

function bidMoves(state, seat) {
  if (state.over || seat !== state.turn) return [];
  const moves = [{ type: 'bid', seat, bid: 0 }];
  for (let b = state.high + 1; b <= 3; b++) moves.push({ type: 'bid', seat, bid: b });
  return moves;
}

/** Why a move can't be made, or null */
export function check(state, move) {
  if (state.over) return 'The hand is over.';
  if (move.seat !== state.turn) return 'It isn’t your turn.';
  if (state.phase === 'bid') {
    if (move.type !== 'bid') return 'Bid 1, 2 or 3, or pass.';
    if (![0, 1, 2, 3].includes(move.bid)) return 'Bid 1, 2 or 3, or pass.';
    if (move.bid && move.bid <= state.high) return `Bid higher than ${state.high}, or pass.`;
    return null;
  }
  if (move.type === 'bid') return 'The bidding is over.';
  return engine.check(state, move);
}

/** Applies a move: { state, events } or { error } (never throws for an illegal move) */
export function apply(state0, move) {
  const error = check(state0, move);
  if (error) return { error };
  if (state0.phase === 'bid') return applyBid(state0, move);
  const res = engine.apply(state0, move);
  if (res.error) return res;
  const { state, events } = res;
  const seat = move.seat;
  if (move.type === 'play') {
    const cards = sortCards(move.cards);
    const combo = classify(cards);
    state.played.push(...cards);
    state.playCount[seat]++;
    const bomb = combo.type === 'bomb' || combo.type === 'rocket';
    if (bomb) state.bombs++;
    state.log.push({ seat, cards, combo, lead: state0.top === null });
    if (state.top) state.top.cards = cards;
    for (const e of events) {
      if (e.type === 'play') Object.assign(e, { cards, lead: state0.top === null, bomb, beat: state0.top ? { seat: state0.top.seat, combo: state0.top.combo } : null });
    }
  } else {
    state.log.push({ seat, pass: true });
  }
  if (state.over) finish(state, events);
  return { state, events };
}

function applyBid(state0, move) {
  const state = structuredClone(state0);
  const events = [];
  const { seat, bid } = move;
  state.bids.push({ seat, bid });
  state.log.push({ seat, bid });
  if (bid) { state.high = bid; state.highSeat = seat; }
  events.push({ type: 'bid', seat, bid });
  const n = state.bids.length;
  const twoPasses = state.high > 0 && n >= 2 && !state.bids[n - 1].bid && !state.bids[n - 2].bid;
  if (bid === 3 || twoPasses) {
    const landlord = state.highSeat;
    state.landlord = landlord;
    state.bid = state.high;
    state.hands[landlord] = state.hands[landlord].concat(state.kitty);
    state.phase = 'play';
    engine.start(state, landlord);
    // engine.start resets the play fields; keep the hand's own
    events.push({ type: 'landlord', seat: landlord, bid: state.bid, kitty: state.kitty.slice() });
    return { state, events };
  }
  if (state.high === 0 && n >= PLAYERS) {
    // Everyone passed: the cards are thrown in
    state.over = true;
    state.redeal = true;
    state.phase = 'over';
    state.turn = -1;
    events.push({ type: 'redeal' });
    return { state, events };
  }
  state.turn = nextSeat(seat);
  return { state, events };
}

/**
 * Ends the auction at once with `landlord` taking it for `bid` (lessons, tests and the tools start hands this way): the landlord's cards
 * join its hand and it leads. Changes `state` in place.
 */
export function skipAuction(state, landlord, bid = 1) {
  state.bids = [{ seat: landlord, bid }];
  state.high = bid;
  state.highSeat = landlord;
  state.landlord = landlord;
  state.bid = bid;
  state.hands[landlord] = state.hands[landlord].concat(state.kitty);
  state.phase = 'play';
  state.marker = null;
  engine.start(state, landlord);
  return state;
}

/** The doubling: 2 for each bomb or rocket, 2 more for a spring or anti-spring */
export function multiplier(state) {
  return 2 ** state.bombs * (state.spring || state.antiSpring ? 2 : 1);
}

function finish(state, events) {
  const w = state.out[0];
  const L = state.landlord;
  state.winner = w;
  state.phase = 'over';
  const peasants = [0, 1, 2].filter((s) => s !== L);
  state.spring = w === L && peasants.every((s) => state.playCount[s] === 0);
  state.antiSpring = w !== L && state.playCount[L] === 1;
  state.multiplier = multiplier(state);
  state.stake = state.bid * state.multiplier;
  state.scores = score(state);
  const over = events.find((e) => e.type === 'over');
  if (over) Object.assign(over, { winner: w, landlordWon: w === L, scores: state.scores, spring: state.spring, antiSpring: state.antiSpring, stake: state.stake, left: state.hands.map((h) => h.slice()) });
}

/** The hand's points per seat: the landlord wins (or pays) the stake from (or to) each peasant */
export function score(state) {
  if (!state.over || state.redeal) return null;
  const L = state.landlord;
  const stake = state.bid * multiplier(state);
  const sign = state.winner === L ? 1 : -1;
  return [0, 1, 2].map((s) => (s === L ? 2 * stake * sign : -stake * sign));
}

/** What a seat may see: its own hand, the others' counts, the auction, the landlord's cards once turned up, and everything played */
export function view(state, seat) {
  const shown = state.phase !== 'bid' && (state.options.reveal || seat === state.landlord);
  return {
    seat, n: state.n, options: state.options, phase: state.phase, hand: sortCards(state.hands[seat]), counts: state.hands.map((h) => h.length),
    first: state.first, bids: state.bids.map((b) => ({ ...b })), high: state.high, highSeat: state.highSeat, landlord: state.landlord, bid: state.bid,
    kitty: shown ? state.kitty.slice() : null,
    top: state.top ? { seat: state.top.seat, cards: state.top.cards.slice(), combo: state.top.combo } : null,
    turn: state.turn, leads: state.leads, passes: state.passes, last: state.last.map((x) => (Array.isArray(x) ? x.slice() : x)),
    out: state.out.slice(), over: state.over, played: state.played.slice(), playCount: state.playCount.slice(), bombs: state.bombs,
    log: state.log.slice(-90)
  };
}

/** The legal moves from a view (the same as legal(), from what the seat can see) */
export function legalFromView(v) {
  if (v.over || v.turn !== v.seat) return [];
  if (v.phase === 'bid') {
    const moves = [{ type: 'bid', seat: v.seat, bid: 0 }];
    for (let b = v.high + 1; b <= 3; b++) moves.push({ type: 'bid', seat: v.seat, bid: b });
    return moves;
  }
  return movesFor(v.hand, v.top, v.seat);
}

/** The legal play matching a selection (suits don't matter, so the selection itself if it's legal), or null */
export function playFor(state, seat, cards) {
  if (!cards.length || state.phase !== 'play') return null;
  const move = { type: 'play', seat, cards: sortCards(cards) };
  return check(state, move) ? null : move;
}

/** Why a selection can't be played now (in words), or null if it can */
export function whyNot(state, seat, cards) {
  if (!cards.length) return 'Choose some cards.';
  if (!holds(state.hands[seat], cards)) return 'Those aren’t all in your hand.';
  return check(state, { type: 'play', seat, cards });
}

/** The partner of a peasant (-1 for the landlord or before the auction ends) */
export const partnerOf = (state, seat) => (state.landlord < 0 || seat === state.landlord ? -1 : 3 - state.landlord - seat);
