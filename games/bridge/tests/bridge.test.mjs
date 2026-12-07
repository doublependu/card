// Bridge: the auction, every kind of contract and its score (Chicago, rubber, MiniBridge), the reducer's invariants over many random
// deals, claims, the double-dummy solver against brute force, the robots (never an illegal move), Robot Standard's bids and their
// explanations, Why?, and the lessons' deals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { create, apply, legal, view, declarerTricks, rotate, setContract, controllerOf } from '../src/rules/bridge.js';
import {
  legalCalls, callError, auctionOver, finalContract, bidRank, contractText, doubledState, isBid, ALL_BIDS, NT
} from '../src/rules/auction.js';
import {
  trickScore, undertrickPenalty, contractResult, newChicago, scoreChicago, newRubber, scoreRubber, finishRubber, miniScore, honours,
  CHICAGO_VUL, chicagoDealer, newMiniMatch, scoreMini
} from '../src/rules/scoring.js';
import { hcp, lengths, isBalanced } from '../src/rules/points.js';
import { decide, miniContract, checkClaim, sampleDeals } from '../src/bots/decide.js';
import { choose, explain, infer } from '../src/bots/system.js';
import { knowledge, chooseCard } from '../src/bots/cardplay.js';
import { solve, moveValues, BUDGET } from '../src/bots/dds.js';
import { explainDeal } from '../src/explain.js';
import { DEALS, lessonDeck, callsBySeat, cards as lessonCards } from '../src/lessons/deals.js';
import { seededRng, deckForHands } from '@card/shared/rules/deck.js';
import { parseCards, packs } from '@card/shared/cards/ids.js';
import { DIFFICULTIES, ROBOTS } from '@card/shared/bots/robots.js';

const ALL = packs(1);
const A = (calls, dealer = 0) => calls.split(' ').map((call, i) => ({ seat: (dealer + i) % 4, call }));
const stack = (hands) => deckForHands(hands.map(parseCards), ALL, seededRng(1), { first: 1 });

// --- the auction ---

test('bids rank by level, then ♣ ♦ ♥ ♠ NT', () => {
  assert.ok(bidRank('1N') > bidRank('1S') && bidRank('1S') > bidRank('1H') && bidRank('1H') > bidRank('1D') && bidRank('1D') > bidRank('1C'));
  assert.ok(bidRank('2C') > bidRank('1N'));
  assert.equal(ALL_BIDS.length, 35);
  assert.equal(ALL_BIDS[34], '7N');
});

test('legal calls: higher bids only; double opponents, redouble their double', () => {
  assert.deepEqual(legalCalls([], 0).slice(0, 3), ['P', '1C', '1D']);
  const a = A('1H');
  const w = legalCalls(a, 1);
  assert.ok(w.includes('X') && !w.includes('1H') && w.includes('1S') && !w.includes('XX'));
  assert.ok(!legalCalls(A('1H P'), 2).includes('X'), 'no doubling partner');
  assert.ok(legalCalls(A('1H X'), 2).includes('XX'));
  assert.ok(!legalCalls(A('1H X'), 3).includes('XX'), 'only the doubled side redoubles');
  assert.match(callError(A('1H'), 1, '1D'), /higher/);
  assert.match(callError([], 0, 'X'), /no bid/);
  assert.equal(doubledState(A('1H X XX')), 2);
  assert.equal(doubledState(A('1H X 2C')), 0);
});

test('the auction ends after three passes (four at the start); the declarer first named the strain', () => {
  assert.ok(!auctionOver(A('P P P')));
  assert.ok(auctionOver(A('P P P P')));
  assert.equal(finalContract(A('P P P P')), null);
  const a = A('1H P 2H P 4H P P P');
  assert.ok(auctionOver(a));
  assert.deepEqual(finalContract(a), { level: 4, strain: 2, declarer: 0, doubled: 0 });
  // North raised, South named hearts first: South declares; East's double sticks
  assert.deepEqual(finalContract(A('P 1H P 4H X P P P', 1)), { level: 4, strain: 2, declarer: 2, doubled: 1 });
  assert.equal(contractText({ level: 3, strain: NT, declarer: 1, doubled: 2 }), '3NTXX by West');
});

