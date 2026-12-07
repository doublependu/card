// Klondike's rules: the deal, building in the columns and on the foundations, the stock and its passes, the Windows-standard scoring,
// what a player sees, and the reducer's invariants over many random games.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  create, apply, legal, check, view, dealDeck, kRank, isRed, cardOf, fitsColumn, foundationFor, recyclesLeft, timeScore, canAutoComplete,
  autoMove, stuck, describe, facedown, onFoundations, reachableTalon, POINTS
} from '../src/rules/klondike.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { parseCard as C, parseCards } from '@card/shared/cards/ids.js';

/** A position: tab as [{ down: 'cards', up: 'cards' }], found as { suit letter: height }, waste bottom first, stock top first */
function position({ tab, found = {}, waste = '', stock = '', draw = 1, passes = 0 }) {
  const s = create({ draw, passes }, null, { seed: 1 });
  s.tab = tab.map((col) => [...parseCards(col.down ?? ''), ...parseCards(col.up ?? '')]);
  s.down = tab.map((col) => parseCards(col.down ?? '').length);
  while (s.tab.length < 7) { s.tab.push([]); s.down.push(0); }
  s.found = [[], [], [], []];
  Object.entries(found).forEach(([suit, n], k) => { for (let r = 1; r <= n; r++) s.found[k].push(cardOf(r, 'cdhs'.indexOf(suit))); });
  s.waste = parseCards(waste);
  s.stock = parseCards(stock).reverse();
  return s;
}
const play = (s, m) => { const r = apply(s, m); assert.ok(!r.error, r.error); return r; };

test('the deal: 1 to 7 cards in the columns, top cards up, 24 in the stock, every card once', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const s = create({ draw: 1 }, null, { seed });
    assert.deepEqual(s.tab.map((c) => c.length), [1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual(s.down, [0, 1, 2, 3, 4, 5, 6]);
    assert.equal(s.stock.length, 24);
    assert.equal(new Set([...s.tab.flat(), ...s.stock]).size, 52);
    assert.equal(s.points, 0);
  }
});

test('a deal number always deals the same cards, and different numbers differ', () => {
  assert.deepEqual(dealDeck(42), dealDeck(42));
  assert.notDeepEqual(dealDeck(42), dealDeck(43));
  assert.deepEqual(create({}, null, { seed: 7 }).tab, create({ draw: 3 }, null, { seed: 7 }).tab);
});

test('card helpers: ranks ace to king, colours', () => {
  assert.equal(kRank(C('As')), 1);
  assert.equal(kRank(C('Kh')), 13);
  assert.equal(kRank(C('10d')), 10);
  assert.equal(cardOf(1, 3), C('As'));
  assert.equal(cardOf(13, 2), C('Kh'));
  assert.ok(isRed(C('5h')) && isRed(C('5d')) && !isRed(C('5s')) && !isRed(C('5c')));
});

test('columns build down in alternating colours; only kings fill an empty column', () => {
  const s = position({ tab: [{ up: '8s' }, { up: '7h' }, { up: '7c' }, { up: 'Kd' }, {}, { up: 'Ah' }] });
  assert.ok(fitsColumn(s, C('7h'), 0));
  assert.ok(!fitsColumn(s, C('7c'), 0));
  assert.ok(!fitsColumn(s, C('6h'), 0));
  assert.ok(fitsColumn(s, C('Kd'), 4));
  assert.ok(!fitsColumn(s, C('Qd'), 4));
  assert.match(check(s, { type: 'move', src: 't2', at: 0, dst: 't0' }), /alternating colours/);
  assert.match(check(s, { type: 'move', src: 't1', at: 0, dst: 't4' }), /Only a king/);
  assert.match(check(s, { type: 'move', src: 't1', at: 0, dst: 't5' }), /Nothing goes on an ace/);
  const r = play(s, { type: 'move', src: 't1', at: 0, dst: 't0' });
  assert.deepEqual(r.state.tab[0], parseCards('8s 7h'));
  play(s, { type: 'move', src: 't3', at: 0, dst: 't4' });
});

test('runs move together; a face-down card turns when uncovered (+5)', () => {
  const s = position({ tab: [{ down: '2c 3c', up: '9h 8s 7d' }, { up: '10c' }] });
  assert.match(check(s, { type: 'move', src: 't0', at: 1, dst: 't1' }), /face down/);
  const r = play(s, { type: 'move', src: 't0', at: 2, dst: 't1' });
  assert.deepEqual(r.state.tab[1], parseCards('10c 9h 8s 7d'));
  assert.deepEqual(r.state.tab[0], parseCards('2c 3c'));
  assert.equal(r.state.down[0], 1);
  assert.equal(r.state.points, POINTS.turn);
  assert.deepEqual(r.events.map((e) => e.type), ['move', 'flip']);
  assert.equal(r.events[1].card, C('3c'));
});

