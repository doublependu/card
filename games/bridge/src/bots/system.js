// Robot Standard: the robots' bidding system, a compact Standard American as one table of rules. Each rule says when it applies (the
// auction so far, as seen by the bidder), the call or calls it makes, what it shows (points, suit lengths, shape) and what it means in
// words. The same table does three jobs:
//   choose(hand, auction, seat)    the robots' bids: the first rule that applies whose conditions the hand meets
//   explain(auction, i)            what call i meant (hints, the auction grid, Why?)
//   infer(auction)                 what each player has shown so far (the robots read each other's bids, and narrow the deals they
//                                  imagine for the card play)
// Five-card majors, 1NT 15-17, strong 2♣, weak twos, Stayman and Jacoby transfers, Jacoby 2NT, Blackwood, simple overcalls, takeout
// and negative doubles. Past the first rounds a captain's rule places the contract from the points and fits shown.
// Pure: runs in the worker, the page and Node.

import { rankOf, suitOf } from '@card/shared/cards/ids.js';
import {
  isBid, levelOf, strainOf, bidRank, makeBid, lastBid, legalCalls, sideOf, callText, STRAIN_SYMBOLS, STRAIN_NAMES, NT, doubledState
} from '../rules/auction.js';
import { hcp as countHcp, lengths, isBalanced } from '../rules/points.js';

const S = STRAIN_SYMBOLS;
const MAJORS = [2, 3], MINORS = [0, 1];
const isMajor = (s) => s === 2 || s === 3;

// --- the hand (private) ---

/** What a robot sees in its hand: points, lengths, shape, suit quality, stoppers, aces and kings */
export function evaluate(hand, { noise = 0 } = {}) {
  const len = lengths(hand);
  const hcp = countHcp(hand) + noise;
  const suit = (s) => hand.filter((c) => suitOf(c) === s).map(rankOf).sort((a, b) => b - a);
  const honours = [0, 1, 2, 3].map((s) => suit(s).filter((r) => r >= 8).length);
  const top3 = [0, 1, 2, 3].map((s) => suit(s).filter((r) => r >= 10).length);
  const stop = [0, 1, 2, 3].map((s) => {
    const r = suit(s);
    return r.includes(12) || (r.includes(11) && len[s] >= 2) || (r.includes(10) && len[s] >= 3) || (r.includes(9) && len[s] >= 4);
  });
  const good = [0, 1, 2, 3].map((s) => top3[s] >= 2 || honours[s] >= 3);
  const lengthPts = len.reduce((a, l) => a + Math.max(0, l - 4), 0);
  const aces = hand.filter((c) => rankOf(c) === 12).length;
  const kings = hand.filter((c) => rankOf(c) === 11).length;
  const sorted = len.slice().sort((a, b) => b - a);
  return { hand, hcp, len, bal: isBalanced(len), honours, top3, stop, good, tp: hcp + lengthPts, aces, kings, rule20: hcp + sorted[0] + sorted[1] >= 20 };
}

/** Support points for a fit: points plus shortness (void 5, singleton 3, doubleton 1) with four trumps, half that with three */
export function supportPoints(h, trump) {
  const n = h.len[trump];
  if (n < 3) return h.hcp;
  let extra = 0;
  for (let s = 0; s < 4; s++) if (s !== trump) extra += h.len[s] === 0 ? 5 : h.len[s] === 1 ? 3 : h.len[s] === 2 ? 1 : 0;
  return h.hcp + (n >= 4 ? extra : Math.floor(extra / 2));
}

// --- the auction (public) ---

/** The auction as `seat` sees it before calling */
export function situation(auction, seat) {
  const me = seat, pard = (seat + 2) % 4, lho = (seat + 1) % 4, rho = (seat + 3) % 4;
  const bids = auction.filter((x) => isBid(x.call));
  const opener = bids.length ? bids[0].seat : -1;
  const callsBy = (s) => auction.filter((x) => x.seat === s).map((x) => x.call);
  const bidsBy = (s) => bids.filter((x) => x.seat === s).map((x) => x.call);
  const ourSide = sideOf(me);
  const oppCalls = auction.filter((x) => sideOf(x.seat) !== ourSide && x.call !== 'P');
  const lastCall = auction.length ? auction[auction.length - 1] : null;
  // Our side's calls other than passes, in order: '1N 2C 2H'
  const ours = auction.filter((x) => sideOf(x.seat) === ourSide && x.call !== 'P').map((x) => x.call);
  return {
    auction, me, pard, lho, rho, opener, openCall: opener >= 0 ? bids[0].call : null,
    mine: callsBy(me), pards: callsBy(pard), myBids: bidsBy(me), pardBids: bidsBy(pard),
    oppBids: bids.filter((x) => sideOf(x.seat) !== ourSide), oppCalls,
    last: lastBid(auction), lastCall, rhoCall: lastCall && lastCall.seat === rho ? lastCall.call : null,
    round: callsBy(me).length, ours: ours.join(' '), oursList: ours,
    weOpened: opener >= 0 && sideOf(opener) === ourSide, theyOpened: opener >= 0 && sideOf(opener) !== ourSide,
    quiet: oppCalls.length === 0, open: bids.length === 0 && !auction.some((x) => x.call !== 'P'),
    legal: legalCalls(auction, me), doubled: doubledState(auction)
  };
}

// Small helpers for the rules
const suitBid = (c) => isBid(c) && strainOf(c) < 4;
const strainBid = (c, s) => isBid(c) && strainOf(c) === s;
const pardOpened = (a) => a.opener === a.pard;
const iOpened = (a) => a.opener === a.me;
const firstCall = (a) => a.myBids.length === 0 && !a.mine.includes('X');
const openedSuit = (a) => strainOf(a.openCall);
const cheapest = (a, s) => {
  const from = a.last ? bidRank(a.last.call) + 1 : 0;
  for (let i = from; i < 35; i++) if (i % 5 === s) return makeBid(Math.floor(i / 5) + 1, s);
  return null;
};
const jumpOf = (a, call) => (a.last ? levelOf(call) - levelOf(cheapest(a, strainOf(call)) ?? call) : 0);
/** Suits the opponents have bid */
const theirSuits = (a) => [...new Set(a.oppBids.map((x) => strainOf(x.call)).filter((s) => s < 4))];
const range = (lo, hi) => [lo, hi];

/** A rule: see the comment at the top */
function rule(r) { return { force: null, ...r }; }

// --- the table ---
// Each rule: id, when(a), calls(a) → [call] (candidates; the legal ones are tried), hcp: [lo, hi] or (a, call) → [lo, hi],
// len(a, call) → { suit: [lo, hi] }, bal (true: balanced), need(h, a, call) (a private extra test), pick(h, a, call) (preference among
// candidates), text(a, call), force ('round' | 'game'), tp (use total points with length for the range).