// --- scoring: every kind of contract ---

test('trick scores: minors 20, majors 30, notrumps 40 then 30; doubled and redoubled', () => {
  assert.equal(trickScore(2, 0), 40);
  assert.equal(trickScore(4, 3), 120);
  assert.equal(trickScore(3, NT), 100);
  assert.equal(trickScore(1, NT, 1), 80);
  assert.equal(trickScore(2, 2, 2), 240);
});

test('undertricks: 50/100 a trick, doubled 100-200-200-300 (vulnerable 200-300), redoubled twice that', () => {
  assert.equal(undertrickPenalty(2, false), 100);
  assert.equal(undertrickPenalty(2, true), 200);
  assert.deepEqual([1, 2, 3, 4].map((n) => undertrickPenalty(n, false, 1)), [100, 300, 500, 800]);
  assert.deepEqual([1, 2, 3].map((n) => undertrickPenalty(n, true, 1)), [200, 500, 800]);
  assert.equal(undertrickPenalty(1, false, 2), 200);
});

test('contract results: part score, game, slams, overtricks, doubles, undertricks', () => {
  const r = (level, strain, tricks, vul = [false, false], doubled = 0, declarer = 0) => contractResult({ level, strain, declarer, doubled }, tricks, vul);
  assert.deepEqual(r(2, 2, 9).scores, [90, 0], '2♥+1: 60 + 30');
  assert.deepEqual(r(3, NT, 9).scores, [100, 0]);
  assert.deepEqual(r(6, 3, 12, [true, false]).scores, [180 + 750, 0], 'vulnerable small slam');
  assert.deepEqual(r(7, NT, 13).scores, [220 + 1000, 0], 'grand slam');
  assert.deepEqual(r(2, 3, 9, [false, false], 1).scores, [120 + 100 + 50, 0], 'doubled, one over');
  assert.deepEqual(r(2, 3, 9, [true, false], 2).scores, [240 + 400 + 100, 0], 'redoubled vulnerable, one over');
  assert.deepEqual(r(4, 2, 8, [false, false], 0, 1).scores, [100, 0], 'EW 4♥ down 2 not vulnerable: 100 to N-S');
  assert.equal(r(4, 2, 8, [false, true], 0, 1).scores[0], 200, 'vulnerable: 100 a trick');
  assert.equal(r(5, 0, 11).made, true);
  assert.equal(r(5, 0, 10).made, false);
});

test('honours: four or five top trumps in one hand, four aces in notrumps', () => {
  const deal = [parseCards('As Ks Qs Js 2h 3h 4h 5h 6h 7h 8h 9h 10h'), [], [], []];
  assert.deepEqual(honours(deal, 3).map((x) => x.points), [100]);
  const five = [parseCards('As Ks Qs Js 10s 3h 4h 5h 6h 7h 8h 9h 2h'), [], [], []];
  assert.deepEqual(honours(five, 3).map((x) => x.points), [150]);
  const aces = [parseCards('As Ah Ad Ac 2s 3h 4h 5h 6h 7h 8h 9h 10h'), [], [], []];
  assert.deepEqual(honours(aces, NT).map((x) => x.points), [150]);
});

test('Chicago: set vulnerability, part scores carry to game, a fourth-deal part score scores 100', () => {
  assert.deepEqual(CHICAGO_VUL, [[false, false], [false, true], [true, false], [true, true]], 'the dealer’s side on deals 2 and 3');
  assert.deepEqual([0, 1, 2, 3].map(chicagoDealer), [2, 3, 0, 1]);
  const m = newChicago();
  scoreChicago(m, { level: 2, strain: 3, declarer: 0, doubled: 0 }, 8, { useHonours: false });
  assert.deepEqual(m.partial, [60, 0]);
  const row = scoreChicago(m, { level: 2, strain: 1, declarer: 2, doubled: 0 }, 8, { useHonours: false });
  assert.ok(row.lines.some(([l]) => /Game/.test(l)), 'the part scores add to a game');
  assert.deepEqual(m.partial, [0, 0]);
  assert.equal(row.scores[0], 40 + 300, 'a game on deal 2, not vulnerable (East deals: East-West are)');
  scoreChicago(m, { level: 3, strain: NT, declarer: 1, doubled: 0 }, 8, { useHonours: false });
  const last = scoreChicago(m, { level: 1, strain: 0, declarer: 1, doubled: 0 }, 7, { useHonours: false });
  assert.equal(last.scores[1], 20 + 100, 'part score on deal 4');
  assert.ok(m.over);
  assert.deepEqual(m.totals, [60 + 340 + 50, 120], 'East-West’s 3NT one down on deal 3 (not vulnerable) gave 50');
});

