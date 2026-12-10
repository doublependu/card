// Go Fish's rules and robots: the deal, asking (handed over, Go fish, a lucky draw), books, playing on with no cards, both endings, the
// turn after Go fish, and invariants over many random games played by every difficulty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCards, rankOf, packs } from '@card/shared/cards/ids.js';
import { seededRng } from '@card/shared/rules/deck.js';
import { DIFFICULTIES, ROBOTS } from '@card/shared/bots/robots.js';
import { create, apply, legal, view, score, handSize, booksMade } from '../src/rules/fish.js';
import { decide, knowledge, chance, legalFromView } from '../src/bots/decide.js';

const C = (t) => parseCards(t);

/** A stacked game: hands as given (seat 0 first), the rest of the pack in the stock in `stock` order then the rest */
function stacked(hands, stock = '', options = {}) {
  const n = hands.length;
  const H = hands.map(C);
  const s = create({ players: n, ...options }, seededRng('x'), { deck: packs(1), dealer: n - 1 });
  s.hands = H;
  const used = new Set(H.flat());
  const top = C(stock);
  s.stock = [...top, ...packs(1).filter((c) => !used.has(c) && !top.includes(c))];
  s.books = Array.from({ length: n }, () => []);
  s.turn = 0;
  return s;
}

test('the deal: 7 cards each with 2 or 3 players, 5 with more; the dealer’s left starts', () => {
  for (const n of [2, 3, 4, 5, 6]) {
    const s = create({ players: n }, seededRng(`d${n}`), { dealer: 0 });
    const held = s.hands.reduce((a, h) => a + h.length, 0) + s.books.flat().length * 4;
    assert.equal(held, n * handSize(n));
    assert.equal(held + s.stock.length, 52);
    assert.equal(s.turn, 1 % n);
  }
});

test('asking: they hand over every card of the rank, and you go again; a book goes down at four', () => {
  const s = stacked(['7h 7s 7c Kd', 'Qs 7d 2c', 'As 3d'], '9c');
  assert.equal(legal(s, 0).length, 2 * 2, 'two ranks, two players');
  assert.equal(legal(s, 1).length, 0, 'not your turn');
  const r = apply(s, { type: 'ask', seat: 0, target: 1, rank: rankOf(C('7d')[0]) });
  assert.ok(!r.error, r.error);
  assert.deepEqual(r.events.map((e) => e.type), ['ask', 'give', 'book', 'turn']);
  assert.deepEqual(r.state.books[0], [rankOf(C('7d')[0])]);
  assert.deepEqual(r.state.hands[0], C('Kd'));
  assert.equal(r.state.turn, 0, 'you go again');
});

test('Go fish: you draw; a lucky draw goes again, any other passes to the left (or to the fisher, as a setting)', () => {
  const s = stacked(['7h Kd', 'Qs 2c', 'As 3d'], '7c 9h');
  const ask7 = { type: 'ask', seat: 0, target: 1, rank: rankOf(C('7h')[0]) };
  const lucky = apply(s, ask7);
  assert.deepEqual(lucky.events.map((e) => e.type), ['ask', 'gofish', 'fish', 'turn']);
  assert.equal(lucky.events[2].lucky, true);
  assert.equal(lucky.state.turn, 0);
  const s2 = stacked(['7h Kd', 'Qs 2c', 'As 3d'], '9h 7c');
  const miss = apply(s2, ask7);
  assert.equal(miss.events[2].lucky, false);
  assert.equal(miss.state.turn, 1);
  const fisher = apply(stacked(['7h Kd', 'Qs 2c', 'As 3d'], '9h', { after: 'fisher' }), { type: 'ask', seat: 0, target: 2, rank: rankOf(C('7h')[0]) });
  assert.equal(fisher.state.turn, 2, 'the turn goes to the player who said Go fish');
});

test('playing on: a player with no cards draws on their turn; the game ends when all 13 books are down', () => {
  const s = stacked(['7h', '7s 7c 7d', 'As 3d'], '');
  s.turn = 1;
  const r = apply(s, { type: 'ask', seat: 1, target: 0, rank: rankOf(C('7h')[0]) });
  assert.deepEqual(r.state.hands[0], []);
  assert.equal(r.state.books[1].length, 1);
  assert.equal(r.state.over, false);
  r.state.turn = 0;
  assert.deepEqual(legal(r.state, 0), [{ type: 'draw', seat: 0 }]);
  const d = apply(r.state, { type: 'draw', seat: 0 });
  assert.equal(d.state.hands[0].length, 1);
  assert.equal(d.state.turn, 1);
});

test('the quick ending: over as soon as a player runs out of cards', () => {
  const s = stacked(['7h', '7s 7c 7d', 'As 3d'], '', { ending: 'quick' });
  s.turn = 1;
  const r = apply(s, { type: 'ask', seat: 1, target: 0, rank: rankOf(C('7h')[0]) });
  assert.equal(r.state.over, true);
  assert.deepEqual(r.state.winners, [1]);
  assert.deepEqual(score(r.state), [0, 1, 0]);
});

test('what the asks tell the table: an ask shows a rank held; Go fish shows none; handed over moves them', () => {
  const s = stacked(['7h Kd', 'Qs 2c 3h', 'As 3d 7d'], '9h 9s');
  let st = apply(s, { type: 'ask', seat: 0, target: 1, rank: rankOf(C('7h')[0]) }).state; // Go fish, draws the 9h: Bo's turn
  st = apply(st, { type: 'ask', seat: 1, target: 2, rank: rankOf(C('3h')[0]) }).state; // Cy hands over the 3d
  const v = view(st, 2);
  const k = knowledge(v);
  const seven = rankOf(C('7h')[0]), three = rankOf(C('3h')[0]);
  assert.equal(k.has[0][seven], 1, 'Ada asked for 7s, so she holds one');
  assert.equal(k.none[1][seven], true, 'Bo said Go fish to 7s');
  assert.equal(k.has[1][three], 2, 'Bo asked for 3s and was handed one');
  assert.equal(chance(v, k, 0, seven), 1);
  assert.equal(chance(v, k, 1, seven), 0);
});

test('every difficulty plays whole games to the end with legal moves, and the cards always add up to 52', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    for (let g = 0; g < 30; g++) {
      const rng = seededRng(`${level}-${g}`);
      const n = 2 + (g % 5);
      let s = create({ players: n, ending: g % 4 === 3 ? 'quick' : 'all', after: g % 3 === 2 ? 'fisher' : 'left' }, rng, { dealer: g % n });
      let moves = 0;
      while (!s.over && moves < 2000) {
        const v = view(s, s.turn);
        assert.deepEqual(legalFromView(v), legal(s, s.turn));
        const m = decide(v, { level: DIFFICULTIES[level], persona: ROBOTS[s.turn % 6], seed: `${g}-${moves}` });
        const r = apply(s, m);
        assert.ok(!r.error, `${level} game ${g}: ${r.error}`);
        s = r.state;
        moves++;
        const total = s.hands.reduce((a, h) => a + h.length, 0) + s.stock.length + booksMade(s) * 4;
        assert.equal(total, 52);
      }
      assert.ok(s.over, `${level} game ${g} ends`);
      if (s.options.ending === 'all') assert.equal(booksMade(s), 13);
    }
  }
});
