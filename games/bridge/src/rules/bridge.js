// Bridge and MiniBridge as pure functions over plain state: the deal, the auction (or MiniBridge's announcements and declarer's choice),
// the play of the thirteen tricks through the shared trick engine, claims, and the view each seat may see. Runs in Node, the robots'
// worker and the page.
//
// Seats: 0 South (you), 1 West, 2 North (your partner), 3 East. Clockwise is seat + 1. Sides: seat & 1 (0 North-South, 1 East-West).
//
// Bridge: the dealer calls first; the auction (auction.js) ends in a contract or is passed out. The declarer's left-hand opponent leads,
//   then dummy (the declarer's partner) goes face up and the declarer plays both hands. Follow suit if you can; the highest trump wins
//   a trick, else the highest card of the suit led; the trick's winner leads the next.
// MiniBridge (Pagat): starting with the dealer, each player announces their high-card points (A 4, K 3, Q 2, J 1). The side with more
//   declares, by the partner with more (the first to speak if equal); 20-20 is dealt again by the same dealer. Dummy goes face up, then
//   the declarer names game or a part score, in a suit or notrumps. The declarer's left-hand opponent leads.
//
// Moves:
//   { type: 'call', seat, call }                    bridge's auction ('1C' … '7N', 'P', 'X', 'XX')
//   { type: 'announce', seat, points }              MiniBridge: your high-card points
//   { type: 'contract', seat, game, strain }        MiniBridge: the declarer names the contract
//   { type: 'play', seat, cards: [card] }           the hand whose turn it is (the declarer plays dummy's cards: seat is dummy's)
//   { type: 'claim', seat, tricks }                 the declarer takes `tricks` of those left, the defenders the rest (the controller
//                                                    checks a claim against every lie of the cards before it gets here)

import { rankOf, suitOf, packs, cardText, SUIT_NAMES } from '@card/shared/cards/ids.js';
import { shuffle, deal as dealCards } from '@card/shared/rules/deck.js';
import { trickTaking, followSuit, trickWinner } from '@card/shared/rules/tricks.js';
import {
  NT, legalCalls, callError, auctionOver, finalContract, lhoOf, partnerOf, sideOf, SEAT_NAMES, STRAIN_NAMES
} from './auction.js';
import { hcp } from './points.js';
import { miniLevel } from './scoring.js';

export const DEFAULT_OPTIONS = { mode: 'bridge', scoring: 'chicago', honours: true };
const ALL = packs(1);

export const trumpOf = (state) => (state.contract && state.contract.strain !== NT ? state.contract.strain : -1);

/** The play engine (shared tricks.js): follow suit; highest trump, else highest of the suit led */
export const engine = trickTaking({
  plays: (state, seat) => followSuit(state, seat, suitOf),
  winner: (trick, state) => trickWinner(trick, { suit: suitOf, rank: rankOf, trump: trumpOf(state) }),
  whyNot: (state) => {
    const led = suitOf(state.trick[0].cards[0]);
    return `You must follow suit: you have ${SUIT_NAMES[led]}.`;
  }
});

/**
 * A new deal. `deck` (optional) is the stacked order, top first, dealt one at a time from the dealer's left. `vul` is [ns, ew].
 */
export function create(options = {}, rng, { deck = null, dealer = 0, vul = [false, false] } = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const cards = deck ? deck.slice(0, 52) : shuffle(ALL.slice(), rng);
  const { hands } = dealCards(cards, 4, 13, lhoOf(dealer));
  const mini = o.mode === 'mini';
  return {
    mode: o.mode, options: o, dealer, vul: vul.slice(), deal: hands.map((h) => h.slice()), hands,
    phase: mini ? 'announce' : 'auction', turn: dealer, auction: [], announced: [null, null, null, null],
    contract: null, declarer: -1, dummy: -1, dummyShown: false,
    leader: -1, trick: [], tricks: [], won: [0, 0, 0, 0], over: false,
    passedOut: false, redeal: false, claimed: null
  };
}

/** Who plays a seat's cards now: the declarer plays dummy's */
export const controllerOf = (state, seat) => (state.phase === 'play' && seat === state.dummy ? state.declarer : seat);

/** Tricks taken by the declaring side */
export const declarerTricks = (state) => (state.declarer < 0 ? 0 : state.won[state.declarer] + state.won[state.dummy]);
export const tricksLeft = (state) => 13 - state.tricks.length;

