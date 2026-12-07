// Shengji (Tractor) as pure functions over plain state: the paced deal with trumps declared during it, the kitty, and the 25 tricks.
// Runs in Node, the robots' worker and the page. Pagat's rules (pagat.com/kt5/tractor.html), with the plan's picks:
//
//   Four players, partners opposite (seats 0 and 2 against 1 and 3); play goes anticlockwise, seat + 1 next. Two packs with four jokers:
//   25 cards each, dealt one at a time from the deck, and 8 left over as the kitty.
//   The level (trump rank) is the starter's team's level. During the deal, a player may show a level card to name its suit trumps; a
//   pair of identical level cards overrules a single (anyone's), and a pair of identical jokers overrules a pair and means no trumps
//   (red jokers over black). A single never overrules a single. In the first hand, whoever declares first becomes the starter (my pick).
//   If nobody declares: in the first hand the cards are dealt again; later the kitty is turned up a card at a time and the first level
//   card names trumps (else the highest card's suit, the first of equals).
//   The starter takes the kitty, then buries 8 cards face down, and leads to the first trick.
//   Leads and follows: combos.js. A throw someone could beat is withdrawn: the smallest part someone could beat is played instead, and
//   10 points for each card taken back go from the leader's team to the other.
//   The defenders (the team that didn't start) collect the points in the tricks they win (5s, 10s and kings). If they win the last trick,
//   the kitty's points count for them too, multiplied by twice the number of cards led to that trick.
//
// Moves:
//   { type: 'deal' }                           the next card off the deck (the table's own move, seat -1)
//   { type: 'declare', seat, cards }           a level card, a pair of them, or a pair of jokers, from the cards dealt so far
//   { type: 'close' }                          the deal is over and declaring closes (the table's own move)
//   { type: 'bury', seat, cards }              the starter's 8 cards
//   { type: 'play', seat, cards }              a lead or a follow

import { packs, rankOf, suitOf, faceOf, SUITS, cardText } from '@card/shared/cards/ids.js';
import { shuffle } from '@card/shared/rules/deck.js';
import { holds, without } from '@card/shared/rules/combos.js';
import { TRUMP, classOf, keyOf, pointsIn, className, isTrump } from './cards.js';
import {
  classify, followError, throwCheck, winningPlay, pairsOf, byClass, simpleLeads, followChoices, partsOf, kindWords
} from './combos.js';

export const ALL = packs(2, { jokers: true });
export const HAND = 25;
export const KITTY = 8;
export const DEFAULT_OPTIONS = { levels: 'free', simpleA: false, short: false };

export const teamOf = (seat) => seat & 1;
export const partnerOf = (seat) => (seat + 2) % 4;
export const nextSeat = (seat) => (seat + 1) % 4;
export const ctxOf = (state) => ({ level: state.level, trump: state.trump ?? -1 });

/** Declaration strengths: a single 1, a pair 2, black jokers 3, red jokers 4 */
export function declarationOf(cards, level) {
  if (cards.length === 1) {
    const c = cards[0];
    return rankOf(c) === level ? { kind: 'single', suit: suitOf(c), strength: 1 } : null;
  }
  if (cards.length === 2 && faceOf(cards[0]) === faceOf(cards[1])) {
    const f = faceOf(cards[0]);
    if (f === 52) return { kind: 'jokers', suit: -1, strength: 3 };
    if (f === 53) return { kind: 'jokers', suit: -1, strength: 4 };
    if (f >> 2 === level) return { kind: 'pair', suit: f & 3, strength: 2 };
  }
  return null;
}

export const currentDeclaration = (state) => state.declarations[state.declarations.length - 1] ?? null;

/**
 * A new hand. options: the rules (DEFAULT_OPTIONS). ctx: { deck (stacked, top first: 100 dealt from `first`, then the kitty), first (who
 * takes the first card), level (the trump rank), starter (-1 in the first hand: whoever declares first) }.
 */
export function create(options = {}, rng, { deck = null, first = 0, level = 0, starter = -1 } = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const cards = deck ? deck.slice() : shuffle(ALL.slice(), rng);
  return {
    options: o, level, starter, firstHand: starter < 0, first, deck: cards, dealt: 0,
    hands: [[], [], [], []], kitty: cards.slice(100, 108), phase: 'deal', declarations: [], trump: null, flipped: null,
    buried: [], points: 0, penalties: [], turn: -1, leader: -1, trick: [], tricks: [], over: false, redeal: false, lastLead: 0,
    kittyBonus: 0, multiplier: 0
  };
}

/** Who gets the k-th card of the deal */
export const dealTo = (state, k) => (state.first + k) % 4;

