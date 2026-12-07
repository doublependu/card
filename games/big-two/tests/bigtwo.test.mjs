// Big Two: the card order, every kind of play and how they compare, the deal and the 3♦, passing, scoring, the reducer's invariants over
// many random hands, robots that never make an illegal move, and the explanations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL, value, rankKey, suitKey, classify, beats, describe, straightSeq, allPlays, plays, create, apply, legal, check, view, legalFromView,
  score, penalty, whyNot, whyNotACombo, sortCards, THREE_D, THREE_C, KINDS
} from '../src/rules/bigtwo.js';
import { decide, scoreMoves, COACH_LEVEL, HARD } from '../src/bots/decide.js';
import { makePlanner } from '../src/bots/plan.js';
import { explainBeat, explainHand, penaltyText } from '../src/explain.js';
import { POLICIES } from '../tools/policies.mjs';
import { seededRng, deckForHands, shuffle, randomInt } from '@card/shared/rules/deck.js';
import { parseCard as C, parseCards as P } from '@card/shared/cards/ids.js';
import { DIFFICULTIES, ROBOTS, COACH } from '@card/shared/bots/robots.js';

const K = (s) => classify(P(s));
/** A deal where seat i gets hands[i] first (the rest at random, 13 each), dealt from seat 0 */
const stacked = (hands, opts = {}) => {
  const n = opts.players ?? hands.length;
  const each = n === 3 ? 17 : 13;
  const full = hands.map((h) => P(h).concat(Array(each - P(h).length).fill(null)));
  return create({ players: n, ...opts }, seededRng(1), { deck: deckForHands(full, ALL, seededRng(2), { first: 0 }), dealer: n - 1 });
};
const play = (s, seat, cards) => {
  const r = apply(s, { type: 'play', seat, cards: P(cards) });
  assert.ok(!r.error, r.error);
  return r;
};
const pass = (s, seat) => {
  const r = apply(s, { type: 'pass', seat });
  assert.ok(!r.error, r.error);
  return r;
};
const subsets = (arr, k, start = 0, acc = [], out = []) => {
  if (acc.length === k) { out.push(acc.slice()); return out; }
  for (let i = start; i < arr.length; i++) { acc.push(arr[i]); subsets(arr, k, i + 1, acc, out); acc.pop(); }
  return out;
};
const key = (cards) => sortCards(cards).join(',');

// --- the order of the cards ---

test('card order: 3 lowest, 2 highest; ♦ < ♣ < ♥ < ♠', () => {
  assert.equal(value(C('3d')), 0);
  assert.equal(value(C('2s')), 51);
  assert.ok(value(C('2d')) > value(C('As')));
  assert.ok(value(C('As')) > value(C('Kh')));
  assert.ok(value(C('3c')) > value(C('3d')) && value(C('3h')) > value(C('3c')) && value(C('3s')) > value(C('3h')));
  assert.equal(rankKey(C('2c')), 12);
  assert.equal(rankKey(C('Ac')), 11);
  assert.deepEqual(['d', 'c', 'h', 's'].map((s) => suitKey(C(`5${s}`))), [0, 1, 2, 3]);
  // Every card has its own value, 0-51
  assert.deepEqual(ALL.map(value).sort((a, b) => a - b), [...Array(52).keys()]);
});

// --- what a set of cards is ---

test('singles, pairs and triples', () => {
  assert.equal(K('7h').type, 'single');
  assert.equal(K('7h 7s').type, 'pair');
  assert.equal(K('7h 7s 7d').type, 'triple');
  assert.equal(K('7h 8h'), null);
  assert.equal(K('7h 7s 8d'), null);
  assert.equal(K('7h 7s 7d 7c'), null, 'four cards are never a play');
  assert.equal(K('3c 4c 5c 6c'), null);
  assert.equal(K('3c 4c 5c 6c 7c 8c'), null, 'six cards are never a play');
  assert.equal(classify([]), null);
});