/** Every legal move for the player `seat` (for the declarer on dummy's turn: dummy's cards) */
export function legal(state, seat) {
  if (state.over) return [];
  if (state.phase === 'auction') return state.turn === seat ? legalCalls(state.auction, seat).map((call) => ({ type: 'call', seat, call })) : [];
  if (state.phase === 'announce') return state.turn === seat ? [{ type: 'announce', seat, points: hcp(state.hands[seat]) }] : [];
  if (state.phase === 'choose') {
    if (seat !== state.declarer) return [];
    const out = [];
    for (const game of [false, true]) for (let strain = 0; strain < 5; strain++) out.push({ type: 'contract', seat, game, strain });
    return out;
  }
  if (state.phase === 'play') {
    if (controllerOf(state, state.turn) !== seat) return [];
    return engine.legal(state, state.turn);
  }
  return [];
}

/** Why a move can't be made, or null */
export function check(state, m) {
  if (state.over) return 'The deal is over.';
  if (m.type === 'call') {
    if (state.phase !== 'auction') return 'The auction is over.';
    if (m.seat !== state.turn) return 'It isn’t your turn to call.';
    return callError(state.auction, m.seat, m.call);
  }
  if (m.type === 'announce') {
    if (state.phase !== 'announce') return 'The points have been announced.';
    if (m.seat !== state.turn) return 'It isn’t your turn to announce.';
    if (m.points !== hcp(state.hands[m.seat])) return `Count again: an ace is 4, a king 3, a queen 2 and a jack 1. You have ${hcp(state.hands[m.seat])}.`;
    return null;
  }
  if (m.type === 'contract') {
    if (state.phase !== 'choose') return 'The contract has been named.';
    if (m.seat !== state.declarer) return 'Only the declarer names the contract.';
    if (!(m.strain >= 0 && m.strain <= 4)) return 'Name a suit or notrumps.';
    return null;
  }
  if (m.type === 'play') {
    if (state.phase !== 'play') return 'The play hasn’t started.';
    return engine.check(state, m);
  }
  if (m.type === 'claim') {
    if (state.phase !== 'play') return 'You can only claim during the play.';
    if (m.seat !== state.declarer) return 'Only the declarer claims.';
    if (!(m.tricks >= 0 && m.tricks <= tricksLeft(state))) return 'Claim a number of the tricks that are left.';
    return null;
  }
  return 'That isn’t a move in bridge.';
}

function startPlay(state, events) {
  state.phase = 'play';
  state.dummy = partnerOf(state.declarer);
  engine.start(state, lhoOf(state.declarer));
  events.push({ type: 'contract', contract: { ...state.contract }, declarer: state.declarer, dummy: state.dummy, leader: state.turn });
}

/** Starts the play in a given contract, skipping the auction (lessons): the declarer's left-hand opponent is on lead */
export function setContract(state, { level, strain, declarer, doubled = 0, game = undefined }) {
  state.contract = { level, strain, declarer, doubled };
  if (game !== undefined) state.contract.game = !!game;
  state.declarer = declarer;
  startPlay(state, []);
  if (state.mode === 'mini') state.dummyShown = true;
  return state;
}

function finish(state, events) {
  state.phase = 'done';
  state.over = true;
  state.turn = -1;
  events.push({ type: 'done', tricks: declarerTricks(state), passedOut: state.passedOut, redeal: state.redeal });
}

