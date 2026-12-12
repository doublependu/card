// A card room as its log builds it: who sits where, who deals, the hand's public record, and the match's score. Every page applies every
// op through this, in the log's order, and gets the same state. The cards themselves aren't here: the dealing page rules on each move with
// the game's rules over the full state (referee.js), logs the ruling's public part, and seals each page what it may see. An op that
// doesn't hold up (the wrong player, a stale move, a shown card that doesn't open its commitment) is ignored by every page alike. Pure,
// so the tests run it in Node.
//
// Ops ({ t, … }; `pid` and `ts` come from the log entry: the sender's player id and the server's time):
//   seat { seat, name }          take an empty seat (or one a robot holds: you take over from its next turn). A table screen that sits
//                                stops being the table
//   leave { seat }               your own seat; a robot plays it to the end of the hand
//   go / stop                    deal hands (Deal, when everyone's in), or stop after this one: a player's or the table screen's
//   screen / screen { off }      this page is the table: it deals and takes no seat
//   dealer / dealer { off }      Deal from my page (a seated player or the table screen), or stop
//   start { no, commits }        the sender deals hand `no`: one commitment per card in play (the match says which seat deals at the table)
//   move { no, k, seat, m }      a seat's owner on its turn (k: the rulings so far, so a stale move is ignored), or the hand's dealing
//                                page for a robot, or for a player whose clock ran out or who is away ("Robot playing for Ada"). In an
//                                open phase (the ruling said open: Shengji's deal, when anyone may declare trumps) any seat's owner may
//                                move, and the dealing page for a seat nobody owns or for the table itself (seat -1: closing the deal)
//   rule { no, k, seat, ev, shown, turn, over, scores, result, open }
//                                the dealing page's ruling on the move before: the public events, every card it shows with its deck
//                                place and salt (each must open its commitment), the seat to move next, and at the end the scores
//                                (and the game's own record of the hand, if it keeps one: ROOM.result); open: an open phase follows.
//                                The deal's ruling's server time is the hand's dealTs (a paced deal runs from it on the room's clock)
//   refuse { no, k, seat, why }  the dealing page refused a move (a page that was behind)
//   ready { no, seat }           after hand `no`, the seat's owner pressed Next hand
//   void { no }                  anyone, once the hand has waited VOID_MS on a dealing page that went quiet (a move to rule on, a robot's
//                                turn, the deal), or a turn has gone VOID_MS past its clock; the hand is dealt again with the same number
//   new                          a new match, once one is over (the scores start again)

import { opens } from './commit.js';
import { newMatch, addHand } from '../rules/match.js';

export const VOID_MS = 30000;
export const READY_MS = 20000;
export const BETWEEN_MS = 1500;
/** The first turn's clock starts this much after the deal is logged: every page is drawing the shuffle and the deal */
export const START_GRACE = 6000;
export const SECONDS = [0, 20, 30, 60];

/** A room's settings: the game's own rules, its number of seats, the time to act (0: off), robots in empty seats, and hints */
export function sanitize(x = {}, game = { seats: { min: 2, max: 4 } }) {
  const n = Math.round(Number(x.players));
  const players = Number.isFinite(n) ? Math.min(game.seats.max, Math.max(game.seats.min, n)) : Math.min(game.seats.max, Math.max(game.seats.min, 4));
  return {
    players,
    seconds: SECONDS.includes(Number(x.seconds)) ? Number(x.seconds) : 30,
    robots: x.robots !== false,
    hints: x.hints !== false,
    rules: x.rules && typeof x.rules === 'object' ? JSON.parse(JSON.stringify(x.rules)) : {}
  };
}

/**
 * The match a room plays: the game's own (`game.newMatch(settings)`, `game.addHand(match, scores, result)`, where result is the hand's
 * own record from `game.result(state)` if the game gives one), else rules/match.js's, first to the
 * rules' target with the deal going round
 */
export const matchFor = (s, game) => game?.newMatch?.(s) ?? newMatch({ players: s.players, target: Number(s.rules.target) || null, dealer: s.players - 1 });
const addTo = (m, scores, game, result) => (game?.addHand ? game.addHand(m, scores, result) : addHand(m, { scores }));

export function createNet(settings = {}, game) {
  const s = sanitize(settings, game);
  return { v: 1, settings: s, owners: {}, names: {}, screen: null, dealer: null, running: false, hand: null, match: matchFor(s, game), lastTs: 0, seq: 0 };
}

export const seatOf = (net, pid) => {
  for (const [seat, p] of Object.entries(net.owners)) if (p === pid) return Number(seat);
  return -1;
};
export const live = (net) => !!net.hand && !net.hand.over && !net.hand.voided;