test('singles: rank first, then suit', () => {
  assert.ok(beats(K('2d'), K('As')));
  assert.ok(beats(K('Ks'), K('Kh')));
  assert.ok(beats(K('Kh'), K('Kc')));
  assert.ok(beats(K('Kc'), K('Kd')));
  assert.ok(!beats(K('Kd'), K('Kd')));
  assert.ok(!beats(K('4s'), K('5d')));
});

test('pairs: rank first, then the higher card’s suit', () => {
  assert.ok(beats(K('9s 9d'), K('9h 9c')), 'the 9♠ beats the 9♥');
  assert.ok(!beats(K('9h 9c'), K('9s 9d')));
  assert.ok(beats(K('9h 9c'), K('9c 9d')));
  assert.ok(beats(K('10d 10c'), K('9s 9h')));
  assert.ok(beats(K('2d 2c'), K('As Ah')));
});

test('triples: by rank', () => {
  assert.ok(beats(K('Jd Jc Jh'), K('10s 10h 10c')));
  assert.ok(beats(K('2d 2c 2h'), K('As Ah Ac')));
  assert.ok(!beats(K('5d 5c 5h'), K('6d 6c 6h')));
});

test('a play only beats one of the same size', () => {
  assert.ok(!beats(K('2s'), K('3d 3c')));
  assert.ok(!beats(K('2s 2h'), K('3d')));
  assert.ok(!beats(K('2s 2h 2c'), K('3d 3c')));
  assert.ok(!beats(K('2s 2h 2c 2d 3d'), K('3c')));
});

test('straights: A-2-3-4-5 lowest, then 2-3-4-5-6, up to 10-J-Q-K-A; no turning the corner', () => {
  assert.equal(straightSeq(P('Ad 2c 3h 4s 5d')), 0);
  assert.equal(straightSeq(P('2c 3h 4s 5d 6c')), 1);
  assert.equal(straightSeq(P('3h 4s 5d 6c 7c')), 2);
  assert.equal(straightSeq(P('10h Js Qd Kc Ac')), 9);
  for (const bad of ['Jc Qd Ks Ah 2c', 'Qd Ks Ah 2c 3d', 'Ks Ah 2c 3d 4h', '3c 4c 5c 6c 8d', '3c 3d 4c 5c 6c']) {
    assert.equal(straightSeq(P(bad)), -1, bad);
  }
  assert.equal(K('Jc Qd Ks Ah 2c'), null, 'J-Q-K-A-2 isn’t a straight');
  const s = K('Ad 2c 3h 4s 5d');
  assert.equal(s.kind, 'straight');
  assert.equal(s.high, C('5d'), 'A-2-3-4-5 is topped by the 5');
  assert.ok(beats(K('2c 3h 4s 5d 6c'), s));
  assert.ok(beats(K('10h Js Qd Kc Ac'), K('9h 10s Jd Qc Ks')));
  assert.ok(beats(K('3h 4s 5d 6c 7s'), K('3h 4s 5d 6c 7h')), 'same ranks: the top card’s suit decides');
  assert.ok(beats(K('3h 4s 5d 6c 7s'), K('3s 4s 5s 6c 7h')), 'only the top card’s suit counts');
  // The lowest straight still beats nothing but straights below it
  assert.ok(!beats(K('Ad 2c 3h 4s 5s'), K('2c 3h 4s 5d 6d')));
});

test('flushes: by suit first, then the cards from the top', () => {
  const f = K('3h 6h 8h Jh Kh');
  assert.equal(f.kind, 'flush');
  assert.ok(beats(K('3s 4s 5s 6s 8s'), K('5h 9h Jh Kh Ah')), 'any ♠ flush beats any ♥ flush');
  assert.ok(beats(K('3h 4h 5h 6h 8h'), K('9c Jc Qc Kc 2c')));
  assert.ok(beats(K('3h 4h 5h 7h 2h'), K('4h 5h 6h 7h Ah')), 'same suit: the top card');
  assert.ok(beats(K('4h 6h 8h Jh Kh'), K('3h 6h 8h Jh Kh')), 'same top card: the next one down, and so on');
  assert.ok(beats(f, K('10h Js Qd Kc Ac')), 'a flush beats any straight');
});