test('rubber: two games win it, 700 for 2-0 and 500 for 2-1; an unfinished rubber pays 300 for a game', () => {
  const m = newRubber();
  scoreRubber(m, { level: 4, strain: 3, declarer: 0, doubled: 0 }, 10, { useHonours: false });
  assert.deepEqual(m.games, [1, 0]);
  const r = scoreRubber(m, { level: 3, strain: NT, declarer: 2, doubled: 0 }, 9, { useHonours: false });
  assert.ok(m.over);
  assert.equal(r.scores[0], 100 + 700);
  const u = newRubber();
  scoreRubber(u, { level: 4, strain: 2, declarer: 1, doubled: 0 }, 10, { useHonours: false });
  finishRubber(u);
  assert.equal(u.totals[1], 120 + 300);
});

test('MiniBridge scoring (Pagat): tricks over six, +50 part score or +300 game; 50 a trick short', () => {
  assert.deepEqual(miniScore({ game: true, strain: 3, declarer: 0 }, 10).scores, [120 + 300, 0]);
  assert.deepEqual(miniScore({ game: false, strain: 0, declarer: 0 }, 9).scores, [60 + 50, 0]);
  assert.deepEqual(miniScore({ game: true, strain: NT, declarer: 1 }, 8).scores, [50, 0]);
  assert.deepEqual(miniScore({ game: true, strain: 1, declarer: 2 }, 11).scores, [100 + 300, 0]);
  const m = newMiniMatch(4);
  scoreMini(m, { game: true, strain: 3, declarer: 0, level: 4 }, 10);
  assert.equal(m.totals[0], 420);
});

// --- the reducer ---

/** Plays a deal through with robots (all one level), checking invariants at every step */
function playThrough(k, { mode = 'bridge', level = 'normal', check = true } = {}) {
  const rng = seededRng(`t${k}`);
  let s = create({ mode }, rng, { dealer: k % 4 });
  let n = 0;
  while (!s.over && n < 400) {
    const seat = s.phase === 'play' ? controllerOf(s, s.turn) : s.phase === 'choose' ? s.declarer : s.turn;
    const moves = legal(s, seat);
    assert.ok(moves.length > 0, `deal ${k}: no legal move for seat ${seat} in ${s.phase}`);
    for (const other of [0, 1, 2, 3]) if (other !== seat) assert.equal(legal(s, other).length, 0, 'only one player may move');
    let m = decide(view(s, seat), { level: DIFFICULTIES[level], persona: ROBOTS[seat], seed: `${k}-${n}` });
    if (m?.type === 'claim') {
      assert.equal(m.tricks, 13 - s.tricks.length);
      const real = solve({ hands: s.hands, trump: s.contract.strain, leader: s.turn, trick: [] }, { side: s.declarer & 1 });
      assert.ok(real >= m.tricks, `deal ${k}: a robot claimed ${m.tricks} but only ${real} can be made`);
    } else {
      assert.ok(moves.some((x) => x.type === m.type && JSON.stringify(x.cards ?? x.call ?? x.points ?? [x.game, x.strain]) === JSON.stringify(m.cards ?? m.call ?? m.points ?? [m.game, m.strain])), `deal ${k}: illegal robot move ${JSON.stringify(m)}`);
    }
    const r = apply(s, m);
    assert.ok(!r.error, r.error);
    s = r.state;
    if (check) {
      const inHands = s.hands.flat().length, played = s.tricks.length * 4 + s.trick.length;
      if (!s.claimed) assert.equal(inHands + played, 52, 'every card is in a hand or played');
      assert.equal(new Set([...s.hands.flat(), ...s.tricks.flatMap((t) => t.plays.map((p) => p.cards[0])), ...s.trick.map((p) => p.cards[0])]).size, s.claimed ? new Set([...s.hands.flat(), ...s.tricks.flatMap((t) => t.plays.map((p) => p.cards[0]))]).size : 52);
      assert.equal(s.won.reduce((a, b) => a + b, 0), s.claimed ? 13 : s.tricks.length);
    }
    n++;
  }
  assert.ok(s.over, `deal ${k} never ended`);
  return s;
}

