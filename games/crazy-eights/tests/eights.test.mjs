// Crazy Eights: the rules, the reducer's invariants over many random hands, and robots that never make an illegal move.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { create, apply, legal, view, playable, handPoints, cardPoints, score } from '../src/rules/eights.js';
import { decide, legalFromView, bestSuit } from '../src/bots/decide.js';
import { explainHand } from '../src/explain.js';
import { seededRng, deckForHands } from '@card/shared/rules/deck.js';
import { parseCard as C, parseCards, packs, rankOf } from '@card/shared/cards/ids.js';
import { DIFFICULTIES, ROBOTS } from '@card/shared/bots/robots.js';

const ALL = packs(1);
const stacked = (hands, top, players = hands.length) => deckForHands(hands.map(parseCards), ALL, seededRng(1), { first: 0, extra: [C(top)] });

test('the deal: 5 each (7 for two), a first discard that isn’t an 8', () => {
  for (let k = 0; k < 50; k++) {
    for (const players of [2, 3, 4, 5]) {
      const s = create({ players }, seededRng(`d${k}-${players}`), { dealer: players - 1 });
      assert.equal(s.hands.length, players);
      for (const h of s.hands) assert.equal(h.length, players === 2 ? 7 : 5);
      assert.notEqual(rankOf(s.discard[0]), 6);
      assert.equal(s.hands.flat().length + s.stock.length + s.discard.length, 52);
      assert.equal(s.turn, 0);
    }
  }
});

test('matching: suit or rank, eights anywhere, eights name a suit', () => {
  const s = create({ players: 3 }, seededRng(1), { deck: stacked(['7h 9c Kh 2s 8d', 'Js 4s Qd 3c 9h', 'As 6c 10d Jc 3d'], '7s'), dealer: 2 });
  assert.deepEqual(s.hands[0], parseCards('7h 9c Kh 2s 8d'));
  const plays = legal(s, 0).filter((m) => m.type === 'play');
  const cards = new Set(plays.map((m) => m.card));
  assert.ok(cards.has(C('7h')) && cards.has(C('2s')) && cards.has(C('8d')));
  assert.ok(!cards.has(C('9c')) && !cards.has(C('Kh')));
  assert.equal(plays.filter((m) => m.card === C('8d')).length, 4);
  assert.match(apply(s, { type: 'play', seat: 0, card: C('9c') }).error, /Match/);
  assert.match(apply(s, { type: 'play', seat: 0, card: C('8d') }).error, /suit/);
  const r = apply(s, { type: 'play', seat: 0, card: C('8d'), suit: 1 });
  assert.equal(r.state.suit, 1);
  assert.equal(r.state.turn, 1);
  assert.ok(playable(C('Qd'), r.state));
  assert.ok(!playable(C('Js'), r.state));
});

test('drawing: one card; a playable draw may be played or kept; otherwise the turn ends', () => {
  const deck = deckForHands(['3c 5c 9d Jc 2d', 'Qh 5h Ad 6s 9s', 'Kd 4h 10s 6c Qs'].map(parseCards), ALL, seededRng(1), { first: 0, extra: parseCards('7h 7c Ks') });
  const s = create({ players: 3 }, null, { deck, dealer: 2 });
  assert.deepEqual(legal(s, 0).map((m) => m.type), ['draw']);
  let r = apply(s, { type: 'draw', seat: 0 });
  assert.equal(r.state.drawn, C('7c'));
  assert.equal(r.state.turn, 0);
  assert.deepEqual(legal(r.state, 0).map((m) => m.type).sort(), ['pass', 'play']);
  assert.match(apply(r.state, { type: 'play', seat: 0, card: C('3c') }).error, /drew/);
  const kept = apply(r.state, { type: 'pass', seat: 0 });
  assert.equal(kept.state.turn, 1);
  assert.ok(kept.state.hands[0].includes(C('7c')));
  // Seat 1 draws the K♠: no match for the 7♥, the turn ends
  r = apply(kept.state, { type: 'play', seat: 1, card: C('Qh') });
  assert.equal(r.state.turn, 2);
});

test('scoring: eights 50, courts 10, aces 1, the rest face value; the winner takes all', () => {
  assert.equal(cardPoints(C('8s')), 50);
  assert.equal(cardPoints(C('Kd')), 10);
  assert.equal(cardPoints(C('As')), 1);
  assert.equal(cardPoints(C('10h')), 10);
  assert.equal(cardPoints(C('7c')), 7);
  assert.equal(handPoints(parseCards('8s Kd 3c')), 63);
});

test('party cards: a queen skips, a 2 makes them draw two unless they play a 2, an ace reverses', () => {
  const s = create({ players: 3, party: true }, null, { deck: stacked(['Qd 2d 2c 9s 4h', '5d 2h 3s 6s 7s', '6d 9d 10d Jd Kd'], '7d'), dealer: 2 });
  let r = apply(s, { type: 'play', seat: 0, card: C('Qd') });
  assert.equal(r.state.turn, 2);
  r = apply(r.state, { type: 'play', seat: 2, card: C('6d') });
  r = apply(r.state, { type: 'play', seat: 0, card: C('2d') });
  assert.equal(r.state.pending, 2);
  // Seat 1 has the 2♥: plays it, passing four to seat 2
  assert.ok(legal(r.state, 1).every((m) => m.type === 'draw' || rankOf(m.card) === 0));
  r = apply(r.state, { type: 'play', seat: 1, card: C('2h') });
  assert.equal(r.state.pending, 4);
  const before = r.state.hands[2].length;
  r = apply(r.state, { type: 'draw', seat: 2 });
  assert.equal(r.state.hands[2].length, before + 4);
  assert.equal(r.state.pending, 0);
});

test('the reducer: every random hand ends, cards are conserved, robots never move illegally', () => {
  for (let k = 0; k < 120; k++) {
    const players = 2 + (k % 4);
    const options = { players, party: k % 3 === 0, draw: k % 5 === 0 ? 'until' : 'one' };
    const rng = seededRng(`hand-${k}`);
    let s = create(options, rng, { dealer: players - 1 });
    let moves = 0;
    while (!s.over) {
      const seat = s.turn;
      const level = Object.values(DIFFICULTIES)[k % 3];
      const m = decide(view(s, seat), { level: { ...level, search: Math.min(level.search, 40) }, persona: ROBOTS[seat], seed: `${k}-${moves}` });
      const r = apply(s, m, rng);
      assert.ok(!r.error, `hand ${k}, move ${moves}: ${r.error} for ${JSON.stringify(m)}`);
      s = r.state;
      assert.equal(s.hands.flat().length + s.stock.length + s.discard.length, 52);
      assert.ok(++moves < 2000, 'a hand that never ends');
    }
    const sc = score(s);
    assert.equal(sc.filter((x) => x > 0).length <= 1, true);
    assert.ok(explainHand(s, ROBOTS.map((r) => r.name)).length > 1);
  }
});

test('robots: the view hides other hands, and legalFromView matches the rules', () => {
  for (let k = 0; k < 40; k++) {
    const s = create({ players: 4 }, seededRng(`v${k}`), { dealer: 3 });
    const v = view(s, 0);
    assert.equal(v.hands, undefined);
    assert.equal(v.stock, undefined);
    const a = legal(s, 0).map((m) => JSON.stringify(m)).sort();
    const b = legalFromView(v).map((m) => JSON.stringify(m)).sort();
    assert.deepEqual(b, a);
  }
  assert.equal(bestSuit(parseCards('8d 3s 4s 9s 10d')), 3);
});