/** Declarations seat may make now, as card sets */
export function declareOptions(state, seat) {
  if (state.phase !== 'deal' || seat < 0) return [];
  const cur = currentDeclaration(state);
  const strength = cur?.strength ?? 0;
  const hand = state.hands[seat];
  const out = [];
  const level = state.level;
  if (strength < 1) {
    const seen = new Set();
    for (const c of hand) if (rankOf(c) === level && !seen.has(suitOf(c))) { seen.add(suitOf(c)); out.push([c]); }
  }
  for (const p of pairsOf(hand)) {
    const d = declarationOf(p, level);
    if (d && d.strength > strength) out.push(p);
  }
  return out;
}

/** The starter when the deal closes: in the first hand, the first to declare */
const starterAfter = (state) => (state.starter >= 0 ? state.starter : state.declarations[0]?.seat ?? -1);

// --- the play ---

/** Every legal move for a seat now: declarations in the deal, burials (a few), plays (a spread: see followChoices) */
export function legal(state, seat) {
  if (state.over) return [];
  if (state.phase === 'deal') return declareOptions(state, seat).map((cards) => ({ type: 'declare', seat, cards }));
  if (seat !== state.turn) return [];
  if (state.phase === 'bury') return buryChoices(state.hands[seat], ctxOf(state)).map((cards) => ({ type: 'bury', seat, cards }));
  if (state.phase !== 'play') return [];
  return playChoices(state, seat).map((cards) => ({ type: 'play', seat, cards }));
}

/** Some 8-card burials: the lowest plain cards without points, then with */
export function buryChoices(hand, ctx) {
  const plain = hand.filter((c) => !isTrump(c, ctx)).sort((a, b) => pointsIn([a]) - pointsIn([b]) || keyOf(a, ctx) - keyOf(b, ctx));
  const rest = hand.filter((c) => isTrump(c, ctx)).sort((a, b) => keyOf(a, ctx) - keyOf(b, ctx));
  const all = [...plain, ...rest];
  const out = [all.slice(0, KITTY)];
  const low = hand.slice().sort((a, b) => keyOf(a, ctx) - keyOf(b, ctx)).slice(0, KITTY);
  if (!sameCards8(low, out[0])) out.push(low);
  return out;
}
const sameCards8 = (a, b) => a.length === b.length && a.every((c) => b.includes(c));

/** A spread of legal plays: leads (singles, pairs, tractors and each class's top cards as a throw) or follows */
export function playChoices(state, seat) {
  const ctx = ctxOf(state);
  const hand = state.hands[seat];
  if (state.trick.length) {
    const lead = classify(state.trick[0].cards, ctx);
    return followChoices(hand, lead, ctx, state.trick);
  }
  return simpleLeads(hand, ctx);
}

/** Why a move can't be made, or null */
export function check(state, m) {
  if (state.over) return 'The hand is over.';
  if (m.type === 'deal') return state.phase === 'deal' && state.dealt < 100 ? null : 'The deal is done.';
  if (m.type === 'close') return state.phase === 'deal' && state.dealt === 100 ? null : 'The deal isn’t over yet.';
  if (m.type === 'declare') {
    if (state.phase !== 'deal') return 'Trumps are declared during the deal.';
    if (!m.cards?.length || !holds(state.hands[m.seat], m.cards)) return 'You haven’t been dealt that.';
    const d = declarationOf(m.cards, state.level);
    if (!d) return `Show a ${levelName(state.level)}, a pair of them, or a pair of jokers.`;
    const cur = currentDeclaration(state);
    if (cur && d.strength <= cur.strength) {
      return cur.strength === 1 && d.strength === 1 ? 'A single can’t overrule a single: show a pair.' : 'That doesn’t overrule what’s been declared.';
    }
    return null;
  }
  if (m.seat !== state.turn) return 'It isn’t your turn.';
  if (m.type === 'bury') {
    if (state.phase !== 'bury') return 'Nothing to bury now.';
    if (m.cards?.length !== KITTY) return `Bury ${KITTY} cards.`;
    if (!holds(state.hands[m.seat], m.cards)) return 'Bury cards from your hand.';
    return null;
  }
  if (m.type === 'play') {
    if (state.phase !== 'play') return 'The play hasn’t started.';
    if (!m.cards?.length) return 'Pick cards to play.';
    if (!holds(state.hands[m.seat], m.cards)) return 'That isn’t in your hand.';
    const ctx = ctxOf(state);
    if (!state.trick.length) return leadError(m.cards, ctx);
    return followError(state.hands[m.seat], classify(state.trick[0].cards, ctx), m.cards, ctx);
  }
  return 'That isn’t a move in Shengji.';
}