const RULES = [
  // ===== Opening the bidding =====
  rule({ id: 'open-2c', when: (a) => a.open, calls: () => ['2C'], hcp: range(22, 40), force: 'game', text: () => 'Strong and artificial: 22 or more points. Partner must answer.' }),
  rule({ id: 'open-2n', when: (a) => a.open, calls: () => ['2N'], hcp: range(20, 21), bal: true, text: () => '20-21 points, balanced.' }),
  rule({ id: 'open-1n', when: (a) => a.open, calls: () => ['1N'], hcp: range(15, 17), bal: true, text: () => '15-17 points, balanced.' }),
  rule({
    id: 'open-1m', when: (a) => a.open, calls: () => ['1S', '1H'], hcp: range(11, 21), len: (a, c) => ({ [strainOf(c)]: [5, 13] }),
    need: (h) => h.hcp >= 12 || h.rule20, pick: (h, a, c) => h.len[strainOf(c)] * 10 + strainOf(c),
    text: (a, c) => `An opening hand, 12-21 points, with five or more ${STRAIN_NAMES[strainOf(c)]}.`
  }),
  rule({
    id: 'open-1d', when: (a) => a.open, calls: () => ['1D'], hcp: range(11, 21), len: () => ({ 1: [3, 13], 2: [0, 4], 3: [0, 4] }),
    need: (h) => (h.hcp >= 12 || h.rule20) && (h.len[1] > h.len[0] || (h.len[1] === h.len[0] && h.len[1] >= 4)),
    text: () => 'An opening hand, 12-21 points, with no five-card major: three or more diamonds (usually four).'
  }),
  rule({
    id: 'open-1c', when: (a) => a.open, calls: () => ['1C'], hcp: range(11, 21), len: () => ({ 0: [3, 13], 2: [0, 4], 3: [0, 4] }),
    need: (h) => h.hcp >= 12 || h.rule20,
    text: () => 'An opening hand, 12-21 points, with no five-card major: three or more clubs.'
  }),
  rule({
    id: 'open-weak2', when: (a) => a.open, calls: () => ['2S', '2H', '2D'], hcp: range(5, 10), len: (a, c) => ({ [strainOf(c)]: [6, 6] }),
    need: (h, a, c) => h.good[strainOf(c)], pick: (h, a, c) => strainOf(c),
    text: (a, c) => `A weak two: 5-10 points and a good six-card ${STRAIN_NAMES[strainOf(c)].slice(0, -1)} suit.`
  }),
  rule({
    id: 'open-pre3', when: (a) => a.open, calls: () => ['3S', '3H', '3D', '3C'], hcp: range(5, 10), len: (a, c) => ({ [strainOf(c)]: [7, 13] }),
    need: (h, a, c) => h.honours[strainOf(c)] >= 2, pick: (h, a, c) => h.len[strainOf(c)] * 10 + strainOf(c),
    text: (a, c) => `A pre-empt: a weak hand with seven or more ${STRAIN_NAMES[strainOf(c)]}, to make the auction hard for the opponents.`
  }),
  rule({ id: 'open-pass', when: (a) => a.open, calls: () => ['P'], hcp: range(0, 12), text: () => 'Not enough to open: fewer than 12 points.' }),

  // ===== After 1NT: Stayman and transfers =====
  rule({ id: 'nt-xfer-h', when: (a) => pardOpened(a) && a.ours === '1N' && a.quiet && firstCall(a), calls: () => ['2D'], hcp: range(0, 40), len: () => ({ 2: [5, 13] }), need: (h) => h.len[2] >= h.len[3] && !(h.len[2] === 5 && h.len[3] === 5), force: 'round', text: () => 'A transfer: five or more hearts. Partner must bid 2♥.' }),
  rule({ id: 'nt-xfer-s', when: (a) => pardOpened(a) && a.ours === '1N' && a.quiet && firstCall(a), calls: () => ['2H'], hcp: range(0, 40), len: () => ({ 3: [5, 13] }), force: 'round', text: () => 'A transfer: five or more spades. Partner must bid 2♠.' }),
  rule({ id: 'nt-stayman', when: (a) => pardOpened(a) && a.ours === '1N' && a.quiet && firstCall(a), calls: () => ['2C'], hcp: range(8, 40), need: (h) => h.len[2] === 4 || h.len[3] === 4, force: 'round', text: () => 'Stayman: 8 or more points and a four-card major. Asks partner for one.' }),
  rule({ id: 'nt-2n', when: (a) => pardOpened(a) && a.ours === '1N' && a.quiet && firstCall(a), calls: () => ['2N'], hcp: range(8, 9), len: () => ({ 2: [0, 3], 3: [0, 3] }), text: () => '8-9 points and no four-card major: invites 3NT.' }),
  rule({ id: 'nt-3n', when: (a) => pardOpened(a) && a.ours === '1N' && a.quiet && firstCall(a), calls: () => ['3N'], hcp: range(10, 15), len: () => ({ 2: [0, 3], 3: [0, 3] }), text: () => '10-15 points, no four-card major: enough for game.' }),
  rule({ id: 'nt-4n', when: (a) => pardOpened(a) && a.ours === '1N' && a.quiet && firstCall(a), calls: () => ['4N'], hcp: range(16, 17), bal: true, text: () => '16-17 points, balanced: invites 6NT (not Blackwood).' }),
  rule({ id: 'nt-6n', when: (a) => pardOpened(a) && a.ours === '1N' && a.quiet && firstCall(a), calls: () => ['6N'], hcp: range(18, 19), bal: true, text: () => '18-19 points: a small slam in notrumps.' }),
  rule({ id: 'nt-pass', when: (a) => pardOpened(a) && a.ours === '1N' && a.quiet && firstCall(a), calls: () => ['P'], hcp: range(0, 7), text: () => 'Fewer than 8 points: 1NT is high enough.' }),
  // Opener answers
  rule({ id: 'stay-2h', when: (a) => iOpened(a) && a.ours === '1N 2C' && a.quiet, calls: () => ['2H'], hcp: range(15, 17), len: () => ({ 2: [4, 5] }), text: () => 'Answering Stayman: four hearts (maybe four spades too).' }),
  rule({ id: 'stay-2s', when: (a) => iOpened(a) && a.ours === '1N 2C' && a.quiet, calls: () => ['2S'], hcp: range(15, 17), len: () => ({ 3: [4, 5], 2: [0, 3] }), text: () => 'Answering Stayman: four spades, not four hearts.' }),
  rule({ id: 'stay-2d', when: (a) => iOpened(a) && a.ours === '1N 2C' && a.quiet, calls: () => ['2D'], hcp: range(15, 17), len: () => ({ 2: [0, 3], 3: [0, 3] }), text: () => 'Answering Stayman: no four-card major.' }),
  rule({ id: 'xfer-super-h', when: (a) => iOpened(a) && a.ours === '1N 2D' && a.quiet, calls: () => ['3H'], hcp: range(17, 17), len: () => ({ 2: [4, 5] }), text: () => 'A super-accept: a maximum 1NT with four hearts.' }),
  rule({ id: 'xfer-done-h', when: (a) => iOpened(a) && a.ours === '1N 2D' && a.quiet, calls: () => ['2H'], hcp: range(15, 17), text: () => 'Completing the transfer, as asked: says nothing about hearts.' }),
  rule({ id: 'xfer-super-s', when: (a) => iOpened(a) && a.ours === '1N 2H' && a.quiet, calls: () => ['3S'], hcp: range(17, 17), len: () => ({ 3: [4, 5] }), text: () => 'A super-accept: a maximum 1NT with four spades.' }),
  rule({ id: 'xfer-done-s', when: (a) => iOpened(a) && a.ours === '1N 2H' && a.quiet, calls: () => ['2S'], hcp: range(15, 17), text: () => 'Completing the transfer, as asked: says nothing about spades.' }),
  // Responder's second call
  rule({
    id: 'stay-fit', when: (a) => pardOpened(a) && ['1N 2C 2H', '1N 2C 2S'].includes(a.ours) && a.quiet, calls: (a) => [`3${a.ours.slice(-1)}`, `4${a.ours.slice(-1)}`],
    len: (a, c) => ({ [strainOf(c)]: [4, 5] }), hcp: (a, c) => (levelOf(c) === 3 ? [8, 9] : [10, 15]),
    text: (a, c) => (levelOf(c) === 3 ? `A fit, four ${STRAIN_NAMES[strainOf(c)]}, and 8-9 points: invites game.` : `A fit, four ${STRAIN_NAMES[strainOf(c)]}, and enough for game.`)
  }),
  rule({
    id: 'stay-nofit', when: (a) => pardOpened(a) && ['1N 2C 2D', '1N 2C 2H', '1N 2C 2S'].includes(a.ours) && a.quiet, calls: () => ['2N', '3N'],
    hcp: (a, c) => (c === '2N' ? [8, 9] : [10, 15]), text: (a, c) => (c === '2N' ? 'No fit: 8-9 points, invites 3NT.' : 'No fit: enough for game in notrumps.')
  }),
  rule({
    id: 'xfer-next', when: (a) => pardOpened(a) && ['1N 2D 2H', '1N 2H 2S'].includes(a.ours) && a.quiet,
    calls: (a) => { const m = a.ours.endsWith('2H') ? 'H' : 'S'; return ['P', '2N', `3${m}`, '3N', `4${m}`]; },
    len: (a, c) => { const m = a.ours.endsWith('2H') ? 2 : 3; return c === '2N' || c === '3N' ? { [m]: [5, 5] } : levelOf(c) >= 3 && strainOf(c) === m ? { [m]: [6, 13] } : { [m]: [5, 13] }; },
    hcp: (a, c) => (c === 'P' ? [0, 7] : c === '2N' || levelOf(c) === 3 && c !== '3N' ? [8, 9] : [10, 15]),
    pick: (h, a, c) => -bidRank(isBid(c) ? c : '1C'),
    text: (a, c) => {
      const m = a.ours.endsWith('2H') ? 'hearts' : 'spades';
      return c === 'P' ? `A weak hand with ${m}: play here.` : c === '2N' ? `Exactly five ${m}, 8-9 points: invites game.`
        : c === '3N' ? `Exactly five ${m} and game values: partner chooses 3NT or four of the major.` : levelOf(c) === 3 ? `Six or more ${m}, 8-9 points: invites game.` : `Six or more ${m} and game values.`;
    }
  }),
  // Opener's third call after an invitation or a choice
  rule({
    id: 'nt-accept', when: (a) => iOpened(a) && a.quiet && /^1N( 2C 2[DHS])? 2N$|^1N 2C 2[HS] 3[HS]$|^1N 2[DH] 2[HS] (2N|3N|3[HS])$|^1N 4N$/.test(a.ours),
    calls: (a) => {
      const last = a.oursList[a.oursList.length - 1];
      if (a.ours === '1N 4N') return ['6N', 'P'];
      const xfer = /^1N 2[DH]/.test(a.ours) ? (a.ours.startsWith('1N 2D') ? 'H' : 'S') : null;
      if (last === '3N') return [`4${xfer}`, 'P'];
      if (last === '2N') return xfer ? [`4${xfer}`, '3N', `3${xfer}`, 'P'] : ['3N', 'P'];
      return [`4${last[1]}`, 'P'];
    },
    hcp: (a, c) => (c === 'P' || (levelOf(c) === 3 && c !== '3N') ? [15, 16] : [16, 17]),
    need: (h, a, c) => {
      const xfer = /^1N 2[DH]/.test(a.ours) ? (a.ours.startsWith('1N 2D') ? 2 : 3) : -1;
      const last = a.oursList[a.oursList.length - 1];
      if (c === 'P') return true;
      if (a.ours === '1N 4N') return h.hcp >= 17;
      if (xfer >= 0 && last === '3N') return h.len[xfer] >= 3;
      if (xfer >= 0 && last === '2N') {
        if (strainOf(c) === xfer) return h.len[xfer] >= 3 && (levelOf(c) === 4 ? h.hcp >= 16 : h.hcp <= 15);
        return h.len[xfer] <= 2 && h.hcp >= 16;
      }
      return h.hcp >= 16;
    },
    text: (a, c) => (c === 'P' ? 'A minimum: declines the invitation.' : levelOf(c) === 6 ? 'A maximum: accepts the slam try.' : 'Accepts: bids game.')
  }),

  // ===== After 2NT =====
  rule({ id: '2n-xfer-h', when: (a) => pardOpened(a) && a.ours === '2N' && a.quiet && firstCall(a), calls: () => ['3D'], hcp: range(0, 40), len: () => ({ 2: [5, 13] }), need: (h) => h.len[2] >= h.len[3], force: 'round', text: () => 'A transfer: five or more hearts. Partner bids 3♥.' }),
  rule({ id: '2n-xfer-s', when: (a) => pardOpened(a) && a.ours === '2N' && a.quiet && firstCall(a), calls: () => ['3H'], hcp: range(0, 40), len: () => ({ 3: [5, 13] }), force: 'round', text: () => 'A transfer: five or more spades. Partner bids 3♠.' }),
  rule({ id: '2n-stayman', when: (a) => pardOpened(a) && a.ours === '2N' && a.quiet && firstCall(a), calls: () => ['3C'], hcp: range(4, 40), need: (h) => h.len[2] === 4 || h.len[3] === 4, force: 'round', text: () => 'Stayman: a four-card major and enough for game.' }),
  rule({ id: '2n-3n', when: (a) => pardOpened(a) && a.ours === '2N' && a.quiet && firstCall(a), calls: () => ['3N'], hcp: range(4, 10), text: () => 'Enough for game opposite 20-21.' }),
  rule({ id: '2n-4n', when: (a) => pardOpened(a) && a.ours === '2N' && a.quiet && firstCall(a), calls: () => ['4N'], hcp: range(11, 12), bal: true, text: () => '11-12 points: invites 6NT (not Blackwood).' }),
  rule({ id: '2n-pass', when: (a) => pardOpened(a) && a.ours === '2N' && a.quiet && firstCall(a), calls: () => ['P'], hcp: range(0, 3), text: () => 'Too weak for game even opposite 20-21.' }),
  rule({ id: '2n-stay-ans', when: (a) => iOpened(a) && a.ours === '2N 3C' && a.quiet, calls: () => ['3H', '3S', '3D'], hcp: range(20, 21),
    need: (h, a, c) => (c === '3H' ? h.len[2] >= 4 : c === '3S' ? h.len[3] >= 4 && h.len[2] < 4 : h.len[2] < 4 && h.len[3] < 4), len: (a, c) => (c === '3D' ? { 2: [0, 3], 3: [0, 3] } : { [strainOf(c)]: [4, 5] }),
    text: (a, c) => (c === '3D' ? 'Answering Stayman: no four-card major.' : `Answering Stayman: four ${STRAIN_NAMES[strainOf(c)]}.`) }),
  rule({ id: '2n-xfer-done', when: (a) => iOpened(a) && ['2N 3D', '2N 3H'].includes(a.ours) && a.quiet, calls: (a) => [a.ours === '2N 3D' ? '3H' : '3S'], hcp: range(20, 21), text: () => 'Completing the transfer.' }),

  // ===== After a strong 2♣ =====
  rule({ id: '2c-pos', when: (a) => pardOpened(a) && a.ours === '2C' && a.quiet && firstCall(a), calls: () => ['2H', '2S', '3C', '3D'], hcp: range(8, 40), len: (a, c) => ({ [strainOf(c)]: [5, 13] }), need: (h, a, c) => h.good[strainOf(c)], pick: (h, a, c) => h.len[strainOf(c)] * 10 + strainOf(c), force: 'game', text: (a, c) => `A positive answer: 8 or more points and a good five-card ${STRAIN_NAMES[strainOf(c)].slice(0, -1)} suit.` }),
  rule({ id: '2c-2n', when: (a) => pardOpened(a) && a.ours === '2C' && a.quiet && firstCall(a), calls: () => ['2N'], hcp: range(8, 40), bal: true, force: 'game', text: () => 'A positive answer: 8 or more points, balanced.' }),
  rule({ id: '2c-wait', when: (a) => pardOpened(a) && a.ours === '2C' && a.quiet && firstCall(a), calls: () => ['2D'], hcp: range(0, 40), force: 'round', text: () => 'Waiting: says nothing yet about the hand (often weak). Partner describes theirs.' }),
  rule({ id: '2c-rebid-nt', when: (a) => iOpened(a) && a.ours === '2C 2D' && a.quiet, calls: () => ['2N', '3N'], hcp: (a, c) => (c === '2N' ? [22, 24] : [25, 28]), bal: true, text: (a, c) => (c === '2N' ? '22-24 points, balanced.' : '25-28 points, balanced.') }),
  rule({ id: '2c-rebid-suit', when: (a) => iOpened(a) && a.ours === '2C 2D' && a.quiet, calls: () => ['2S', '2H', '3C', '3D'], hcp: range(22, 40), len: (a, c) => ({ [strainOf(c)]: [5, 13] }), pick: (h, a, c) => h.len[strainOf(c)] * 10 + strainOf(c), force: 'game', text: (a, c) => `22 or more points with five or more ${STRAIN_NAMES[strainOf(c)]}: forcing to game.` }),
  rule({ id: '2c-2n-next', when: (a) => pardOpened(a) && a.ours === '2C 2D 2N' && a.quiet, calls: () => ['3H', '3D', '3C', '3N', 'P'],
    hcp: (a, c) => (c === 'P' ? [0, 2] : [3, 40]), need: (h, a, c) => (c === '3D' ? h.len[2] >= 5 : c === '3H' ? h.len[3] >= 5 : c === '3C' ? h.len[2] === 4 || h.len[3] === 4 : true),
    len: (a, c) => (c === '3D' ? { 2: [5, 13] } : c === '3H' ? { 3: [5, 13] } : {}), pick: (h, a, c) => -bidRank(isBid(c) ? c : '7N'),
    text: (a, c) => (c === 'P' ? 'Very weak: 2NT is enough.' : c === '3N' ? 'Enough for game.' : c === '3C' ? 'Stayman: asks for a four-card major.' : `A transfer: five or more ${c === '3D' ? 'hearts' : 'spades'}.`) }),

  // ===== Responding to one of a suit =====
  rule({
    id: 'resp-jacoby', when: (a) => pardOpened(a) && /^1[HS]$/.test(a.ours) && a.quiet && firstCall(a), calls: () => ['2N'], hcp: range(13, 40),
    len: (a) => ({ [openedSuit(a)]: [4, 13] }), force: 'game', text: (a) => `Jacoby 2NT: four or more ${STRAIN_NAMES[openedSuit(a)]} and 13 or more points, forcing to game.`
  }),
  rule({
    id: 'resp-raise4', when: (a) => pardOpened(a) && /^1[HS]$/.test(a.ours) && firstCall(a) && a.lastCall?.call !== 'X' && (!a.last || levelOf(a.last.call) <= 3), calls: (a) => [`4${a.openCall[1]}`],
    hcp: range(0, 9), len: (a) => ({ [openedSuit(a)]: [5, 13] }), need: (h, a) => h.len.some((l, s) => s !== openedSuit(a) && l <= 1),
    text: (a) => `Five or more ${STRAIN_NAMES[openedSuit(a)]} and a weak hand with shape: bids game to shut the opponents out.`
  }),
  rule({
    id: 'resp-limit', when: (a) => pardOpened(a) && /^1[CDHS]$/.test(a.ours) && firstCall(a) && (!a.last || bidRank(a.last.call) < bidRank(`3${a.openCall[1]}`)), calls: (a) => [`3${a.openCall[1]}`],
    hcp: range(10, 12), len: (a) => ({ [openedSuit(a)]: isMajor(openedSuit(a)) ? [3, 13] : [5, 13] }),
    need: (h, a) => { const s = openedSuit(a); const sp = supportPoints(h, s); return sp >= 10 && sp <= 12 && (isMajor(s) ? h.len[s] >= 4 || (h.len[s] === 3 && h.hcp >= 10) : !h.len.some((l, x) => isMajor(x) && l >= 4)); },
    text: (a) => `A limit raise: support for ${STRAIN_NAMES[openedSuit(a)]} and 10-12 points. Invites game.`
  }),
  rule({
    id: 'resp-raise', when: (a) => pardOpened(a) && /^1[CDHS]$/.test(a.ours) && firstCall(a) && (!a.last || bidRank(a.last.call) < bidRank(`2${a.openCall[1]}`)), calls: (a) => [`2${a.openCall[1]}`],
    hcp: range(5, 10), len: (a) => ({ [openedSuit(a)]: isMajor(openedSuit(a)) ? [3, 13] : [4, 13] }),
    need: (h, a) => { const s = openedSuit(a); const sp = supportPoints(h, s); return sp >= 6 && sp <= 10 && (isMajor(s) || (h.len[s] >= (s === 0 ? 5 : 4) && !h.len.some((l, x) => isMajor(x) && l >= 4))); },
    text: (a) => `A simple raise: support for ${STRAIN_NAMES[openedSuit(a)]} and 6-10 points.`
  }),
  rule({
    id: 'resp-negx', when: (a) => pardOpened(a) && firstCall(a) && a.oppBids.length === 1 && suitBid(a.rhoCall ?? '') && levelOf(a.rhoCall) <= 2 && /^1[CDHS]$/.test(a.openCall), calls: () => ['X'],
    hcp: (a) => (levelOf(a.rhoCall) === 1 ? [7, 40] : [8, 40]),
    len: (a) => { const unbid = MAJORS.filter((s) => s !== openedSuit(a) && s !== strainOf(a.rhoCall)); return Object.fromEntries(unbid.map((s) => [s, [4, 13]])); },
    need: (h, a) => MAJORS.some((s) => s !== openedSuit(a) && s !== strainOf(a.rhoCall)),
    text: (a) => `A negative double: not for penalties. Shows 7 or more points and four cards in the unbid major${MAJORS.filter((s) => s !== openedSuit(a) && s !== strainOf(a.rhoCall)).length > 1 ? 's' : ''}.`
  }),
  rule({
    id: 'resp-xx', when: (a) => pardOpened(a) && firstCall(a) && a.rhoCall === 'X' && /^1[CDHS]$/.test(a.openCall), calls: () => ['XX'], hcp: range(10, 40),
    text: () => 'A redouble: 10 or more points. Our side has the balance of power.'
  }),
  rule({
    id: 'resp-new1', when: (a) => pardOpened(a) && /^1[CDH]$/.test(a.openCall) && firstCall(a) && (!a.last || levelOf(a.last.call) === 1),
    calls: (a) => ['1D', '1H', '1S'].filter((c) => strainOf(c) > openedSuit(a) && !theirSuits(a).includes(strainOf(c))), hcp: range(6, 40), len: (a, c) => ({ [strainOf(c)]: [4, 13] }), force: 'round',
    pick: (h, a, c) => { const s = strainOf(c); const l = h.len[s]; return l >= 5 ? 100 + l * 10 + s : (isMajor(s) ? 50 : 0) - s; },
    text: (a, c) => `A new suit: four or more ${STRAIN_NAMES[strainOf(c)]} and 6 or more points. Partner must bid again.`
  }),
  rule({
    id: 'resp-1n', when: (a) => pardOpened(a) && /^1[CDHS]$/.test(a.openCall) && firstCall(a) && (!a.last || levelOf(a.last.call) === 1), calls: () => ['1N'], hcp: range(6, 10),
    need: (h, a) => { const s = openedSuit(a); return !(isMajor(s) && h.len[s] >= 3) && theirSuits(a).every((t) => h.stop[t]); },
    text: (a) => `6-10 points, no fit for ${STRAIN_NAMES[openedSuit(a)]}${a.quiet ? '' : ' and a stopper in their suit'}, nothing better to bid.`
  }),
  rule({
    id: 'resp-2n', when: (a) => pardOpened(a) && /^1[CD]$/.test(a.ours) && a.quiet && firstCall(a), calls: () => ['2N'], hcp: range(11, 12), bal: true, len: () => ({ 2: [0, 3], 3: [0, 3] }),
    text: () => '11-12 points, balanced, no four-card major: invites 3NT.'
  }),
  rule({
    id: 'resp-3n', when: (a) => pardOpened(a) && /^1[CD]$/.test(a.ours) && a.quiet && firstCall(a), calls: () => ['3N'], hcp: range(13, 15), bal: true, len: () => ({ 2: [0, 3], 3: [0, 3] }),
    text: () => '13-15 points, balanced, no four-card major: game in notrumps.'
  }),
  rule({
    id: 'resp-new2', when: (a) => pardOpened(a) && /^1[CDHS]$/.test(a.openCall) && firstCall(a) && (!a.last || levelOf(a.last.call) <= 2),
    calls: (a) => ['2C', '2D', '2H', '2S', '3C', '3D', '3H'].filter((c) => strainOf(c) !== openedSuit(a) && !theirSuits(a).includes(strainOf(c)) && (strainOf(c) < openedSuit(a) || levelOf(c) >= 2) && jumpOf(a, c) === 0),
    hcp: (a, c) => (levelOf(c) >= 3 ? [11, 40] : [10, 40]), len: (a, c) => ({ [strainOf(c)]: [isMajor(strainOf(c)) && strainOf(c) < 3 && openedSuit(a) === 3 ? 5 : 4, 13] }), force: 'round',
    pick: (h, a, c) => h.len[strainOf(c)] * 10 - strainOf(c),
    text: (a, c) => `A new suit at the ${levelOf(c)} level: 10 or more points and ${isMajor(strainOf(c)) ? 'five' : 'four'} or more ${STRAIN_NAMES[strainOf(c)]}. Forcing.`
  }),
  rule({
    id: 'resp-pass', when: (a) => pardOpened(a) && /^1[CDHS]$/.test(a.openCall) && firstCall(a), calls: () => ['P'], hcp: range(0, 7),
    text: () => 'Too weak to answer: fewer than 6 points (or nothing useful to say over the interference).'
  }),
  // Answering a weak two or a pre-empt
  rule({
    id: 'weak-raise', when: (a) => pardOpened(a) && /^[23][DHS]$/.test(a.openCall) && a.oursList.length === 1 && firstCall(a), calls: (a) => [`4${a.openCall[1]}`, `3${a.openCall[1]}`].filter((c) => !(c[0] === '4' && strainOf(c) < 2) && bidRank(c) > bidRank(a.openCall)),
    len: (a) => ({ [openedSuit(a)]: [2, 13] }), hcp: (a, c) => (levelOf(c) === 4 ? [15, 40] : [0, 14]),
    need: (h, a, c) => (levelOf(c) === 4 ? h.len[openedSuit(a)] >= 2 && h.hcp + h.len[openedSuit(a)] >= 18 : h.len[openedSuit(a)] >= 3 && h.hcp <= 13 && !a.quiet || h.len[openedSuit(a)] >= 4 && h.hcp <= 13),
    text: (a, c) => (levelOf(c) === 4 ? 'Support and enough for game opposite a weak hand.' : 'Support: raises to make it harder for the opponents (not invitational).')
  }),
  rule({ id: 'weak-3n', when: (a) => pardOpened(a) && /^[23][DHS]$/.test(a.openCall) && a.oursList.length === 1 && firstCall(a), calls: () => ['3N'], hcp: range(16, 40), need: (h) => h.stop.filter(Boolean).length >= 3, text: () => 'Enough for game, with the other suits stopped.' }),
  rule({ id: 'weak-pass', when: (a) => pardOpened(a) && /^[23][CDHS]$/.test(a.openCall) && a.oursList.length === 1 && firstCall(a), calls: () => ['P'], hcp: range(0, 15), text: () => 'No game opposite a weak hand.' }),

  // ===== Opener's rebid =====
  rule({
    id: 'reb-jacoby', when: (a) => iOpened(a) && /^1[HS] 2N$/.test(a.ours) && a.quiet, calls: (a) => [`4${a.openCall[1]}`, `3${a.openCall[1]}`],
    hcp: (a, c) => (levelOf(c) === 4 ? [11, 14] : [15, 21]), text: (a, c) => (levelOf(c) === 4 ? 'A minimum opening: game, no slam interest.' : '15 or more points: interested in a slam.')
  }),
  rule({
    id: 'reb-after-raise', when: (a) => iOpened(a) && /^1([HS]) 2\1$/.test(a.ours) && a.quiet, calls: (a) => [`4${a.openCall[1]}`, `3${a.openCall[1]}`, 'P'],
    hcp: (a, c) => (c === 'P' ? [11, 15] : levelOf(c) === 3 ? [16, 17] : [18, 21]), tp: true,
    text: (a, c) => (c === 'P' ? 'A minimum: no game opposite a simple raise.' : levelOf(c) === 3 ? '16-17 points: invites game.' : '18 or more: game.')
  }),
  rule({
    id: 'reb-after-limit', when: (a) => iOpened(a) && /^1([CDHS]) 3\1$/.test(a.ours) && a.quiet, calls: (a) => (isMajor(openedSuit(a)) ? [`4${a.openCall[1]}`, 'P'] : ['3N', 'P']),
    hcp: (a, c) => (c === 'P' ? [11, 13] : [14, 21]), tp: true, text: (a, c) => (c === 'P' ? 'A minimum: declines the invitation.' : 'Accepts the invitation: game.')
  }),
  rule({
    id: 'reb-raise', when: (a) => iOpened(a) && a.oursList.length === 2 && /^1[CDH] 1[DHS]$/.test(a.ours) && a.myBids.length === 1, calls: (a) => { const s = a.oursList[1][1]; return [`4${s}`, `3${s}`, `2${s}`]; },
    len: (a) => ({ [strainOf(a.oursList[1])]: [4, 13] }), hcp: (a, c) => (levelOf(c) === 2 ? [11, 15] : levelOf(c) === 3 ? [16, 18] : [19, 21]), tp: true,
    pick: (h, a, c) => -levelOf(c),
    text: (a, c) => `Four-card support for ${STRAIN_NAMES[strainOf(c)]} and ${levelOf(c) === 2 ? 'a minimum, 12-15' : levelOf(c) === 3 ? '16-18 points: invites game' : '19-21 points: game'}.`
  }),
  rule({
    id: 'reb-new1', when: (a) => iOpened(a) && a.oursList.length === 2 && /^1[CDH] 1[DH]$/.test(a.ours) && a.myBids.length === 1 && (!a.last || levelOf(a.last.call) === 1),
    calls: (a) => ['1H', '1S'].filter((c) => strainOf(c) > strainOf(a.oursList[1]) && !theirSuits(a).includes(strainOf(c))), hcp: range(11, 18), len: (a, c) => ({ [strainOf(c)]: [4, 4] }),
    text: (a, c) => `A second suit: four ${STRAIN_NAMES[strainOf(c)]}, 12-18 points.`
  }),
  rule({
    id: 'reb-1n', when: (a) => iOpened(a) && a.oursList.length === 2 && /^1[CDH] 1[DHS]$/.test(a.ours) && a.myBids.length === 1 && (!a.last || levelOf(a.last.call) === 1), calls: () => ['1N'], hcp: range(12, 14), bal: true,
    text: () => '12-14 points, balanced: the minimum balanced opening.'
  }),
  rule({
    id: 'reb-own', when: (a) => iOpened(a) && a.oursList.length === 2 && /^1[CDHS] (1[DHSN]|2[CDH])$/.test(a.ours) && a.myBids.length === 1 && a.oursList[1][1] !== a.openCall[1],
    calls: (a) => [`2${a.openCall[1]}`, `3${a.openCall[1]}`].filter((c) => bidRank(c) > bidRank(a.last.call)), len: (a) => ({ [openedSuit(a)]: [6, 13] }),
    hcp: (a, c) => (jumpOf(a, c) ? [16, 18] : [11, 15]), tp: false, pick: (h, a, c) => -levelOf(c),
    need: (h, a, c) => (jumpOf(a, c) ? h.hcp >= 16 : h.hcp <= 15 || a.oursList[1].startsWith('2')),
    text: (a, c) => `Six or more ${STRAIN_NAMES[openedSuit(a)]}${jumpOf(a, c) ? ' and 16-18 points: invites game' : ', a minimum opening'}.`
  }),
  rule({
    id: 'reb-new2', when: (a) => iOpened(a) && a.oursList.length === 2 && /^1[CDHS] (1[DHSN]|2[CDH])$/.test(a.ours) && a.myBids.length === 1,
    calls: (a) => ['2C', '2D', '2H', '2S'].filter((c) => strainOf(c) !== openedSuit(a) && strainOf(c) !== strainOf(a.oursList[1]) && !theirSuits(a).includes(strainOf(c)) && bidRank(c) > bidRank(a.last.call)),
    len: (a, c) => ({ [strainOf(c)]: [4, 13] }), hcp: (a, c) => (strainOf(c) > openedSuit(a) ? [17, 21] : [11, 18]),
    pick: (h, a, c) => h.len[strainOf(c)] * 10 - strainOf(c),
    text: (a, c) => (strainOf(c) > openedSuit(a) ? `A reverse: 17 or more points, four or more ${STRAIN_NAMES[strainOf(c)]}, and longer ${STRAIN_NAMES[openedSuit(a)]}. Forcing.` : `A second suit: four or more ${STRAIN_NAMES[strainOf(c)]}.`),
    force: 'round'
  }),
  rule({
    id: 'reb-raise2', when: (a) => iOpened(a) && a.oursList.length === 2 && /^1[CDHS] 2[CDH]$/.test(a.ours) && a.myBids.length === 1, calls: (a) => [`3${a.oursList[1][1]}`],
    len: (a) => ({ [strainOf(a.oursList[1])]: [isMajor(strainOf(a.oursList[1])) ? 3 : 4, 13] }), hcp: range(11, 21), text: (a, c) => `Support for partner's ${STRAIN_NAMES[strainOf(c)]}.`
  }),
  rule({
    id: 'reb-2n', when: (a) => iOpened(a) && a.oursList.length === 2 && /^1[CDHS] (1[DHS]|2[CDH])$/.test(a.ours) && a.myBids.length === 1, calls: () => ['2N'],
    hcp: (a) => (a.oursList[1][0] === '1' ? [18, 19] : [12, 14]), bal: true, need: (h, a) => theirSuits(a).every((t) => h.stop[t]),
    text: (a) => (a.oursList[1][0] === '1' ? '18-19 points, balanced: invites 3NT.' : 'A balanced minimum, with the other suits stopped.')
  }),
  rule({
    id: 'reb-pass-1n', when: (a) => iOpened(a) && a.oursList.length === 2 && /^1[CDHS] 1N$/.test(a.ours) && a.quiet, calls: () => ['P'], hcp: range(11, 15),
    text: () => 'A minimum with nothing more to show: 1NT is fine.'
  }),

  // ===== Overcalls and doubles when they open =====
  rule({
    id: 'ovc-1n', when: (a) => a.theyOpened && a.myBids.length === 0 && a.pardBids.length === 0 && !a.pards.includes('X') && !a.mine.includes('X') && a.last && levelOf(a.last.call) === 1 && a.oppBids.length === 1,
    calls: () => ['1N'], hcp: range(15, 18), bal: true, need: (h, a) => theirSuits(a).every((t) => h.stop[t]),
    text: () => 'A notrump overcall: 15-18 points, balanced, with their suit stopped.'
  }),
  rule({
    id: 'ovc-x', when: (a) => a.theyOpened && a.myBids.length === 0 && a.pardBids.length === 0 && !a.pards.includes('X') && !a.mine.includes('X') && a.last && levelOf(a.last.call) <= 3 && suitBid(a.last.call) && sideOf(a.last.seat) !== sideOf(a.me),
    calls: () => ['X'], hcp: range(12, 40),
    // Short in their suit with the others covered (a good five-card major overcalls instead), or any very strong hand
    need: (h, a) => {
      const t = theirSuits(a);
      if (h.hcp >= 17) return true;
      if (MAJORS.some((s) => !t.includes(s) && h.len[s] >= 5 && h.good[s])) return false;
      return t.every((s) => h.len[s] <= 2) && [0, 1, 2, 3].filter((s) => !t.includes(s)).every((s) => h.len[s] >= 3);
    },
    text: (a) => `A takeout double: an opening hand, short in ${theirSuits(a).map((s) => STRAIN_NAMES[s]).join(' and ')}, asking partner to bid one of the other suits.`
  }),
  rule({
    id: 'ovc-suit', when: (a) => a.theyOpened && a.myBids.length === 0 && a.pardBids.length === 0 && !a.pards.includes('X') && !a.mine.includes('X') && a.last && levelOf(a.last.call) <= 2 && sideOf(a.last.seat) !== sideOf(a.me),
    calls: (a) => [0, 1, 2, 3].filter((s) => !theirSuits(a).includes(s)).map((s) => cheapest(a, s)).filter((c) => c && levelOf(c) <= 2),
    hcp: (a, c) => (levelOf(c) === 1 ? [8, 16] : [11, 16]), len: (a, c) => ({ [strainOf(c)]: [5, 13] }), need: (h, a, c) => h.good[strainOf(c)] || (levelOf(c) === 1 && h.hcp >= 10),
    pick: (h, a, c) => h.len[strainOf(c)] * 10 + strainOf(c),
    text: (a, c) => `An overcall: ${levelOf(c) === 1 ? '8-16' : '11-16'} points and a good five-card or longer ${STRAIN_NAMES[strainOf(c)].slice(0, -1)} suit.`
  }),
  rule({
    id: 'ovc-weak', when: (a) => a.theyOpened && a.myBids.length === 0 && a.pardBids.length === 0 && !a.pards.includes('X') && a.oppBids.length === 1 && levelOf(a.last.call) === 1 && a.rhoCall === a.last.call,
    calls: (a) => [0, 1, 2, 3].filter((s) => !theirSuits(a).includes(s)).map((s) => cheapest(a, s)).filter(Boolean).map((c) => makeBid(levelOf(c) + 1, strainOf(c))).filter((c) => levelOf(c) <= 3),
    hcp: range(6, 10), len: (a, c) => ({ [strainOf(c)]: [6, 13] }), need: (h, a, c) => h.good[strainOf(c)],
    text: (a, c) => `A weak jump overcall: 6-10 points and a good six-card ${STRAIN_NAMES[strainOf(c)].slice(0, -1)} suit, to get in the opponents' way.`
  }),
  // Advancing partner's takeout double
  rule({
    id: 'adv-x', when: (a) => a.theyOpened && a.pards.includes('X') && a.myBids.length === 0 && a.pardBids.length === 0 && a.lastCall && a.lastCall.call === 'P' && a.auction[a.auction.length - 2]?.call === 'X',
    calls: (a) => {
      const t = theirSuits(a);
      const out = [];
      for (const s of [3, 2, 1, 0]) if (!t.includes(s)) { const c = cheapest(a, s); if (c) { out.push(c); out.push(makeBid(levelOf(c) + 1, s)); } }
      out.push(cheapest(a, NT), '3N');
      return out.filter((c) => c && levelOf(c) <= 4);
    },
    hcp: (a, c) => (strainOf(c) === NT ? (c === '3N' ? [13, 40] : levelOf(c) === 1 ? [6, 10] : [11, 12]) : jumpOf(a, c) ? [9, 12] : [0, 8]),
    len: (a, c) => (strainOf(c) === NT ? {} : { [strainOf(c)]: [4, 13] }),
    need: (h, a, c) => (strainOf(c) === NT ? theirSuits(a).every((t) => h.stop[t]) && h.len.every((l, s) => theirSuits(a).includes(s) || l <= 4) : true),
    pick: (h, a, c) => (strainOf(c) === NT ? 5 : h.len[strainOf(c)] * 10 + (isMajor(strainOf(c)) ? 6 : 0)),
    text: (a, c) => (strainOf(c) === NT ? 'Answering the double: a notrump hand with their suit stopped.' : `Answering the double: four or more ${STRAIN_NAMES[strainOf(c)]}${jumpOf(a, c) ? ', 9-12 points' : ', 0-8 points'}.`)
  }),
  // Advancing partner's overcall
  rule({
    id: 'adv-raise', when: (a) => a.theyOpened && a.pardBids.length === 1 && a.myBids.length === 0 && !a.mine.includes('X') && suitBid(a.pardBids[0]),
    calls: (a) => { const s = strainOf(a.pardBids[0]); const c = cheapest(a, s); return c ? [c, makeBid(Math.min(7, levelOf(c) + 1), s), ...(isMajor(s) ? [`4${a.pardBids[0][1]}`] : [])] : []; },
    len: (a) => ({ [strainOf(a.pardBids[0])]: [3, 13] }), hcp: (a, c) => (levelOf(c) >= 4 ? [13, 40] : jumpOf(a, c) ? [10, 12] : [7, 10]),
    need: (h, a, c) => { const s = strainOf(a.pardBids[0]); const sp = supportPoints(h, s); return levelOf(c) >= 4 ? sp >= 13 : jumpOf(a, c) ? sp >= 10 && sp <= 12 : sp >= 7 && sp <= 10; },
    text: (a, c) => `Support for partner's ${STRAIN_NAMES[strainOf(c)]} and ${levelOf(c) >= 4 ? 'enough for game' : jumpOf(a, c) ? '10-12 points' : '7-10 points'}.`
  }),
  rule({
    id: 'adv-nt', when: (a) => a.theyOpened && a.pardBids.length === 1 && a.myBids.length === 0 && !a.mine.includes('X') && suitBid(a.pardBids[0]), calls: (a) => [cheapest(a, NT)].filter((c) => c && levelOf(c) <= 2),
    hcp: range(8, 12), need: (h, a) => theirSuits(a).every((t) => h.stop[t]) && h.len[strainOf(a.pardBids[0])] <= 2, text: () => '8-12 points, no fit, with their suit stopped.'
  }),

  // ===== Slam: Blackwood =====
  rule({
    id: 'bw-answer', when: (a) => a.pardBids.length && a.pardBids[a.pardBids.length - 1] === '4N' && a.lastCall?.seat === a.rho && a.lastCall.call === 'P' && isBlackwood(a, a.pard),
    calls: () => ['5C', '5D', '5H', '5S'], hcp: range(0, 40), need: (h, a, c) => [h.aces % 4 === 0 ? 0 : -1, h.aces === 1 ? 1 : -1, h.aces === 2 ? 2 : -1, h.aces === 3 ? 3 : -1].includes(strainOf(c)),
    text: (a, c) => ['Answering Blackwood: no aces (or all four).', 'Answering Blackwood: one ace.', 'Answering Blackwood: two aces.', 'Answering Blackwood: three aces.'][strainOf(c)]
  }),
  rule({
    id: 'bw-kings', when: (a) => a.pardBids.length && a.pardBids[a.pardBids.length - 1] === '5N' && a.lastCall?.call === 'P' && a.myBids.length && /^5[CDHS]$/.test(a.myBids[a.myBids.length - 1]) && a.pardBids.includes('4N'),
    calls: () => ['6C', '6D', '6H', '6S'], hcp: range(0, 40), need: (h, a, c) => strainOf(c) === h.kings % 4,
    text: (a, c) => ['Answering 5NT: no kings (or four).', 'Answering 5NT: one king.', 'Answering 5NT: two kings.', 'Answering 5NT: three kings.'][strainOf(c)]
  }),

  // ===== The captain: place the contract from what's been shown =====
  rule({ id: 'captain', when: () => true, calls: (a) => a.legal, hcp: range(0, 40), captain: true, text: (a, c) => naturalText(a, c) })
];