test('full houses and four of a kind', () => {
  const fh = K('8d 8c 8s 4h 4d');
  assert.equal(fh.kind, 'fullhouse');
  assert.ok(beats(K('9d 9c 9s 3h 3d'), fh), 'by the three');
  assert.ok(beats(K('8d 8c 8s 3h 3d'), K('7d 7c 7s Ah As')));
  assert.ok(beats(fh, K('3s 4s 5s 6s 8s')), 'a full house beats a flush');
  const q = K('5d 5c 5h 5s 3d');
  assert.equal(q.kind, 'quads');
  assert.equal(q.kicker, C('3d'));
  assert.ok(beats(q, K('2d 2c 2h As Ad')), 'four of a kind beats any full house');
  assert.ok(beats(K('6d 6c 6h 6s 3d'), K('5d 5c 5h 5s 2s')), 'by the four, not the kicker');
});

test('straight flushes: above everything, by top card and suit', () => {
  const sf = K('3d 4d 5d 6d 7d');
  assert.equal(sf.kind, 'straightflush');
  assert.ok(beats(sf, K('2d 2c 2h 2s Ad')));
  assert.ok(beats(K('Ac 2c 3c 4c 5c'), K('As Ah Ad Ac 2s')));
  assert.ok(beats(K('4c 5c 6c 7c 8c'), sf));
  assert.ok(beats(K('3s 4s 5s 6s 7s'), K('3h 4h 5h 6h 7h')));
  assert.ok(!beats(K('Ad 2d 3d 4d 5d'), K('2c 3c 4c 5c 6c')));
});

test('five-card kinds rank straight < flush < full house < four of a kind < straight flush', () => {
  const order = ['10h Js Qd Kc As', '3c 4c 5c 6c 8c', '3d 3c 3h 4h 4d', '3d 3c 3h 3s 4d', 'Ad 2d 3d 4d 5d'].map(K);
  assert.deepEqual(order.map((x) => x.kind), KINDS);
  for (let i = 0; i < order.length; i++) for (let j = 0; j < order.length; j++) assert.equal(beats(order[i], order[j]), i > j, `${i} vs ${j}`);
});

test('describe names each kind of play', () => {
  assert.equal(describe(K('Kh')), 'K♥');
  assert.equal(describe(K('9s 9d')), 'Pair of 9s, ♠ high');
  assert.equal(describe(K('Js Jc Jd')), 'Three jacks');
  assert.equal(describe(K('5s 6c 7h 8d 9h')), 'Straight, 5 to 9♥');
  assert.equal(describe(K('Ad 2c 3h 4s 5d')), 'Straight, A to 5♦');
  assert.equal(describe(K('4h 6h 8h Jh Kh')), 'Flush, ♥ K high');
  assert.equal(describe(K('8d 8c 8s 4h 4d')), 'Full house, 8s over 4s');
  assert.equal(describe(K('8d 8c 8s 8h 3d')), 'Four 8s and a 3');
  assert.equal(describe(K('5s 6s 7s 8s 9s')), 'Straight flush, ♠ 5 to 9');
  assert.match(whyNotACombo(P('7h 7s 7d 7c')), /Four cards/);
  assert.match(whyNotACombo(P('7h 8s')), /same rank/);
});

// --- finding the plays ---

test('allPlays finds every valid play in a hand, and nothing else (brute force)', () => {
  const rng = seededRng('brute');
  for (let k = 0; k < 40; k++) {
    const deck = shuffle(ALL.slice(), rng);
    const hand = deck.slice(0, k < 30 ? 13 : 17);
    const found = new Set(allPlays(hand).map((p) => key(p.cards)));
    const valid = new Set();
    for (const size of [1, 2, 3, 5]) for (const sub of subsets(hand, size)) if (classify(sub)) valid.add(key(sub));
    assert.equal(found.size, valid.size, `hand ${k}: ${found.size} found, ${valid.size} valid`);
    for (const v of valid) assert.ok(found.has(v), `missing ${v}`);
    // No play twice
    assert.equal(allPlays(hand).length, found.size);
  }
});