/** Why a set of cards can't be led, or null */
export function leadError(cards, ctx) {
  const c = classify(cards, ctx);
  if (!c) return 'Pick cards to play.';
  if (c.kind === 'mixed') return 'A lead must be all one suit, or all trumps.';
  return null;
}

export const levelName = (level) => ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king', 'ace'][level];

/** Applies a move: { state, events } or { error } */
export function apply(state0, m) {
  const error = check(state0, m);
  if (error) return { error };
  const state = structuredClone(state0);
  const events = [];
  if (m.type === 'deal') {
    const k = state.dealt;
    const seat = dealTo(state, k);
    const card = state.deck[k];
    state.hands[seat].push(card);
    state.dealt++;
    events.push({ type: 'dealt', seat, card, k });
    return { state, events };
  }
  if (m.type === 'declare') {
    const d = declarationOf(m.cards, state.level);
    const over = currentDeclaration(state);
    state.declarations.push({ seat: m.seat, cards: m.cards.slice(), ...d });
    state.trump = d.suit;
    events.push({ type: 'declare', seat: m.seat, cards: m.cards.slice(), ...d, overruled: over ? { seat: over.seat, cards: over.cards } : null, first: state.starter < 0 && state.declarations.length === 1 });
    return { state, events };
  }
  if (m.type === 'close') {
    if (!state.declarations.length) {
      if (state.firstHand) {
        state.phase = 'done';
        state.redeal = true;
        state.over = true;
        events.push({ type: 'redeal' });
        return { state, events };
      }
      // The kitty turned up, a card at a time: the first level card names trumps, else the highest card (the first of equals)
      let pick = -1, best = -1;
      for (let i = 0; i < state.kitty.length; i++) {
        const c = state.kitty[i];
        if (rankOf(c) === state.level) { pick = i; break; }
        if (rankOf(c) > best) { best = rankOf(c); pick = i; }
      }
      const shown = state.kitty.slice(0, rankOf(state.kitty[pick]) === state.level ? pick + 1 : state.kitty.length);
      state.trump = suitOf(state.kitty[pick]);
      state.flipped = { cards: shown, card: state.kitty[pick] };
      events.push({ type: 'flip', cards: shown, card: state.kitty[pick], trump: state.trump });
    }
    state.starter = starterAfter(state);
    state.phase = 'bury';
    state.turn = state.starter;
    state.hands[state.starter].push(...state.kitty);
    events.push({ type: 'kitty', seat: state.starter, trump: state.trump, cards: state.kitty.slice() });
    return { state, events };
  }
  if (m.type === 'bury') {
    state.hands[m.seat] = without(state.hands[m.seat], m.cards);
    state.buried = m.cards.slice();
    state.phase = 'play';
    state.leader = m.seat;
    state.turn = m.seat;
    events.push({ type: 'buried', seat: m.seat });
    return { state, events };
  }
  // play
  const ctx = ctxOf(state);
  const seat = m.seat;
  let cards = m.cards.slice();
  const leading = !state.trick.length;
  if (leading) {
    const c = classify(cards, ctx);
    if (c.kind === 'throw') {
      const others = [1, 2, 3].map((d) => (seat + d) % 4).map((s) => ({ seat: s, hand: state.hands[s] }));
      const fail = throwCheck(cards, ctx, others);
      if (fail) {
        const back = cards.length - fail.part.cards.length;
        const penalty = 10 * back;
        // From the leader's team to the other: the defenders' tally goes up if the starter's side threw, down if a defender did
        const defender = teamOf(seat) !== teamOf(state.starter);
        state.points += defender ? -penalty : penalty;
        state.penalties.push({ seat, tried: cards.slice(), played: fail.part.cards.slice(), by: fail.by, penalty, defender });
        events.push({ type: 'throw-failed', seat, tried: cards.slice(), cards: fail.part.cards.slice(), by: fail.by, penalty, defender, points: state.points });
        cards = fail.part.cards.slice();
      }
    }
  }
  state.hands[seat] = without(state.hands[seat], cards);
  state.trick.push({ seat, cards });
  const kind = classify(cards, ctx).kind;
  events.push({ type: 'play', seat, cards, lead: leading, kind });
  if (state.trick.length < 4) {
    state.turn = nextSeat(seat);
    return { state, events };
  }
  const w = winningPlay(state.trick, ctx);
  const pts = pointsIn(state.trick.flatMap((p) => p.cards));
  const defenders = teamOf(w.seat) !== teamOf(state.starter);
  if (defenders) state.points += pts;
  state.tricks.push({ plays: state.trick, winner: w.seat, points: pts, defenders });
  events.push({ type: 'trick', winner: w.seat, plays: state.trick, number: state.tricks.length, points: pts, defenders, total: state.points });
  state.lastLead = state.trick[0].cards.length;
  state.trick = [];
  state.leader = w.seat;
  state.turn = w.seat;
  if (state.hands.every((h) => !h.length)) {
    const kittyPoints = pointsIn(state.buried);
    let bonus = 0, multiplier = 0;
    if (defenders) {
      multiplier = 2 * state.lastLead;
      bonus = kittyPoints * multiplier;
      state.points += bonus;
    }
    state.kittyBonus = bonus;
    state.multiplier = multiplier;
    state.phase = 'done';
    state.over = true;
    state.turn = -1;
    events.push({ type: 'over', points: state.points, kitty: state.buried.slice(), kittyPoints, multiplier, bonus, lastWinner: w.seat });
  }
  return { state, events };
}