/** Is 4NT by `seat` Blackwood? Yes once the side has bid a suit, unless partner's last bid was notrumps (then it invites 6NT) */
function isBlackwood(a, seat) {
  const side = sideOf(seat);
  const ourBids = a.auction.filter((x) => sideOf(x.seat) === side && isBid(x.call));
  const i = ourBids.findIndex((x) => x.call === '4N' && x.seat === seat);
  const before = ourBids.slice(0, i);
  if (!before.length) return false;
  const prev = before[before.length - 1];
  if (strainOf(prev.call) === NT) return false;
  return before.some((x) => strainOf(x.call) < 4);
}

function naturalText(a, c) {
  if (c === 'P') return 'Nothing more to say.';
  if (c === 'X') return a.last && levelOf(a.last.call) >= 2 ? 'For penalties: expects to beat their contract.' : 'A double.';
  if (c === 'XX') return 'Confident the contract makes.';
  const s = strainOf(c);
  const ourSuits = a.auction.filter((x) => sideOf(x.seat) === sideOf(a.me) && suitBid(x.call)).map((x) => strainOf(x.call));
  if (s === NT) return levelOf(c) >= 3 ? 'Game (or more) in notrumps.' : 'A notrump bid: balanced, the other suits covered.';
  if (a.pardBids.some((b) => strainOf(b) === s)) return `Support for partner's ${STRAIN_NAMES[s]}${levelOf(c) >= gameLevel(s) ? ': game' : ''}.`;
  if (ourSuits.includes(s)) return `More ${STRAIN_NAMES[s]}: a long suit.`;
  return `Natural: length in ${STRAIN_NAMES[s]}.`;
}