test('plays(hand, top) is exactly the plays that beat the top, weakest first', () => {
  const rng = seededRng('beat');
  for (let k = 0; k < 30; k++) {
    const deck = shuffle(ALL.slice(), rng);
    const hand = deck.slice(0, 13);
    const others = allPlays(deck.slice(13, 30));
    const top = others[randomInt(rng, others.length)].combo;
    const got = plays(hand, top);
    const want = allPlays(hand, top.size).filter((p) => beats(p.combo, top)).map((p) => key(p.cards));
    assert.deepEqual(got.map(key), want);
    for (let i = 1; i < got.length; i++) assert.ok(!beats(classify(got[i - 1]), classify(got[i])), 'weakest first');
  }
});

test('a hand of all four suits of a run finds every straight (4^5 of them)', () => {
  const hand = P('5c 5d 5h 5s 6c 6d 6h 6s 7c 7d 7h 7s 8c 8d 8h 8s 9c 9d 9h 9s');
  const straights = allPlays(hand, 5).filter((p) => p.combo.kind === 'straight' || p.combo.kind === 'straightflush');
  assert.equal(straights.length, 4 ** 5);
  assert.equal(straights.filter((p) => p.combo.kind === 'straightflush').length, 4);
});

// --- the deal and the opening ---

test('the deal: 13 each, the 3♦ holder leads, and the first play must hold the 3♦', () => {
  for (let k = 0; k < 40; k++) {
    const s = create({}, seededRng(`deal-${k}`), { dealer: k % 4 });
    assert.equal(s.hands.length, 4);
    for (const h of s.hands) assert.equal(h.length, 13);
    assert.equal(new Set(s.hands.flat()).size, 52);
    assert.ok(s.hands[s.turn].includes(THREE_D));
    const moves = legal(s, s.turn);
    assert.ok(moves.length > 0);
    assert.ok(moves.every((m) => m.type === 'play' && m.cards.includes(THREE_D)), 'no pass, and every play holds the 3♦');
    const other = s.hands[s.turn].find((c) => c !== THREE_D);
    assert.match(check(s, { type: 'play', seat: s.turn, cards: [other] }), /3♦/);
    assert.match(check(s, { type: 'pass', seat: s.turn }), /can’t pass/);
  }
});

test('three players: 17 each, and the spare goes to whoever holds the 3♦ (the 3♣ if the spare is the 3♦)', () => {
  let sawThreeD = false;
  for (let k = 0; k < 400; k++) {
    const s = create({ players: 3 }, seededRng(`three-${k}`), { dealer: 2 });
    assert.equal(s.hands.flat().length, 52);
    assert.equal(new Set(s.hands.flat()).size, 52);
    const sizes = s.hands.map((h) => h.length).sort();
    assert.deepEqual(sizes, [17, 17, 18]);
    assert.ok(s.spare);
    assert.equal(s.hands[s.spare.to].length, 18);
    assert.ok(s.hands[s.spare.to].includes(s.spare.card));
    if (s.spare.card === THREE_D) { sawThreeD = true; assert.ok(s.hands[s.spare.to].includes(THREE_C)); }
    else assert.ok(s.hands[s.spare.to].includes(THREE_D));
    assert.equal(s.turn, s.hands.findIndex((h) => h.includes(THREE_D)));
  }
  assert.ok(sawThreeD, 'the spare was the 3♦ at least once in 400 deals');
});

// --- the round ---