test('foundations: an ace starts one, then up by suit; only single cards; aces may take any empty one', () => {
  const s = position({ tab: [{ up: 'Ah' }, { up: '2h' }, { up: '3h 2s' }], found: {} });
  const aceMoves = legal(s).filter((m) => m.type === 'move' && m.card === C('Ah') && m.dst[0] === 'f');
  assert.equal(aceMoves.length, 4);
  assert.match(check(s, { type: 'move', src: 't1', at: 0, dst: 'f0' }), /Only an ace/);
  let r = play(s, { type: 'move', src: 't0', at: 0, dst: 'f2' });
  assert.equal(foundationFor(r.state, C('2h')), 2);
  assert.equal(r.state.points, POINTS.tabToFound);
  r = play(r.state, { type: 'move', src: 't1', at: 0, dst: 'f2' });
  assert.match(check(r.state, { type: 'move', src: 't2', at: 0, dst: 'f2' }), /Only one card/);
  assert.match(check(r.state, { type: 'move', src: 't2', at: 1, dst: 'f2' }), /hearts|build up/);
});

test('scoring: waste to column 5, waste to foundation 10, foundation back to a column −15, never below 0', () => {
  let s = position({ tab: [{ up: '9s' }, { up: '4d' }], found: { c: 2, h: 7 }, waste: '8h 3c', stock: '' });
  assert.match(check(s, { type: 'move', src: 'f1', dst: 'f0' }), /already/);
  let r = play(s, { type: 'move', src: 'w', dst: 'f0' });
  assert.equal(r.state.points, 10);
  r = play(r.state, { type: 'move', src: 'w', dst: 't0' });
  assert.equal(r.state.points, 15);
  r = play(r.state, { type: 'move', src: 'f0', dst: 't1' });
  assert.equal(r.state.points, 0, '15 − 15');
  assert.equal(r.state.tally.foundToTab, 1);
  s = position({ tab: [{ up: '8c' }], found: { h: 7 } });
  r = play(s, { type: 'move', src: 'f0', dst: 't0' });
  assert.equal(r.state.points, 0, 'clamped at 0');
});

test('the stock: draw 1 turns one, draw 3 turns three (the third on top); the waste turns back over', () => {
  let s = position({ tab: [{ up: 'Kc' }], stock: '2c 3c 4c 5c' });
  let r = play(s, { type: 'draw' });
  assert.deepEqual(r.state.waste, [C('2c')]);
  s = position({ tab: [{ up: 'Kc' }], stock: '2c 3c 4c 5c', draw: 3 });
  r = play(s, { type: 'draw' });
  assert.deepEqual(r.state.waste, parseCards('2c 3c 4c'));
  assert.deepEqual(r.events[0].cards, parseCards('2c 3c 4c'));
  r = play(r.state, { type: 'draw' });
  assert.equal(r.state.stock.length, 0);
  assert.match(check(r.state, { type: 'draw' }), /turn the waste over/);
  r = play(r.state, { type: 'recycle' });
  assert.deepEqual(r.state.stock.slice().reverse(), parseCards('2c 3c 4c 5c'), 'the same order again');
  assert.equal(r.state.pass, 2);
});

test('turning the waste over costs 100 in draw 1, and 20 in draw 3 from the fourth pass', () => {
  let s = position({ tab: [{ up: 'Kc' }], waste: '2c', found: { h: 13 } });
  s.points = 300;
  let r = play(s, { type: 'recycle' });
  assert.equal(r.state.points, 200);
  s = position({ tab: [{ up: 'Kc' }], waste: '2c', draw: 3 });
  s.points = 100;
  const pts = [];
  for (let k = 0; k < 4; k++) {
    r = play(s, { type: 'recycle' });
    pts.push(r.state.points);
    s = play(r.state, { type: 'draw' }).state;
  }
  assert.deepEqual(pts, [100, 100, 80, 60]);
});

test('passes: 3 or 1 in Settings limit turning the waste over', () => {
  let s = position({ tab: [{ up: 'Kc' }], waste: '2c', passes: 1 });
  assert.equal(recyclesLeft(s), 0);
  assert.match(check(s, { type: 'recycle' }), /last pass/);
  assert.ok(!legal(s).some((m) => m.type === 'recycle'));
  s = position({ tab: [{ up: 'Kc' }], waste: '2c', passes: 3 });
  for (let k = 0; k < 2; k++) s = play(play(s, { type: 'recycle' }).state, { type: 'draw' }).state;
  assert.equal(s.pass, 3);
  assert.ok(check(s, { type: 'recycle' }));
  assert.equal(recyclesLeft(position({ tab: [], waste: '2c' })), Infinity);
});