/** What a seat may see: its own hand, the counts, declarations shown, every card played; the starter also knows the kitty it buried */
export function view(state, seat) {
  const mine = seat === state.starter && state.phase !== 'deal';
  return {
    seat, options: state.options, level: state.level, trump: state.trump, starter: state.starter, firstHand: state.firstHand,
    phase: state.phase, dealt: state.dealt, turn: state.turn, leader: state.leader,
    hand: state.hands[seat].slice(), counts: state.hands.map((h) => h.length),
    declarations: state.declarations.map((d) => ({ ...d, cards: d.cards.slice() })),
    flipped: state.flipped ? { ...state.flipped, cards: state.flipped.cards.slice() } : null,
    kitty: mine ? state.kitty.slice() : null, buried: mine ? state.buried.slice() : null,
    trick: state.trick.map((p) => ({ seat: p.seat, cards: p.cards.slice() })),
    tricks: state.tricks.map((t) => ({ winner: t.winner, points: t.points, defenders: t.defenders, plays: t.plays.map((p) => ({ seat: p.seat, cards: p.cards.slice() })) })),
    points: state.points, penalties: state.penalties.map((p) => ({ ...p })), over: state.over
  };
}

/** The hand's result: the defenders' points (with the kitty bonus) */
export function score(state) {
  if (!state.over || state.redeal) return null;
  return { points: state.points, starter: state.starter, level: state.level, kittyBonus: state.kittyBonus, multiplier: state.multiplier };
}

/**
 * Starts a hand part-way for a lesson or a test: the play (or the burial) with these hands, trumps and starter. spec: { hands, level,
 * trump, starter, leader, kitty (the buried 8, or the kitty to pick up when phase is 'bury'), points, phase ('play' | 'bury'), tricks }
 */
export function setup(options, spec) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const phase = spec.phase ?? 'play';
  const s = {
    options: o, level: spec.level ?? 0, starter: spec.starter ?? 0, firstHand: false, first: spec.starter ?? 0, deck: [], dealt: 100,
    hands: spec.hands.map((h) => h.slice()), kitty: (spec.kitty ?? []).slice(), phase, declarations: (spec.declarations ?? []).map((d) => ({ ...d })),
    trump: spec.trump ?? -1, flipped: null, buried: phase === 'play' ? (spec.kitty ?? []).slice() : [], points: spec.points ?? 0, penalties: [],
    turn: phase === 'bury' ? spec.starter ?? 0 : spec.leader ?? spec.starter ?? 0, leader: spec.leader ?? spec.starter ?? 0, trick: [],
    tricks: (spec.tricks ?? []).map((t) => ({ ...t })), over: false, redeal: false, lastLead: 0, kittyBonus: 0, multiplier: 0
  };
  if (phase === 'bury') s.hands[s.starter].push(...s.kitty);
  return s;
}

/** The text of a declaration: '♥ (a single 2)', 'no trumps (black jokers)' */
export function declarationText(d, level) {
  if (d.kind === 'jokers') return `no trumps (${d.strength === 4 ? 'red' : 'black'} jokers)`;
  return `${SUITS[d.suit]} (${d.kind === 'pair' ? 'a pair of' : 'a'} ${levelName(level)}${d.kind === 'pair' ? 's' : ''})`;
}

/** 'Rivet’s throw of ♠ A K-K' etc., for Why? and the log */
export function playWords(cards, ctx) {
  const c = classify(cards, ctx);
  return c ? `${kindWords(c).replace(/^a /, '')}` : '';
}

export { classify, byClass, partsOf, cardText, className, TRUMP, classOf, keyOf };