test('the deal: 13 cards each from the dealer’s left; the dealer calls first', () => {
  for (let k = 0; k < 20; k++) {
    const s = create({}, seededRng(`d${k}`), { dealer: k % 4 });
    assert.equal(new Set(s.hands.flat()).size, 52);
    for (const hh of s.hands) assert.equal(hh.length, 13);
    assert.equal(s.turn, k % 4);
    assert.equal(s.phase, 'auction');
  }
});

test('reducer invariants over many random deals: cards conserved, one player to move, every deal ends (Normal robots)', () => {
  for (let k = 0; k < 60; k++) {
    const s = playThrough(k);
    if (!s.passedOut) assert.equal(s.won.reduce((a, b) => a + b, 0), 13);
  }
});

test('MiniBridge deals end too, and Easy and Hard robots never make an illegal move', () => {
  for (let k = 0; k < 20; k++) playThrough(k, { mode: 'mini', level: ['easy', 'normal', 'hard'][k % 3] });
  for (let k = 0; k < 12; k++) playThrough(100 + k, { level: k % 2 ? 'easy' : 'hard' });
});

test('following suit is enforced, with the reason', () => {
  const s0 = create({}, seededRng(5), { dealer: 0, deck: stack(['As Ks Qs Js 10s 9s 8s 7s 6s 5s 4s 3s 2s', 'Ah Kh Qh Jh 10h 9h 8h 7h 6h 5h 4h 3h 2h', 'Ad Kd Qd Jd 10d 9d 8d 7d 6d 5d 4d 3d 2d', 'Ac Kc Qc Jc 10c 9c 8c 7c 6c 5c 4c 3c 2c']) });
  const s = setContract(s0, { level: 1, strain: NT, declarer: 3 });
  assert.equal(s.turn, 0, 'East declares: South leads');
  let r = apply(s, { type: 'play', seat: 0, cards: parseCards('As') });
  assert.ok(!r.error);
  assert.ok(r.state.dummyShown, 'dummy goes down after the opening lead');
  assert.ok(r.events.some((e) => e.type === 'dummy'));
  // West has no spades: anything goes. North (dummy) is played by East
  r = apply(r.state, { type: 'play', seat: 1, cards: parseCards('2h') });
  assert.ok(!r.error);
  assert.equal(controllerOf(r.state, 2), 2, 'North is a defender here');
  const s2 = setContract(create({}, seededRng(6), { dealer: 0 }), { level: 4, strain: 3, declarer: 0 });
  const lead = legal(s2, 1)[0];
  const r2 = apply(s2, lead);
  assert.equal(r2.state.turn, 2);
  assert.equal(legal(r2.state, 2).length, 0, 'dummy doesn’t choose');
  assert.ok(legal(r2.state, 0).length > 0, 'declarer plays dummy’s cards');
  const led = lead.cards[0] & 3;
  const follow = r2.state.hands[2].filter((c) => (c & 3) === led);
  if (follow.length && follow.length < r2.state.hands[2].length) {
    const off = r2.state.hands[2].find((c) => (c & 3) !== led);
    assert.match(apply(r2.state, { type: 'play', seat: 2, cards: [off] }).error, /follow suit/);
  }
});