/** Applies a move: { state, events } or { error } */
export function apply(state0, m) {
  const error = check(state0, m);
  if (error) return { error };
  if (m.type === 'play') {
    const r = engine.apply(state0, { type: 'play', seat: m.seat, cards: m.cards.slice() });
    if (r.error) return r;
    const { state, events } = r;
    if (state.mode === 'bridge' && !state.dummyShown) {
      state.dummyShown = true;
      events.splice(1, 0, { type: 'dummy', seat: state.dummy });
    }
    if (state.over) { state.over = false; finish(state, events); }
    return { state, events };
  }
  const state = structuredClone(state0);
  const events = [];
  if (m.type === 'call') {
    state.auction.push({ seat: m.seat, call: m.call });
    events.push({ type: 'call', seat: m.seat, call: m.call });
    if (auctionOver(state.auction)) {
      state.contract = finalContract(state.auction);
      if (!state.contract) {
        state.passedOut = true;
        events.push({ type: 'passed-out' });
        finish(state, events);
      } else {
        state.declarer = state.contract.declarer;
        startPlay(state, events);
      }
    } else state.turn = lhoOf(m.seat);
    return { state, events };
  }
  if (m.type === 'announce') {
    state.announced[m.seat] = m.points;
    events.push({ type: 'announce', seat: m.seat, points: m.points });
    state.turn = lhoOf(m.seat);
    if (state.announced.every((p) => p !== null)) {
      const ns = state.announced[0] + state.announced[2], ew = state.announced[1] + state.announced[3];
      if (ns === ew) {
        state.redeal = true;
        events.push({ type: 'redeal', ns, ew });
        finish(state, events);
        return { state, events };
      }
      const side = ns > ew ? 0 : 1;
      const a = side, b = side + 2;
      // The partner with more points declares; if equal, the one who spoke first (nearer the dealer's turn)
      const order = (s) => (s - state.dealer + 4) % 4;
      const pa = state.announced[a], pb = state.announced[b];
      state.declarer = pa > pb ? a : pb > pa ? b : (order(a) < order(b) ? a : b);
      state.dummy = partnerOf(state.declarer);
      state.dummyShown = true;
      state.phase = 'choose';
      state.turn = state.declarer;
      events.push({ type: 'declarer', seat: state.declarer, dummy: state.dummy, ns, ew });
      events.push({ type: 'dummy', seat: state.dummy });
    }
    return { state, events };
  }
  if (m.type === 'contract') {
    state.contract = { level: miniLevel(m.game, m.strain), strain: m.strain, declarer: state.declarer, doubled: 0, game: !!m.game };
    startPlay(state, events);
    return { state, events };
  }
  // claim
  const left = tricksLeft(state);
  state.won[state.declarer] += m.tricks;
  state.won[lhoOf(state.declarer)] += left - m.tricks;
  state.claimed = { tricks: m.tricks, left, by: state.declarer };
  // The cards still held go back to their owners' sight only; the trick in progress is void
  for (const p of state.trick) state.hands[p.seat].push(...p.cards);
  state.trick = [];
  events.push({ type: 'claim', seat: m.seat, tricks: m.tricks, left });
  finish(state, events);
  return { state, events };
}

/** What a seat may see: its own hand, dummy once it's down, the auction or announcements, every card played */
export function view(state, seat) {
  const dummyOpen = state.dummyShown && state.dummy >= 0;
  return {
    seat, mode: state.mode, options: state.options, dealer: state.dealer, vul: state.vul.slice(), phase: state.phase, turn: state.turn,
    auction: state.auction.map((a) => ({ ...a })), announced: state.announced.slice(), contract: state.contract ? { ...state.contract } : null,
    declarer: state.declarer, dummy: state.dummy,
    hand: state.hands[seat].slice(),
    dummyHand: dummyOpen && seat !== state.dummy ? state.hands[state.dummy].slice() : null,
    trick: state.trick.map((p) => ({ seat: p.seat, cards: p.cards.slice() })),
    tricks: state.tricks.map((t) => ({ winner: t.winner, plays: t.plays.map((p) => ({ seat: p.seat, cards: p.cards.slice() })) })),
    won: state.won.slice(), leader: state.leader, counts: state.hands.map((h) => h.length), over: state.over
  };
}

/** Every card played so far, in order: [{ seat, card, trick }] */
export function playedCards(v) {
  const out = [];
  v.tricks.forEach((t, k) => t.plays.forEach((p) => out.push({ seat: p.seat, card: p.cards[0], trick: k })));
  for (const p of v.trick) out.push({ seat: p.seat, card: p.cards[0], trick: v.tricks.length });
  return out;
}

/** The same deal seen from the other chair: every seat moves two places round (you take your partner's seat) */
export function rotate(state0, k = 2) {
  const s = structuredClone(state0);
  const r = (seat) => (seat < 0 ? seat : (seat + k) % 4);
  const perm = (arr) => { const out = arr.slice(); arr.forEach((x, i) => { out[r(i)] = x; }); return out; };
  s.dealer = r(s.dealer);
  s.hands = perm(s.hands);
  s.deal = perm(s.deal);
  s.announced = perm(s.announced);
  s.won = perm(s.won);
  if (k % 2) s.vul = [s.vul[1], s.vul[0]];
  s.auction = s.auction.map((a) => ({ ...a, seat: r(a.seat) }));
  s.turn = r(s.turn);
  s.declarer = r(s.declarer);
  s.dummy = r(s.dummy);
  s.leader = r(s.leader);
  if (s.contract) s.contract.declarer = r(s.contract.declarer);
  s.trick = s.trick.map((p) => ({ ...p, seat: r(p.seat) }));
  s.tricks = s.tricks.map((t) => ({ winner: r(t.winner), plays: t.plays.map((p) => ({ ...p, seat: r(p.seat) })) }));
  if (s.claimed) s.claimed.by = r(s.claimed.by);
  return s;
}

/** 'South plays the K♠' */
export const playText = (seat, card) => `${SEAT_NAMES[seat]} plays the ${cardText(card)}`;
export { STRAIN_NAMES };