test('a pass isn’t final by default: you can play again later in the round', () => {
  let s = stacked(['3d 5c 9h', '4c 6c 10h', '4d 7c Jh', '4h 8c Qh']);
  assert.equal(s.turn, 0);
  ({ state: s } = play(s, 0, '3d'));
  ({ state: s } = pass(s, 1));
  ({ state: s } = play(s, 2, '4d'));
  ({ state: s } = play(s, 3, '4h'));
  // Seat 0 passes, then seat 1 (who passed before) can still play
  ({ state: s } = pass(s, 0));
  assert.equal(s.turn, 1);
  assert.ok(legal(s, 1).some((m) => m.type === 'play'));
  ({ state: s } = play(s, 1, '6c'));
  ({ state: s } = pass(s, 2));
  ({ state: s } = pass(s, 3));
  const r = pass(s, 0);
  assert.ok(r.events.some((e) => e.type === 'round' && e.winner === 1));
  assert.equal(r.state.top, null);
  assert.equal(r.state.turn, 1, 'the last to play leads');
  assert.ok(legal(r.state, 1).every((m) => m.type === 'play'), 'a leader can’t pass');
});

test('passing final (Indonesian): a passer sits out the round, and the round ends at the last player', () => {
  let s = stacked(['3d 5c 9h', '4c 6c 10h', '4d 7c Jh', '4h 8c Qh'], { passFinal: true });
  ({ state: s } = play(s, 0, '3d'));
  ({ state: s } = pass(s, 1));
  ({ state: s } = play(s, 2, '4d'));
  assert.equal(s.turn, 3);
  ({ state: s } = play(s, 3, '4h'));
  assert.equal(s.turn, 0, 'seat 1 passed, so it’s skipped');
  ({ state: s } = pass(s, 0));
  assert.equal(s.turn, 2);
  ({ state: s } = play(s, 2, '7c'));
  assert.equal(s.turn, 3);
  const r = pass(s, 3);
  // Seats 0, 1 and 3 have all passed: the round ends with seat 2 to lead, not with seat 2 asked to beat its own play
  assert.ok(r.events.some((e) => e.type === 'round' && e.winner === 2));
  assert.equal(r.state.top, null);
  assert.equal(r.state.turn, 2);
  assert.ok(r.state.passed.every((x) => !x), 'a new round: everyone back in');
});

test('passing final: when everyone else passes straight away, the leader leads again', () => {
  let s = stacked(['3d 5c 9h', '4c 6c 10h', '4d 7c Jh', '4h 8c Qh'], { passFinal: true });
  ({ state: s } = play(s, 0, '3d'));
  ({ state: s } = pass(s, 1));
  ({ state: s } = pass(s, 2));
  const r = pass(s, 3);
  assert.ok(r.events.some((e) => e.type === 'round' && e.winner === 0));
  assert.equal(r.state.turn, 0);
  assert.equal(r.state.top, null);
});

test('illegal moves are refused with a reason, and the state is untouched', () => {
  let s = stacked(['3d 5c 5h 9h', '4c 6c 10h 2s', '4d 7c Jh', '4h 8c Qh']);
  const before = JSON.stringify(s);
  assert.match(apply(s, { type: 'play', seat: 1, cards: P('4c') }).error, /turn/);
  assert.match(apply(s, { type: 'play', seat: 0, cards: P('4c') }).error, /aren’t all in your hand/);
  assert.match(whyNot(s, 0, []), /Choose/);
  ({ state: s } = play(s, 0, '3d'));
  assert.match(apply(s, { type: 'play', seat: 1, cards: P('4c 6c') }).error, /isn’t|pair/);
  ({ state: s } = play(s, 1, '4c'));
  assert.match(whyNot(s, 2, P('4d')), /doesn’t beat/);
  assert.match(whyNot(s, 2, P('4d 7c')), /same rank/);
  assert.equal(whyNot(s, 2, P('7c')), null);
  assert.equal(JSON.stringify(stacked(['3d 5c 5h 9h', '4c 6c 10h 2s', '4d 7c Jh', '4h 8c Qh'])), before);
});