test('passed out, and MiniBridge’s 20-20 redeal', () => {
  let s = create({}, seededRng(9), { dealer: 1 });
  for (let i = 0; i < 4; i++) s = apply(s, { type: 'call', seat: s.turn, call: 'P' }).state;
  assert.ok(s.over && s.passedOut);
  // Two 10-point hands each side
  const deck = stack(['As Ks Qs Jc 2s 3s 4s 5s 6s 7s 8s 9s 10s', 'Ah Kh Qh Jd 2h 3h 4h 5h 6h 7h 8h 9h 10h', 'Ad Kd Qd Js 2d 3d 4d 5d 6d 7d 8d 9d 10d', 'Ac Kc Qc Jh 2c 3c 4c 5c 6c 7c 8c 9c 10c']);
  let m = create({ mode: 'mini' }, seededRng(1), { dealer: 0, deck });
  assert.equal(m.phase, 'announce');
  const pts = m.hands.map(hcp);
  assert.equal(pts[0] + pts[2], pts[1] + pts[3]);
  for (let i = 0; i < 4; i++) m = apply(m, { type: 'announce', seat: m.turn, points: hcp(m.hands[m.turn]) }).state;
  assert.ok(m.over && m.redeal);
  // A wrong count is refused
  const m2 = create({ mode: 'mini' }, seededRng(2), { dealer: 0 });
  assert.match(apply(m2, { type: 'announce', seat: 0, points: hcp(m2.hands[0]) + 1 }).error, /Count again/);
});

test('MiniBridge: the side with more points declares, by the partner with more; dummy goes down at once', () => {
  for (let k = 0; k < 20; k++) {
    let m = create({ mode: 'mini' }, seededRng(`m${k}`), { dealer: k % 4 });
    for (let i = 0; i < 4; i++) m = apply(m, { type: 'announce', seat: m.turn, points: hcp(m.hands[m.turn]) }).state;
    if (m.redeal) continue;
    const p = m.hands.map(hcp);
    const side = p[0] + p[2] > p[1] + p[3] ? 0 : 1;
    assert.equal(m.declarer & 1, side);
    assert.ok(p[m.declarer] >= p[(m.declarer + 2) % 4]);
    assert.equal(m.phase, 'choose');
    assert.ok(m.dummyShown);
    assert.ok(view(m, 1).dummyHand || m.dummy === 1);
    const r = apply(m, { type: 'contract', seat: m.declarer, game: true, strain: 2 });
    assert.equal(r.state.contract.level, 4);
    assert.equal(r.state.turn, (m.declarer + 1) % 4);
  }
});

test('views hide other seats’ cards (dummy only once it’s down)', () => {
  const s = create({}, seededRng(3), { dealer: 0 });
  const v = view(s, 1);
  assert.deepEqual(v.hand, s.hands[1]);
  assert.equal(v.dummyHand, null);
  assert.ok(!JSON.stringify(v).includes('"hands"'));
});

test('rotate: you take partner’s seat; vulnerability stays with the side', () => {
  const s0 = create({}, seededRng(4), { dealer: 1, vul: [true, false] });
  const s = setContract(s0, { level: 4, strain: 3, declarer: 2 });
  const r = rotate(s, 2);
  assert.equal(r.declarer, 0);
  assert.equal(r.dummy, 2);
  assert.deepEqual(r.hands[0], s.hands[2]);
  assert.deepEqual(r.vul, [true, false]);
  assert.equal(r.turn, 1);
});

test('claims: the declarer takes the tricks claimed, the defenders the rest', () => {
  const s = setContract(create({}, seededRng(8), { dealer: 0 }), { level: 3, strain: NT, declarer: 0 });
  const r = apply(s, { type: 'claim', seat: 0, tricks: 13 });
  assert.ok(r.state.over);
  assert.equal(declarerTricks(r.state), 13);
  assert.match(apply(s, { type: 'claim', seat: 1, tricks: 2 }).error, /declarer/);
});

// --- the solver ---

function bruteForce(hands, trump, leader, trick, side) {
  // Plain minimax over every card
  const seatToPlay = trick.length ? (trick[0].seat + trick.length) % 4 : leader;
  if (!hands.some((x) => x.length) && !trick.length) return 0;
  const hand = hands[seatToPlay];
  const led = trick.length ? trick[0].card & 3 : -1;
  const options = led >= 0 && hand.some((c) => (c & 3) === led) ? hand.filter((c) => (c & 3) === led) : hand;
  let best = null;
  for (const c of options) {
    const hh = hands.map((x, i) => (i === seatToPlay ? x.filter((y) => y !== c) : x));
    const t = [...trick, { seat: seatToPlay, card: c }];
    let v;
    if (t.length === 4) {
      const ld = t[0].card & 3;
      let w = t[0];
      for (const p of t.slice(1)) {
        const ps = p.card & 3, ws = w.card & 3;
        if (ps === ws ? p.card >> 2 > w.card >> 2 : ps === trump) w = p;
        void ld;
      }
      v = ((w.seat & 1) === side ? 1 : 0) + bruteForce(hh, trump, w.seat, [], side);
    } else v = bruteForce(hh, trump, leader, t, side);
    const mine = (seatToPlay & 1) === side;
    if (best === null || (mine ? v > best : v < best)) best = v;
  }
  return best;
}

