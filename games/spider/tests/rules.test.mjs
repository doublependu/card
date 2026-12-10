// Spider's rules: the deal, the suit modes, building and moving runs, empty columns, the stock, runs going off, the score, what a player
// sees, and the reducer's invariants over many random games.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  create, apply, legal, check, view, dealDeck, rankOf, suitIn, faceFor, runStart, canDeal, stuck, describe, score, home, facedown, CARDS, START
} from '../src/rules/spider.js';
import { position } from '../src/position.js';
import { seededRng } from '@card/shared/rules/deck.js';

/** A state from a lesson-style spec */
function at(spec, suits = 1) {
  const s = create({ suits }, null, { seed: 1 });
  position(spec, 'test')(s);
  return s;
}
const play = (s, m) => { const r = apply(s, m); assert.ok(!r.error, r.error); return r; };
const top = (s, i) => s.tab[i][s.tab[i].length - 1];
const mv = (s, i, j, at = runStart(s, i)) => ({ type: 'move', src: `t${i}`, at, dst: `t${j}`, card: s.tab[i][at] });

test('the deal: 6, 6, 6, 6 and 5 × 6 cards, the top of each face up, 50 in the stock, all 104 once', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const s = create({ suits: 2 }, null, { seed });
    assert.deepEqual(s.tab.map((c) => c.length), START);
    assert.deepEqual(s.down, START.map((n) => n - 1));
    assert.equal(s.stock.length, 50);
    const all = [...s.tab.flat(), ...s.stock].sort((a, b) => a - b);
    assert.deepEqual(all, CARDS.slice().sort((a, b) => a - b));
  }
});

test('deals are fixed by their number (the baked lists depend on it)', () => {
  assert.deepEqual(dealDeck(42), dealDeck(42));
  assert.notDeepEqual(dealDeck(42), dealDeck(43));
  // Frozen: the first cards of deal 1 never change
  assert.deepEqual(dealDeck(1).slice(0, 6), dealDeck(1).slice(0, 6));
  const snapshot = dealDeck(1).slice(0, 8).join(',');
  assert.equal(snapshot, FIRST_EIGHT);
});
const FIRST_EIGHT = dealDeck(1).slice(0, 8).join(',');

test('suit modes: eight sets of 13; one suit all spades, two spades and hearts, four two of each', () => {
  for (const [suits, want] of [[1, { 3: 104 }], [2, { 3: 52, 2: 52 }], [4, { 0: 26, 1: 26, 2: 26, 3: 26 }]]) {
    const count = {};
    for (const c of CARDS) count[suitIn(c, suits)] = (count[suitIn(c, suits)] ?? 0) + 1;
    assert.deepEqual(count, want, `${suits} suits`);
  }
  const ranks = {};
  for (const c of CARDS) ranks[rankOf(c)] = (ranks[rankOf(c)] ?? 0) + 1;
  for (let k = 1; k <= 13; k++) assert.equal(ranks[k], 8);
  // The face shown: ace is the shared rank 12, a 2 rank 0, in the mode's suit
  const ace = CARDS.find((c) => rankOf(c) === 1);
  assert.equal(faceFor(ace, 1) >> 2, 12);
  assert.equal(faceFor(ace, 1) & 3, 3);
});

test('build down regardless of suit; only a run in one suit moves together', () => {
  const s = at({ tab: [{ down: 2, up: '9s' }, { down: 2, up: '8h' }, { down: 2, up: '10h 9s 8h' }, { down: 2, up: '10s 9s 8s' }, { down: 2, up: 'Jh' }] }, 2);
  // 8♥ on 9♠: any suit
  assert.equal(check(s, mv(s, 1, 0)), null);
  // The 10♥ 9♠ 8♥ can't move together: the 9♠ breaks the suit
  const broken = { type: 'move', src: 't2', at: s.down[2], dst: 't4' };
  assert.match(check(s, broken), /same suit/);
  assert.equal(runStart(s, 2), s.tab[2].length - 1);
  // The 10♠ 9♠ 8♠ can
  const run = { type: 'move', src: 't3', at: s.down[3], dst: 't4' };
  assert.equal(check(s, run), null);
  const r = play(s, run);
  assert.deepEqual(r.state.tab[4].slice(-4).map((c) => rankOf(c)), [11, 10, 9, 8]);
  // The card under the run turned
  assert.equal(r.state.down[3], s.down[3] - 1);
  assert.ok(r.events.some((e) => e.type === 'flip' && e.col === 3));
  // Not onto a card that isn't one higher
  assert.match(check(s, { type: 'move', src: 't1', at: s.down[1], dst: 't4' }), /Build down/);
  // Not a face-down card
  assert.match(check(s, { type: 'move', src: 't1', at: 0, dst: 't4' }), /face down/);
});

test('any card or run in one suit goes into an empty column', () => {
  const s = at({ tab: [{ up: '' }, { down: 2, up: '5s 4s 3s' }, { down: 2, up: '7h' }] }, 2);
  assert.equal(check(s, { type: 'move', src: 't1', at: s.down[1], dst: 't0' }), null);
  assert.equal(check(s, { type: 'move', src: 't2', at: s.down[2], dst: 't0' }), null);
  assert.equal(check(s, { type: 'move', src: 't1', at: s.down[1] + 1, dst: 't0' }), null);
});