const gameLevel = (s) => (s === NT ? 3 : isMajor(s) ? 4 : 5);

// --- what a call shows ---

function rangeOf(r, a, call) {
  const v = typeof r.hcp === 'function' ? r.hcp(a, call) : r.hcp;
  return v ?? [0, 40];
}

/** Does hand h (evaluated) meet rule r for `call`? */
function fits(h, r, a, call, slack = 0) {
  if (r.captain) return true;
  const [lo, hi] = rangeOf(r, a, call);
  const pts = r.tp ? h.tp : h.hcp;
  if (pts < lo - slack || pts > hi + slack) return false;
  if (r.bal === true && !h.bal) return false;
  const len = r.len ? r.len(a, call) : {};
  for (const [s, [l, u]] of Object.entries(len)) if (h.len[s] < l || h.len[s] > u) return false;
  if (r.need && !r.need(h, a, call)) return false;
  return true;
}

/** The rule that explains `call` by `seat` after `auction` (the first that applies and can make it) */
export function ruleFor(auction, seat, call) {
  const a = situation(auction, seat);
  for (const r of RULES) {
    if (r.captain) break;
    if (!r.when(a)) continue;
    const cands = r.calls(a);
    if (cands.includes(call)) return { r, a };
  }
  return { r: RULES[RULES.length - 1], a };
}