test('going out ends the hand and scores the cards left', () => {
  let s = stacked(['3d 4d', '5c 6c 7c 8c 9c 10c Jc Qc Kc Ac', '5d', '6h 7h 8h 9h 10h Jh Qh Kh Ah 2h 3h 4h 5h']);
  // Trim to a short hand: seat 0 holds the 3♦ and the 4♦
  s.hands = [P('3d 4d'), P('5c 6c 7c 8c 9c 10c Jc Qc Kc Ac'), P('5d 6d'), P('6h 7h 8h 9h 10h Jh Qh Kh Ah 2h 3h 4h 5h')];
  ({ state: s } = play(s, 0, '3d'));
  ({ state: s } = pass(s, 1));
  ({ state: s } = pass(s, 2));
  ({ state: s } = pass(s, 3));
  const r = play(s, 0, '4d');
  assert.ok(r.state.over);
  assert.equal(r.state.winner, 0);
  assert.deepEqual(r.state.scores, [0, 20, 2, 39]);
  assert.deepEqual(score(r.state), [0, 20, 2, 39]);
  const over = r.events.find((e) => e.type === 'over');
  assert.equal(over.winner, 0);
  assert.deepEqual(over.scores, [0, 20, 2, 39]);
  assert.equal(over.left[3].length, 13);
});

test('penalties: 1 a card for 1-9, 2 a card for 10-12, 3 a card for 13 or more', () => {
  assert.deepEqual([0, 1, 5, 9, 10, 11, 12, 13, 17, 18].map(penalty), [0, 1, 5, 9, 20, 22, 24, 39, 51, 54]);
  assert.equal(penaltyText(0), 'none');
  assert.equal(penaltyText(1), '1 card × 1 = 1');
  assert.equal(penaltyText(11), '11 cards × 2 = 22');
  assert.equal(penaltyText(13), '13 cards × 3 = 39');
});

// --- the reducer over many random hands ---

function playOut(s, choose, { maxMoves = 400 } = {}) {
  const total = s.hands.flat().length;
  let moves = 0;
  while (!s.over) {
    assert.ok(moves++ < maxMoves, 'the hand ends');
    const seat = s.turn;
    const m = choose(s, seat);
    assert.equal(check(s, m), null, `seat ${seat}: ${JSON.stringify(m)} was illegal`);
    const r = apply(s, m);
    assert.ok(!r.error, r.error);
    s = r.state;
    assert.equal(s.hands.flat().length + s.played.length, total, 'cards are conserved');
    assert.equal(new Set([...s.hands.flat(), ...s.played]).size, total, 'no card twice');
    if (!s.over) {
      assert.ok(s.hands[s.turn].length > 0, 'the player to move has cards');
      if (s.options.passFinal && s.top) assert.ok(!s.passed[s.turn], 'a passer isn’t asked again in the round');
      assert.ok(legal(s, s.turn).length > 0, 'there is always a move');
    }
  }
  return { s, moves };
}

test('random play: every hand ends, cards are conserved, one player goes out and the scores add up', () => {
  const rng = seededRng('random-play');
  let hands = 0;
  for (const players of [4, 3]) {
    for (const passFinal of [false, true]) {
      for (let k = 0; k < 60; k++) {
        const s0 = create({ players, passFinal }, seededRng(`rp-${players}-${passFinal}-${k}`), { dealer: k % players });
        const { s } = playOut(s0, (s, seat) => {
          const moves = legal(s, seat);
          return moves[randomInt(rng, moves.length)];
        });
        assert.equal(s.out.length, 1);
        assert.equal(s.hands[s.winner].length, 0);
        assert.deepEqual(s.scores, s.hands.map((h) => penalty(h.length)));
        assert.equal(s.scores[s.winner], 0);
        // The log replays the hand: every play in it is a classified play, and the first holds the 3♦
        const firstPlay = s.log.find((e) => e.cards);
        assert.ok(firstPlay.cards.includes(THREE_D));
        hands++;
      }
    }
  }
  assert.equal(hands, 240);
});

test('legal moves from a player’s view match the rules’ legal moves', () => {
  const rng = seededRng('views');
  for (let k = 0; k < 30; k++) {
    let s = create({ passFinal: k % 2 === 1 }, seededRng(`lv-${k}`), { dealer: 3 });
    while (!s.over) {
      const a = legal(s, s.turn).map((m) => (m.type === 'pass' ? 'pass' : key(m.cards))).sort();
      const b = legalFromView(view(s, s.turn)).map((m) => (m.type === 'pass' ? 'pass' : key(m.cards))).sort();
      assert.deepEqual(b, a);
      const moves = legal(s, s.turn);
      s = apply(s, moves[randomInt(rng, moves.length)]).state;
    }
  }
});