/** Whether the hand in play waits on its dealing page: the deal, a move to rule on, or a seat it plays (a robot's, or a player's for them) */
export function waitingOnDealer(net) {
  const h = net.hand;
  if (!live(net)) return false;
  return h.k === 0 || !!h.pending || !!h.open || (h.turn >= 0 && (net.owners[h.turn] === undefined || !!h.auto?.[h.turn]));
}

/** The seats the next hand waits on after the last ended: owners not yet ready (and here, when `present`, a set of player ids, is given) */
export function waitingFor(net, present = null) {
  const h = net.hand;
  if (!h || (!h.over && !h.voided) || net.match.over) return [];
  const ready = new Set(h.ready ?? []);
  return Object.entries(net.owners).map(([s, pid]) => [Number(s), pid]).filter(([s, pid]) => !ready.has(s) && (!present || present.has(pid))).map(([s]) => s);
}

/** The server time from which the next hand may be dealt */
export function nextHandAt(net, present = null) {
  const h = net.hand;
  if (!h) return 0;
  if (h.voided) return h.endTs + BETWEEN_MS;
  if (!h.over) return Infinity;
  if (!waitingFor(net, present).length) return Math.max(h.endTs + BETWEEN_MS, (h.readyTs ?? 0) + 600);
  return h.endTs + READY_MS;
}

/**
 * Whether a hand can be dealt: someone pressed Deal, and robots fill the empty seats (someone sits, or a table screen watches), or else
 * every seat has a player
 */
export function canDeal(net) {
  if (net.match.over || !net.running) return false;
  const filled = Object.keys(net.owners).length;
  return net.settings.robots ? filled >= 1 || !!net.screen : filled === net.settings.players;
}