test('the double-dummy solver agrees with brute force on small endings (every strain, mid-trick too)', () => {
  const rng = seededRng('dds');
  for (let k = 0; k < 160; k++) {
    const n = 1 + (k % 4);
    const cards = ALL.slice();
    for (let i = cards.length - 1; i > 0; i--) { const j = rng() % (i + 1); [cards[i], cards[j]] = [cards[j], cards[i]]; }
    const hands = [0, 1, 2, 3].map((s) => cards.slice(s * n, s * n + n));
    const trump = k % 5;
    const leader = k % 4;
    let trick = [];
    if (k % 3 === 1 && n > 1) {
      trick = [{ seat: leader, card: hands[leader][0] }];
      hands[leader] = hands[leader].slice(1);
    }
    const side = k % 2;
    const expect = bruteForce(hands, trump === 4 ? -1 : trump, leader, trick, side);
    assert.equal(solve({ hands, trump, leader, trick }, { side }), expect, `position ${k}`);
  }
});

test('moveValues gives each card its tricks; the budget throws', () => {
  const hands = [parseCards('As Ks'), parseCards('Qs 2h'), parseCards('3s 4s'), parseCards('Js 3h')];
  const vals = moveValues({ hands, trump: 4, leader: 0, trick: [] });
  assert.deepEqual(vals.map((x) => x.tricks), [2, 2]);
  const big = create({}, seededRng(11), { dealer: 0 }).hands;
  assert.throws(() => solve({ hands: big, trump: 4, leader: 1, trick: [] }, { side: 0, budget: 1000 }), (e) => e === BUDGET);
});

test('claims are checked against every lie of the defenders’ cards', () => {
  // South has the top spades but East may hold the last trump
  const pos = { hands: [parseCards('As Ks Qs'), parseCards('2c 3c 4c'), parseCards('2d 3d 4d'), parseCards('Js 5c 6c')], trump: 2, leader: 0, trick: [] };
  assert.equal(checkClaim(pos, 0, 3), true, 'three top spades, no trumps out');
  const pos2 = { hands: [parseCards('As Ks Qs'), parseCards('2c 3c 2h'), parseCards('2d 3d 4d'), parseCards('Js 5c 6c')], trump: 2, leader: 0, trick: [] };
  assert.equal(checkClaim(pos2, 0, 3), false, 'a defender may ruff');
});

// --- the robots ---

test('Robot Standard: openings, responses and conventions', () => {
  const call = (hand, auction = [], seat = 0) => choose(parseCards(hand), auction, seat).call;
  assert.equal(call('As Kd Qh Jc 2s 3s 4d 5d 6h 7h Ac Kc 2c'), '1N', '16 balanced');
  assert.equal(call('As Ks Qs 2s 3s Kd 5d 6h 7h 8c 9c 2c 3c'), '1S', 'five spades, 12');
  assert.equal(call('As Kd Qh 2s 3s 4d 5d 6h 7h 8c 9c 2c 3c'), 'P', '9 points');
  assert.equal(call('As Ks Ad Kd Ah Kh Ac 2c 3c 4c 5d 6h 7s'), '2C', 'strong');
  assert.equal(call('Ks Qs Js 9s 8s 7s 2d 3d 4h 5h 6c 7c 8c'), '2S', 'weak two');
  // Stayman and transfers over partner's 1NT
  assert.equal(call('As Ks 2s 3s Qd 5d 6h 7h 8c 9c 2c 3c 4c', A('1N P', 2)), '2C');
  assert.equal(call('2s 3s 4d 5d 6h 7h 8h 9h 10h 2c 3c 4c 5c', A('1N P', 2)), '2D');
  assert.equal(call('As 2s 3s 4s 5s 7h 8h 9d 2c 3c 4c 5c 6c', A('1N P', 2)), '2H');
  // Opener completes the transfer
  assert.equal(call('As Kd Qh Jc 2s 3s 4d 5d 6h 7h Ac Kc 2c', A('1N P 2D P', 0)), '2H');
  // Raises
  assert.equal(call('Ks 2s 3s 4d 5d 6d 7h 8h 9c 10c Jc 2c Qd', A('1S P', 2)), '2S');
});