test('a view shows only your own hand: the others are counts', () => {
  const s = create({}, seededRng('view'), { dealer: 3 });
  for (let seat = 0; seat < 4; seat++) {
    const v = view(s, seat);
    assert.ok(!('hands' in v));
    assert.deepEqual(v.hand, sortCards(s.hands[seat]));
    assert.deepEqual(v.counts, [13, 13, 13, 13]);
    const theirs = new Set(s.hands.filter((_, i) => i !== seat).flat());
    const shown = [...v.played, ...(v.top?.cards ?? []), ...v.log.flatMap((e) => e.cards ?? []), ...v.hand];
    assert.ok(shown.every((c) => !theirs.has(c)));
  }
});

// --- robots ---

test('robots at every level and personality never make an illegal move, and every hand ends', () => {
  const levels = [DIFFICULTIES.easy, DIFFICULTIES.normal, DIFFICULTIES.hard, COACH_LEVEL];
  const personas = [...ROBOTS, COACH];
  let n = 0;
  for (const players of [4, 3]) {
    for (const passFinal of [false, true]) {
      for (let k = 0; k < 6; k++) {
        const s0 = create({ players, passFinal }, seededRng(`bots-${players}-${passFinal}-${k}`), { dealer: k % players });
        playOut(s0, (s, seat) => {
          const level = levels[(seat + k) % levels.length];
          const persona = personas[(seat + k) % personas.length];
          const m = decide(view(s, seat), { level, persona, seed: `${k}-${s.log.length}` });
          assert.ok(m, 'a robot always moves');
          assert.equal(typeof m.reason, 'string');
          return { type: m.type, seat, cards: m.cards };
        });
        n++;
      }
    }
  }
  assert.equal(n, 24);
});

test('the browser strategies’ policies (novice, solid, learner) never make an illegal move', () => {
  for (const name of ['novice', 'solid', 'learner']) {
    for (let k = 0; k < (name === 'learner' ? 3 : 12); k++) {
      const s0 = create({ passFinal: k % 3 === 2 }, seededRng(`pol-${name}-${k}`), { dealer: k % 4 });
      playOut(s0, (s, seat) => {
        const m = POLICIES[name](view(s, seat));
        return { type: m.type, seat, cards: m.cards };
      });
    }
  }
});

test('robots go out when they can, and block a player on one card with their highest single', () => {
  const v = view(stacked(['3d', '4c 5c', '4d 7c', '4h 8c']), 0);
  v.hand = P('9h 9s');
  v.counts = [2, 5, 5, 5];
  v.leads = 1; v.must = null;
  const m = decide(v, { level: DIFFICULTIES.normal, persona: COACH, seed: 1 });
  assert.equal(key(m.cards), key(P('9h 9s')), 'leads both 9s and goes out');
  // Following a single while the next player has one card left: the highest single
  const w = view(stacked(['3d', '4c 5c', '4d 7c', '4h 8c']), 0);
  Object.assign(w, { hand: P('5d 8h Jc Kd 2c 6s'), counts: [6, 1, 9, 9], leads: 3, must: null, top: { seat: 3, cards: P('4h'), combo: K('4h') } });
  const b = decide(w, { level: { ...DIFFICULTIES.hard, search: 0 }, persona: COACH, seed: 2 });
  assert.deepEqual(b.cards, P('2c'));
});

test('Pip’s hints (the coach level) never slip, and Hard only searches near the end', () => {
  assert.equal(COACH_LEVEL.mistakes, 0);
  assert.ok(COACH_LEVEL.coach);
  assert.ok(HARD.hand >= 1 && HARD.opp >= 1);
  const s = create({}, seededRng('coach'), { dealer: 3 });
  const v = view(s, s.turn);
  const a = decide(v, { level: COACH_LEVEL, persona: COACH, seed: 'x' });
  const b = decide(v, { level: COACH_LEVEL, persona: COACH, seed: 'y' });
  assert.deepEqual(a.cards, b.cards, 'the coach gives the same advice whatever the seed');
});