const clean = (name) => String(name ?? 'Player').replace(/[^\p{L}\p{N} .\-_']/gu, '').slice(0, 16) || 'Player';

/** → { net, error }. `entry`: { pid, ts }. The net passed in is never changed. */
export function netApply(prev, op, entry, { count = 52, game = null } = {}) {
  const fail = (error) => ({ net: prev, error });
  if (!op || typeof op !== 'object' || typeof op.t !== 'string') return fail('bad op');
  const { pid, ts } = entry;
  const net = { ...prev, owners: { ...prev.owners }, names: { ...prev.names }, hand: prev.hand ? { ...prev.hand } : null, match: prev.match };
  const h = net.hand;
  const n = net.settings.players;
  const mine = (seat) => Number.isInteger(seat) && net.owners[seat] === pid;
  const isDealer = () => !!h && h.dealerPid === pid;
  const sameHand = () => live(net) && op.no === h.no;
  const seatOk = (seat) => Number.isInteger(seat) && seat >= 0 && seat < n;

  switch (op.t) {
    case 'seat': {
      if (!seatOk(op.seat)) return fail('no such seat');
      if (net.owners[op.seat] !== undefined) return fail('taken');
      if (seatOf(net, pid) >= 0) return fail('already seated');
      net.owners[op.seat] = pid;
      net.names[op.seat] = clean(op.name);
      if (net.screen === pid) net.screen = null;
      if (h?.auto) h.auto = { ...h.auto, [op.seat]: false };
      break;
    }
    case 'leave':
      if (!mine(op.seat)) return fail('not yours');
      delete net.owners[op.seat];
      delete net.names[op.seat];
      if (net.dealer === pid) net.dealer = null;
      break;
    case 'go':
    case 'stop':
      if (seatOf(net, pid) < 0 && net.screen !== pid) return fail('only players start and stop the game');
      net.running = op.t === 'go';
      break;
    case 'screen':
      if (op.off) {
        if (net.screen !== pid) return fail('not the table');
        net.screen = null;
      } else {
        if (seatOf(net, pid) >= 0) return fail('leave your seat first');
        net.screen = pid;
      }
      break;
    case 'dealer':
      if (op.off) {
        if (net.dealer !== pid) return fail('not dealing');
        net.dealer = null;
      } else {
        if (seatOf(net, pid) < 0 && net.screen !== pid) return fail('only players and the table deal');
        net.dealer = pid;
      }
      break;
    case 'start': {
      if (live(net)) return fail('a hand is on');
      if (net.match.over) return fail('the match is over');
      if (op.no !== nextNo(prev)) return fail('wrong hand');
      if (!Array.isArray(op.commits) || op.commits.length !== count || !op.commits.every((c) => typeof c === 'string' && /^[0-9a-f]{32}$/.test(c))) return fail('bad commitments');
      net.hand = {
        no: op.no, dealerPid: pid, commits: op.commits.slice(), seat: net.match.dealer, k: 0, turn: -1, turnTs: ts + START_GRACE, lastTs: ts,
        pending: null, over: false, voided: false, scores: null, ready: [], auto: {}, refused: null
      };
      break;
    }
    case 'move': {
      if (!sameHand()) return fail('not this hand');
      if (op.k !== h.k || h.pending) return fail('stale');
      if (h.open) {
        // An open phase: any seat's owner; the dealing page for a seat nobody owns, or for the table (-1)
        const table = op.seat === -1;
        if (!table && !seatOk(op.seat)) return fail('no such seat');
        if (table ? !isDealer() : !mine(op.seat) && !(isDealer() && net.owners[op.seat] === undefined)) return fail('not your seat');
        if (!op.m || typeof op.m !== 'object') return fail('bad move');
        h.pending = { seat: op.seat, m: { ...op.m, seat: op.seat }, auto: false, ts };
        h.lastTs = ts;
        break;
      }
      if (!seatOk(op.seat) || op.seat !== h.turn) return fail('not their turn');
      const owner = net.owners[op.seat];
      const byDealer = isDealer() && owner !== pid;
      if (!mine(op.seat) && !byDealer) return fail('not your seat');
      if (!op.m || typeof op.m !== 'object') return fail('bad move');
      h.pending = { seat: op.seat, m: { ...op.m, seat: op.seat }, auto: byDealer && owner !== undefined, ts };
      h.lastTs = ts;
      if (mine(op.seat) && h.auto?.[op.seat]) h.auto = { ...h.auto, [op.seat]: false };
      if (byDealer && owner !== undefined) h.auto = { ...h.auto, [op.seat]: true };
      break;
    }
    case 'rule': {
      if (!sameHand() || !isDealer()) return fail('not the dealing page');
      if (op.k !== h.k + 1) return fail('out of order');
      if (op.k > 1 && !h.pending) return fail('no move to rule on');
      const shown = Array.isArray(op.shown) ? op.shown : [];
      if (!shown.every((x) => Array.isArray(x) && opens(h.commits, x[0], x[1], x[2]))) return fail('a card doesn’t match the deal');
      h.k = op.k;
      h.pending = null;
      h.refused = null;
      h.turn = Number.isInteger(op.turn) ? op.turn : -1;
      // The deal's ruling (k 1) keeps the clock's grace for the shuffle and the deal
      h.turnTs = op.k === 1 ? Math.max(ts, h.turnTs) : ts;
      h.lastTs = ts;
      if (op.k === 1) h.dealTs = ts;
      if (op.open === true && !op.over) h.open = true;
      else if (h.open) delete h.open;
      if (op.over) {
        h.over = true;
        h.endTs = ts;
        h.turn = -1;
        const width = prev.match.totals.length;
        const scores = Array.isArray(op.scores) && op.scores.length === width && op.scores.every((x) => Number.isFinite(x)) ? op.scores.slice() : Array(width).fill(0);
        h.scores = scores;
        // The game's own record of the hand (ROOM.result), plain data, for a match that needs more than the scores (bridge's contract)
        const result = op.result && typeof op.result === 'object' ? JSON.parse(JSON.stringify(op.result)) : null;
        net.match = addTo(structuredClone(prev.match), scores, game, result);
      }
      break;
    }
    case 'refuse':
      if (!sameHand() || !isDealer() || !h.pending || op.k !== h.k) return fail('nothing to refuse');
      h.refused = { seat: h.pending.seat, why: String(op.why ?? '').slice(0, 120) };
      h.pending = null;
      h.lastTs = ts;
      break;
    case 'ready':
      if (!mine(op.seat)) return fail('not yours');
      if (!h || (!h.over && !h.voided) || op.no !== h.no) return fail('not now');
      if (h.ready.includes(op.seat)) return fail('already ready');
      h.ready = [...h.ready, op.seat];
      h.readyTs = ts;
      break;
    case 'void': {
      if (!sameHand()) return fail('not this hand');
      const quiet = waitingOnDealer(prev) && ts >= h.lastTs + VOID_MS;
      const clock = net.settings.seconds > 0 && h.turn >= 0 && ts >= h.turnTs + net.settings.seconds * 1000 + VOID_MS;
      if (!quiet && !clock) return fail('too early');
      h.voided = true;
      h.endTs = ts;
      h.turn = -1;
      h.pending = null;
      // The match's count stays: the hand is dealt again
      break;
    }
    case 'new':
      if (!net.match.over) return fail('the match isn’t over');
      if (seatOf(net, pid) < 0 && net.screen !== pid) return fail('only players start a match');
      net.match = { ...matchFor(net.settings, game), dealer: prev.match.dealer };
      net.matches = (prev.matches ?? 1) + 1; // the room's match count, from 1
      net.hand = null;
      break;
    default:
      return fail('unknown op');
  }
  net.lastTs = ts;
  net.seq = prev.seq + 1;
  return { net, error: null };
}

/** The hand number the next deal takes: the last again if it was voided */
export function nextNo(net) {
  return net.hand?.voided ? net.hand.no : net.match.hands.length + 1;
}