/** What call i of the auction meant: { text, shows: { hcp, len, bal }, rule } */
export function explain(auction, i) {
  const { seat, call } = auction[i];
  const prefix = auction.slice(0, i);
  const { r, a } = ruleFor(prefix, seat, call);
  if (r.captain) return { rule: 'natural', text: naturalText(a, call), shows: naturalShows(a, call) };
  const len = r.len ? r.len(a, call) : {};
  return { rule: r.id, text: r.text(a, call), shows: { hcp: rangeOf(r, a, call), len, bal: r.bal ?? null }, force: r.force };
}

function naturalShows(a, call) {
  if (!isBid(call)) return { hcp: [0, 40], len: {}, bal: null };
  const s = strainOf(call);
  if (s === NT) return { hcp: [0, 40], len: {}, bal: null };
  const support = a.pardBids.some((b) => strainOf(b) === s);
  const mineBefore = a.myBids.some((b) => strainOf(b) === s);
  return { hcp: [0, 40], len: { [s]: [support ? 3 : mineBefore ? 6 : 4, 13] }, bal: null };
}

/** What each seat has shown: [{ hcp: [lo, hi], len: [[lo, hi] × 4], bal, forcing }] */
export function infer(auction) {
  const out = [0, 1, 2, 3].map(() => ({ hcp: [0, 37], len: [[0, 13], [0, 13], [0, 13], [0, 13]], bal: null, force: null, calls: 0 }));
  for (let i = 0; i < auction.length; i++) {
    const { seat } = auction[i];
    const e = explain(auction, i);
    const m = out[seat];
    m.calls++;
    const [lo, hi] = e.shows.hcp;
    const nlo = Math.max(m.hcp[0], lo), nhi = Math.min(m.hcp[1], hi);
    // Contradictions (a bid outside the system) keep the newer, wider reading
    if (nlo <= nhi) m.hcp = [nlo, nhi]; else m.hcp = [lo, hi];
    for (const [s, [l, u]] of Object.entries(e.shows.len)) {
      const cur = m.len[s];
      const a2 = Math.max(cur[0], l), b2 = Math.min(cur[1], u);
      m.len[s] = a2 <= b2 ? [a2, b2] : [l, u];
    }
    if (e.shows.bal) m.bal = true;
    m.force = e.force ?? null;
  }
  return out;
}