test('the time: 2 points off every 10 seconds; a win over 30 seconds earns 700,000 ÷ seconds', () => {
  assert.deepEqual(timeScore(100, 25, false), { penalty: 4, bonus: 0, total: 96 });
  assert.deepEqual(timeScore(5, 60, false), { penalty: 12, bonus: 0, total: 0 });
  assert.deepEqual(timeScore(500, 200, true), { penalty: 40, bonus: 3500, total: 3960 });
  assert.equal(timeScore(500, 30, true).bonus, 0);
  assert.equal(timeScore(500, 30.7, true).bonus, 0, 'whole seconds, as the clock shows');
  assert.equal(timeScore(500, 31.2, true).bonus, Math.floor(700000 / 31));
});

test('winning, auto-complete and its moves', () => {
  const s = position({ tab: [{ up: 'Kc Qh' }, { up: 'Kh Qc' }, { up: 'Kd Qs' }, { up: 'Ks Qd' }], found: { c: 11, h: 11, d: 11, s: 11 } });
  assert.ok(canAutoComplete(s));
  let st = s;
  for (let k = 0; k < 8; k++) {
    const m = autoMove(st);
    assert.equal(m.dst[0], 'f');
    st = play(st, m).state;
  }
  assert.ok(st.won);
  assert.equal(onFoundations(st), 52);
  assert.deepEqual(legal(st), []);
  assert.ok(!canAutoComplete(position({ tab: [{ down: '2c', up: 'Kc' }] })));
  // Draw 3 with cards in the talon waits for them to be played by hand; draw 1 with unlimited passes can draw them itself
  const talon = { tab: [{ up: 'Kc' }], waste: '2c', found: {} };
  assert.ok(!canAutoComplete(position({ ...talon, draw: 3 })));
  assert.ok(canAutoComplete(position(talon)));
});

test('what a player sees: never a face-down card or the stock', () => {
  const s = create({}, null, { seed: 9 });
  const v = view(s);
  v.tab.forEach((col, i) => col.forEach((c, k) => assert.equal(c === null, k < s.down[i])));
  assert.equal(v.stockCount, 24);
  assert.ok(!('stock' in v));
});

test('stuck: nothing helps, and the stock brings up nothing that fits', () => {
  const s = position({ tab: [{ down: '2h', up: '9c' }, { down: '3d', up: '9s' }], stock: '4s 5h', found: {} });
  assert.ok(stuck(s));
  assert.ok(!stuck(position({ tab: [{ up: '9c' }], stock: '8h' })));
  assert.ok(!stuck(position({ tab: [{ up: '9c' }, { up: 'Ah' }] })));
  assert.equal(facedown(s), 2);
});

test('reachable stock cards: every card in draw 1, every third in draw 3 on the first pass', () => {
  const stock = '2c 3c 4c 5c 6c 7c';
  assert.equal(reachableTalon(position({ tab: [{ up: 'Kh' }], stock })).length, 6);
  const r3 = reachableTalon(position({ tab: [{ up: 'Kh' }], stock, draw: 3, passes: 1 }));
  assert.deepEqual(r3.sort((a, b) => a - b), parseCards('4c 7c').sort((a, b) => a - b));
});

test('moves in words', () => {
  const s = position({ tab: [{ up: '8s' }, { up: '9d 7h 6c' }, {}], waste: 'Ac' });
  assert.equal(describe(s, { type: 'move', src: 't1', at: 1, dst: 't0' }), 'the 7♥ and the card on it onto the 8♠');
  assert.equal(describe(s, { type: 'move', src: 'w', dst: 'f0' }), 'the A♣ to the foundations');
  assert.equal(describe(s, { type: 'draw' }), 'draw from the stock');
});

test('invariants over random games: every legal move applies, 52 cards always, points never negative', () => {
  for (let g = 0; g < 60; g++) {
    const rng = seededRng(`inv-${g}`);
    let s = create({ draw: g % 2 ? 3 : 1, passes: [0, 3, 1][g % 3] }, null, { seed: 5000 + g });
    for (let n = 0; n < 300 && !s.won; n++) {
      const moves = legal(s);
      if (!moves.length) break;
      for (const m of moves) assert.equal(check(s, m), null, JSON.stringify(m));
      const r = apply(s, moves[rng() % moves.length]);
      assert.ok(!r.error);
      s = r.state;
      assert.equal(s.tab.flat().length + s.stock.length + s.waste.length + s.found.flat().length, 52);
      assert.ok(s.points >= 0);
      s.tab.forEach((col, i) => assert.ok(!col.length || s.down[i] < col.length, 'a column’s top card is face up'));
    }
  }
});