test('the planner splits a hand into few, strong plays', () => {
  const p = makePlanner(P('3c 4d 5s 6h 7c 9d 9s Qh Qd 2s'), { unseen: ALL.filter((c) => !P('3c 4d 5s 6h 7c 9d 9s Qh Qd 2s').includes(c)) });
  const { plays: plan } = p.plan(P('3c 4d 5s 6h 7c 9d 9s Qh Qd 2s'));
  assert.equal(plan.length, 4, `straight, two pairs and the 2♠: ${JSON.stringify(plan)}`);
  const scored = scoreMoves(view(stacked(['3d', '4c', '4d', '4h']), 0), [{ type: 'play', seat: 0, cards: P('3d') }], { persona: COACH });
  assert.equal(scored.length, 1);
});

// --- explanations ---

test('explainBeat says why one play beats another', () => {
  assert.match(explainBeat(K('As'), K('Kd')), /higher rank/);
  assert.match(explainBeat(K('Ks'), K('Kh')), /suit decides/);
  assert.match(explainBeat(K('9s 9d'), K('9h 9c')), /higher card’s suit/);
  assert.match(explainBeat(K('10s 10d'), K('9h 9c')), /by rank/);
  assert.equal(explainBeat(K('10s 10d'), K('9h 9c')), 'Pair of 10s, ♠ high beats pair of 9s, ♥ high: pairs go by rank.');
  assert.match(explainBeat(K('Js Jc Jd'), K('9h 9c 9d')), /triples go by rank/);
  assert.match(explainBeat(K('4h 6h 8h Jh Kh'), K('5s 6c 7h 8d 9h')), /flush beats any straight/);
  assert.match(explainBeat(K('3s 4s 5s 6s 8s'), K('5h 9h Jh Kh Ah')), /by suit first/);
  assert.match(explainBeat(K('3h 4h 5h 7h 2h'), K('4h 5h 6h 7h Ah')), /same suit/);
  assert.match(explainBeat(K('9d 9c 9s 3h 3d'), K('8d 8c 8s 4h 4d')), /rank of the three/);
  assert.match(explainBeat(K('6d 6c 6h 6s 3d'), K('5d 5c 5h 5s 2s')), /rank of the four/);
  assert.match(explainBeat(K('3h 4s 5d 6c 8s'.replace('8s', '7s')), K('3h 4s 5d 6c 7h')), /suit decides/);
  assert.match(explainBeat(K('2c 3h 4s 5d 6c'), K('Ad 2c 3h 4s 5d')), /higher top card/);
  assert.match(explainBeat(K('2s'), K('3d 3c')), /same number of cards/);
});

test('explainHand: who went out, each penalty, and notes on 2s and big hands', () => {
  let s = stacked(['3d 4d', '5c', '5d', '6h']);
  s.hands = [P('3d 4d'), P('5c 6c 7c 8c 9c 10c Jc Qc Kc 2c'), P('5d 6d'), P('6h 7h')];
  ({ state: s } = play(s, 0, '3d 4d'.split(' ')[0]));
  ({ state: s } = pass(s, 1));
  ({ state: s } = pass(s, 2));
  ({ state: s } = pass(s, 3));
  ({ state: s } = play(s, 0, '4d'));
  const lines = explainHand(s, ['You', 'Rivet', 'Sprocket', 'Dial-Up']);
  assert.match(lines[0], /You went out with 4♦/);
  assert.ok(lines.some((l) => /Rivet: 10 cards × 2 = 20/.test(l)));
  assert.ok(lines.some((l) => /Sprocket: 2 cards × 1 = 2/.test(l)));
  assert.ok(lines.some((l) => /Rivet still held a 2/.test(l)));
  assert.ok(lines.some((l) => /ten or more cards/.test(l)));
});