// --- choosing a call ---

/** The robot's call: { call, rule, text, reason } */
export function choose(hand, auction, seat, { noise = 0, bidder = 0.5, rng = null, mistakes = 0 } = {}) {
  const h = evaluate(hand, { noise });
  const a = situation(auction, seat);
  const models = infer(auction);
  const legal = new Set(a.legal);
  const options = [];
  for (const r of RULES) {
    if (!r.when(a)) continue;
    if (r.captain) {
      const c = captain(h, a, models, { bidder });
      options.push({ call: c.call, rule: 'captain', text: c.why, captain: true });
      break;
    }
    const cands = r.calls(a).filter((c) => legal.has(c) && fits(h, r, a, c));
    if (!cands.length) continue;
    if (r.pick) cands.sort((x, y) => r.pick(h, a, y) - r.pick(h, a, x));
    options.push({ call: cands[0], rule: r.id, text: r.text(a, cands[0]) });
    if (options.length >= 2) break;
  }
  let pick = options[0] ?? { call: 'P', rule: 'none', text: 'Nothing to say.' };
  // An easy robot's slip: the next rule's call (often a pass or the wrong level)
  if (mistakes > 0 && rng && options.length > 1 && rng() / 4294967296 < mistakes * 0.5) pick = options[1];
  if (!legal.has(pick.call)) pick = { call: 'P', rule: 'none', text: 'Nothing to say.' };
  return { call: pick.call, rule: pick.rule, text: pick.text, reason: reasonFor(pick, h) };
}