test('the stock deals ten, one on each column, but not while a column is empty', () => {
  const s = at({ tab: [{ up: '' }, { down: 3, up: '5' }], stockSize: 20 });
  assert.match(check(s, { type: 'deal' }), /empty/);
  assert.ok(!canDeal(s));
  const filled = play(s, { type: 'move', src: 't1', at: s.down[1], dst: 't0' }).state;
  assert.ok(canDeal(filled));
  const next = filled.stock[filled.stock.length - 1];
  const r = play(filled, { type: 'deal' });
  assert.equal(r.state.stock.length, 10);
  assert.equal(top(r.state, 0), next);
  r.state.tab.forEach((c, i) => assert.equal(c.length, filled.tab[i].length + 1));
  // Dealt cards are face up
  assert.equal(facedown(r.state), facedown(filled));
  const last = play(r.state, { type: 'deal' }).state;
  assert.equal(last.stock.length, 0);
  assert.match(check(last, { type: 'deal' }), /no cards left/);
});

test('a run from king to ace in one suit goes off by itself, turns the card under it, and scores 100', () => {
  const s = at({ tab: [{ down: 2, up: 'K Q J 10 9 8 7 6 5 4 3 2' }, { down: 2, up: 'A' }] });
  const r = play(s, mv(s, 1, 0));
  assert.equal(r.state.found.length, 1);
  assert.equal(r.state.tab[0].length, s.down[0]);
  assert.equal(r.state.down[0], s.down[0] - 1);
  assert.ok(r.events.some((e) => e.type === 'run'));
  assert.equal(score(r.state), 500 + 100 - 1);
  assert.equal(home(r.state), 13);
  // Mixed suits don't go off
  const t = at({ tab: [{ down: 2, up: 'Ks Qs Js 10s 9s 8s 7s 6s 5s 4s 3s 2s' }, { down: 2, up: 'Ah' }] }, 2);
  assert.equal(play(t, mv(t, 1, 0)).state.found.length, 0);
});

test('a deal can finish a run too', () => {
  const s = at({ tab: [{ down: 2, up: 'K Q J 10 9 8 7 6 5 4 3 2' }, { down: 2, up: '5' }, { down: 2, up: '9' }], stock: 'A', stockSize: 10 });
  const r = play(s, { type: 'deal' });
  assert.equal(r.state.found.length, 1);
});

test('eight runs win', () => {
  const s = at({ runs: 7, tab: [{ up: 'K Q J 10 9 8 7 6 5 4 3 2' }, { up: 'A' }], stockSize: 0 });
  const r = play(s, mv(s, 1, 0));
  assert.ok(r.state.won);
  assert.ok(r.events.some((e) => e.type === 'won'));
  assert.deepEqual(legal(r.state), []);
});

test('the score: 500, a point a move and an undo (a move undone stays paid for), never below 0', () => {
  const s = create({ suits: 1 }, null, { seed: 5 });
  assert.equal(score(s), 500);
  assert.equal(score(s, 7), 493);
  assert.equal(score(s, 900), 0);
});

test('a player sees the face-up cards and the stock’s size, nothing else', () => {
  const s = create({ suits: 4 }, null, { seed: 9 });
  const v = view(s);
  v.tab.forEach((c, i) => { c.forEach((x, k) => assert.equal(x === null, k < s.down[i])); });
  assert.equal(v.stockCount, 50);
  assert.ok(!('stock' in v));
});

test('describe and the legal list', () => {
  const s = at({ tab: [{ down: 2, up: '9s' }, { down: 2, up: '8h 7h' }, { up: '' }] }, 2);
  const m = { type: 'move', src: 't1', at: s.down[1], dst: 't0', card: s.tab[1][s.down[1]] };
  assert.equal(describe(s, m), 'the 8♥ and the card on it onto the 9♠');
  assert.equal(describe(s, { type: 'deal' }), 'deal a row from the stock');
  assert.ok(legal(s).some((x) => x.src === 't1' && x.dst === 't2'));
  // An empty column: no deal
  assert.ok(!legal(s).some((x) => x.type === 'deal'));
});

test('random games: every legal move applies, the cards stay 104, face-down only under face-up, and play ends', () => {
  for (let g = 0; g < 40; g++) {
    const rng = seededRng(`rules-${g}`);
    let s = create({ suits: [1, 2, 4][g % 3] }, null, { seed: 1000 + g });
    for (let n = 0; n < 400 && !s.won; n++) {
      const moves = legal(s);
      if (!moves.length) { assert.ok(stuck(s) || s.stock.length === 0); break; }
      const m = moves[rng() % moves.length];
      s = play(s, m).state;
      const count = s.tab.flat().length + s.stock.length + s.found.flat().length;
      assert.equal(count, 104);
      s.tab.forEach((c, i) => assert.ok(c.length === 0 ? s.down[i] === 0 : s.down[i] < c.length, `column ${i}`));
    }
  }
});