test('every robot call is explained, and infer narrows what was shown', () => {
  for (let k = 0; k < 40; k++) {
    const s = create({}, seededRng(`e${k}`), { dealer: k % 4 });
    const auction = [];
    let turn = s.dealer;
    while (!auctionOver(auction) && auction.length < 40) {
      const r = choose(s.hands[turn], auction, turn);
      assert.ok(legalCalls(auction, turn).includes(r.call), `illegal ${r.call}`);
      assert.ok(r.reason.length > 10);
      auction.push({ seat: turn, call: r.call });
      turn = (turn + 1) % 4;
    }
    for (let i = 0; i < auction.length; i++) {
      const e = explain(auction, i);
      assert.ok(typeof e.text === 'string' && e.text.length > 5, `call ${i} unexplained`);
    }
    const models = infer(auction);
    const opener = auction.find((a) => isBid(a.call));
    if (opener && opener.call === '1N') assert.deepEqual(models[opener.seat].hcp, [15, 17]);
  }
});

test('MiniBridge contract choice: game with 25 and a major fit; notrumps when balanced', () => {
  const r = miniContract(parseCards('As Ks Qs 2s 3s Kd 5d 6h 7h 8c 9c 2c 3c'), parseCards('Js 10s 9s Ad Qd Ah Kh 4h Ac 4c 5c 6d 7d'));
  assert.equal(r.strain, 3);
  assert.equal(r.game, true);
  const p = miniContract(parseCards('As 2s 3s Kd 5d 6d 7h 8h 9h 8c 9c 2c 3c'), parseCards('Ks 4s 5s Qd 8d 9d Qh 10h Jh Qc 10c Jc 4c'));
  assert.equal(p.strain, NT);
  assert.equal(p.game, false);
});

test('card play: second hand low, third hand high, win cheaply in fourth, ruff when void', () => {
  const s = setContract(create({}, seededRng(1), { dealer: 0, deck: stack([
    'As Qs 3s 2s Ah Kh 2h Ad Kd 2d Ac Kc 2c', '5s 6s 7s 8s 3h 4h 5h 3d 4d 5d 3c 4c 5c', 'Ks Js 10s 9s 6h 7h 8h 6d 7d 8d 6c 7c 8c', '4s Qh Jh 10h 9h Qd Jd 10d 9d Qc Jc 10c 9c'
  ]) }), { level: 4, strain: 3, declarer: 0 });
  // West leads a low heart: North (dummy, second hand) plays low
  let st = apply(s, { type: 'play', seat: 1, cards: parseCards('3h') }).state;
  const v = view(st, 0);
  const c = chooseCard(v, { level: DIFFICULTIES.normal });
  assert.equal(c.card, parseCards('6h')[0], `second hand low: ${c.reason}`);
  st = apply(st, { type: 'play', seat: 2, cards: [c.card] }).state;
  // East, third hand: plays high, but the lowest of equal cards
  const e = chooseCard(view(st, 3), { level: DIFFICULTIES.normal });
  assert.equal(e.card, parseCards('9h')[0], `third hand high, the lowest of equals (Q J 10 9): ${e.reason}`);
  st = apply(st, { type: 'play', seat: 3, cards: [e.card] }).state;
  // South, fourth: win as cheaply as possible
  const f = chooseCard(view(st, 0), { level: DIFFICULTIES.normal });
  assert.equal(f.card, parseCards('Kh')[0], f.reason);
  const k = knowledge(view(st, 0), { level: DIFFICULTIES.normal });
  assert.equal(k.legal.length, 3);
});