function reasonFor(pick, h) {
  const what = pick.call === 'P' ? 'Pass' : callText(pick.call);
  return `${what}: ${pick.text} (You have ${h.hcp} points${h.bal ? ', balanced' : ''}.)`;
}

/**
 * The captain: from my hand and what partner has shown, the contract to aim for. Game with 25 (28 in a minor), a small slam with 33
 * (Blackwood first in a suit), a grand with 37. Competes to the level of the side's trumps (the law of total tricks), doubles them
 * when they've overreached, and never passes partner's forcing bid.
 */
function captain(h, a, models, { bidder = 0.5 } = {}) {
  const P = models[a.pard];
  const legal = new Set(a.legal);
  const pass = (why) => ({ call: 'P', why });
  const pMin = P.hcp[0], pMax = Math.min(P.hcp[1], 37 - h.hcp);
  // What partner probably has: a little over the minimum shown (an open-ended range doesn't promise much more)
  const pExp = Math.min(pMax, pMin + Math.min(3, Math.max(0, pMax - pMin) * 0.35));
  // Fits: my length plus partner's shown minimum
  const fitLen = [0, 1, 2, 3].map((s) => h.len[s] + P.len[s][0]);
  let trump = -1;
  for (const s of [3, 2, 1, 0]) if (fitLen[s] >= 8 && (trump < 0 || fitLen[s] > fitLen[trump] + (isMajor(trump) ? 1 : 0) || (isMajor(s) && !isMajor(trump) && fitLen[s] >= 8))) trump = s;
  const myPts = trump >= 0 ? supportPoints(h, trump) : h.tp;
  const total = myPts + pExp;
  const ourLast = a.auction.filter((x) => sideOf(x.seat) === sideOf(a.me) && isBid(x.call)).pop();
  const weHold = a.last && sideOf(a.last.seat) === sideOf(a.me);
  const forced = P.force && a.lastCall?.call === 'P' && a.pards.length && a.pards[a.pards.length - 1] !== 'P' && !weHold;
  const gameForce = models.some((m, s) => sideOf(s) === sideOf(a.me) && m.force === 'game') && a.weOpened;

  // Choose a strain
  let strain;
  if (trump >= 0 && (isMajor(trump) || !(h.bal && total >= 25 && total < 29))) strain = trump;
  else if (h.bal || P.bal || trump < 0) {
    const theirs = theirSuits(a);
    const stopped = theirs.every((s) => h.stop[s]);
    if (stopped || !theirs.length) strain = NT;
    else strain = h.len.indexOf(Math.max(...h.len));
  } else strain = trump;
  if (strain === undefined) strain = NT;
  // My own long suit when there's no fit
  if (trump < 0 && strain === NT && !h.bal && Math.max(...h.len) >= 6) strain = h.len.indexOf(Math.max(...h.len));

  // The level to aim for
  const game = gameLevel(strain);
  let goal;
  if (total >= 37) goal = 7;
  else if (total >= 33) goal = 6;
  else if (total >= (strain === NT || isMajor(strain) ? 25 : 28) - (bidder > 0.7 ? 1 : 0)) goal = game;
  else if (total >= 23 && !a.theyOpened) goal = game - 1;
  else goal = strain === NT ? 1 : 2;
  if (gameForce) goal = Math.max(goal, game);
  // Competing: as high as the side's trumps
  if (a.last && !weHold && trump >= 0) goal = Math.max(goal, Math.min(game - 1, fitLen[trump] - 6));
  if (!(total >= 20) && a.theyOpened && trump < 0 && goal <= 2) goal = Math.min(goal, Math.max(...h.len) >= 6 && h.hcp >= 8 ? 2 : 0);

  // Slam in a suit: ask for aces first
  if (goal >= 6 && strain < 4 && legal.has('4N') && !a.auction.some((x) => x.call === '4N' && sideOf(x.seat) === sideOf(a.me)) && trump >= 0 && a.weOpened) {
    return { call: '4N', why: 'Blackwood: asks partner how many aces, on the way to a slam.' };
  }
  // After Blackwood's answer
  const asked = a.myBids.includes('4N') && a.pardBids.length && /^5[CDHS]$/.test(a.pardBids[a.pardBids.length - 1]);
  if (asked && trump >= 0) {
    const shown = strainOf(a.pardBids[a.pardBids.length - 1]);
    const theirAces = shown === 0 ? (h.aces === 0 ? 4 : 0) : shown;
    const missing = 4 - h.aces - theirAces;
    const t = STRAIN_SYMBOLS[trump];
    if (missing >= 2) {
      const c = makeBid(5, trump);
      return legal.has(c) ? { call: c, why: `Two aces are missing: stop in five ${t}.` } : pass('Two aces are missing: stop here.');
    }
    if (missing === 0 && total >= 36 && legal.has('5N')) return { call: '5N', why: 'All the aces are here: asks for kings, looking at a grand slam.' };
    const c = makeBid(6, trump);
    return legal.has(c) ? { call: c, why: `${missing ? 'Only one ace is missing' : 'All the aces are here'}: a small slam in ${STRAIN_NAMES[trump]}.` } : pass('Slam is too high from here.');
  }
  const kingsAsked = a.myBids.includes('5N') && a.pardBids.length && /^6[CDHS]$/.test(a.pardBids[a.pardBids.length - 1]);
  if (kingsAsked && trump >= 0) {
    const kings = strainOf(a.pardBids[a.pardBids.length - 1]) + h.kings;
    const c = makeBid(kings >= 4 && total >= 37 ? 7 : 6, trump);
    return legal.has(c) ? { call: c, why: kings >= 4 ? 'Every ace and king: a grand slam.' : 'A king is missing: a small slam.' } : pass('High enough.');
  }

  // Where we'd like to play, and whether we're there already
  const target = makeBid(Math.max(1, goal), strain);
  if (weHold && ourLast && strainOf(ourLast.call) === strain && levelOf(ourLast.call) >= goal && !forced) return pass('We are high enough.');
  if (weHold && ourLast && levelOf(ourLast.call) >= gameLevel(strainOf(ourLast.call)) && goal <= levelOf(ourLast.call) + (strainOf(ourLast.call) === strain ? 0 : 1) && !forced) return pass('Game is bid.');
  const c = cheapest(a, strain);
  if (c && goal >= 1 && bidRank(c) <= bidRank(target) && legal.has(c)) {
    // Jump straight to game or slam when that's the goal; otherwise the cheapest bid
    const call = goal >= game ? target : c;
    if (legal.has(call)) return { call, why: placeWhy(call, total, strain, trump, fitLen) };
  }
  // Too high for us: double them if we have the balance of points and they're up there
  if (!weHold && a.last && legal.has('X') && levelOf(a.last.call) >= 2) {
    const theirStrain = strainOf(a.last.call);
    const myTrumps = theirStrain < 4 ? h.len[theirStrain] : 0;
    const strong = h.hcp + pMin >= 23 && (theirStrain === NT ? h.hcp >= 13 : myTrumps >= 4 && h.honours[theirStrain] >= 1);
    const trumpStack = theirStrain < 4 && myTrumps >= 4 && h.honours[theirStrain] >= 2 && levelOf(a.last.call) >= 3 && h.hcp + pMin >= 18;
    if (strong || trumpStack) return { call: 'X', why: 'For penalties: we have the points (and their trumps) to beat this.' };
  }
  if (forced) {
    // Partner's bid was forcing: say something
    const opts = [cheapest(a, NT), ...[0, 1, 2, 3].filter((s) => h.len[s] >= 4).map((s) => cheapest(a, s))].filter((x) => x && legal.has(x));
    opts.sort((x, y) => bidRank(x) - bidRank(y));
    if (opts.length) return { call: opts[0], why: 'Partner’s bid was forcing: keeps the auction going.' };
  }
  return pass(goal >= 1 ? 'High enough for what we have.' : 'Not enough to compete.');
}

function placeWhy(call, total, strain, trump, fitLen) {
  const s = strain === NT ? 'notrumps' : STRAIN_NAMES[strain];
  const fit = trump >= 0 && strain === trump ? `a ${fitLen[trump]}-card fit in ${s}` : strain === NT ? 'no fit, so notrumps' : `a long ${s.slice(0, -1)} suit`;
  return `Our side has about ${Math.round(total)} points and ${fit}: ${levelOf(call) >= 6 ? 'slam' : levelOf(call) >= gameLevel(strain) ? 'game' : 'a part score'}.`;
}

export { RULES };