test('Hard samples deals consistent with the play and solves them', () => {
  let s = playThroughUntil(3, 6);
  const seat = controllerOf(s, s.turn);
  const v = view(s, seat);
  const k = knowledge(v, { level: DIFFICULTIES.hard });
  const deals = sampleDeals(v, k, 10, seededRng(1));
  assert.ok(deals.length >= 6);
  for (const d of deals) {
    assert.equal(new Set(d.flat()).size, d.flat().length);
    d.forEach((hh, i) => assert.equal(hh.length, s.hands[i].length));
    assert.deepEqual(d[seat], s.hands[seat]);
  }
});

function playThroughUntil(k, tricks) {
  const rng = seededRng(`u${k}`);
  let s = setContract(create({}, rng, { dealer: 0 }), { level: 3, strain: NT, declarer: 0 });
  let n = 0;
  while (s.tricks.length < tricks) {
    const seat = controllerOf(s, s.turn);
    const m = decide(view(s, seat), { level: DIFFICULTIES.normal, seed: `${n++}` });
    s = apply(s, m.type === 'claim' ? m.fallback : m).state;
  }
  return s;
}

// --- Why? ---

test('Why? explains the bidding, the result, the score, double dummy and the hands', () => {
  let found = 0;
  for (let k = 0; k < 10 && found < 3; k++) {
    const s = playThrough(200 + k);
    if (s.passedOut) continue;
    found++;
    const m = newChicago();
    const row = scoreChicago(m, s.contract, declarerTricks(s), { deal: s.deal });
    const lines = explainDeal(s, { names: ['You', 'W', 'N', 'E'], row, par: { tricks: declarerTricks(s), from: 1 } });
    assert.ok(lines.some((l) => /needed/.test(l)));
    assert.ok(lines.some((l) => /score/i.test(l)));
    assert.ok(lines.some((l) => /Double dummy/.test(l)));
    assert.ok(lines.some((l) => /The hands/.test(l)));
  }
  assert.ok(found >= 1);
  const passed = { passedOut: true };
  assert.match(explainDeal(passed, { names: [] })[0], /passed out/);
});

test('points and shape', () => {
  const hand = parseCards('As Kh Qd Jc 2s 3s 4h 5h 6d 7d 8c 9c 10c');
  assert.equal(hcp(hand), 10);
  assert.deepEqual(lengths(hand), [4, 3, 3, 3]);
  assert.ok(isBalanced(lengths(hand)));
});

// --- the lessons' deals ---

test('lesson deals: whole hands, every scripted call legal and what Robot Standard would bid (so Pip’s hint agrees), the right contract', () => {
  for (const [id, d] of Object.entries(DEALS)) {
    const { deck, hands } = lessonDeck(id, d);
    let s = create({ mode: d.contract && id !== 'scoring' ? 'mini' : 'bridge' }, seededRng(1), { deck, dealer: d.dealer });
    assert.deepEqual(s.hands.map((x) => x.slice().sort()), hands.map((x) => x.slice().sort()), `${id}: the deck deals the lesson's hands`);
    assert.equal(new Set(s.hands.flat()).size, 52, id);
    for (const [seat, list] of Object.entries(d.plays ?? {})) {
      const own = new Set([...hands[seat], ...(d.contract.declarer === Number(seat) ? hands[(Number(seat) + 2) % 4] : [])]);
      for (const c of lessonCards(list)) assert.ok(own.has(c), `${id}: seat ${seat} can play its scripted card ${c}`);
    }
    if (d.contract) {
      setContract(s, d.contract);
      assert.equal(s.phase, 'play', id);
      assert.equal(s.turn, (d.contract.declarer + 1) % 4, `${id}: declarer's left leads`);
      continue;
    }
    if (!d.auction) continue;
    assert.equal(Object.values(callsBySeat(d)).flat().length, d.auction.length);
    const auction = [];
    for (const [i, call] of d.auction.entries()) {
      const seat = (d.dealer + i) % 4;
      assert.equal(choose(s.hands[seat], auction, seat, { noise: 0 }).call, call, `${id}: Robot Standard bids ${call} for seat ${seat} at call ${i}`);
      const r = apply(s, { type: 'call', seat, call });
      assert.ok(!r.error, `${id}: ${call} is legal`);
      s = r.state;
      auction.push({ seat, call });
    }
    assert.equal(s.phase, 'play', `${id}: the auction ends in a contract`);
  }
});
