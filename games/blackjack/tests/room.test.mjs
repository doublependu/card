// Blackjack in a room: room.js's masking passes the shared property tests (shared/tests/room-props.mjs) for 1-5 seats and each rule
// set (the hole card and the shoe hidden from every page).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOM } from '../src/room.js';
import { roomProperties } from '../../../shared/tests/room-props.mjs';

for (const players of [1, 2, 3, 5]) {
  test(`${players} seat${players === 1 ? '' : 's'}: nothing leaks, your choices are the same, every page keeps up`, () => {
    assert.deepEqual(roomProperties(ROOM, { hands: 6, options: { players, decks: 2 }, seed: `bj-${players}` }), []);
  });
}

test('one deck, hit soft 17, surrender, no hole card: the same', () => {
  assert.deepEqual(roomProperties(ROOM, { hands: 6, options: { players: 3, decks: 1, h17: true, surrender: true, peek: false }, seed: 'bj-rules' }), []);
});

test('a hand that ends at the deal (the dealer’s blackjack): the deal’s ruling is the last, and every page gets the peek and the reveal', async () => {
  const { Referee } = await import('../../../shared/src/net/referee.js');
  const { seededRng } = await import('../../../shared/src/rules/deck.js');
  const options = { players: 3, decks: 2, h17: false, peek: true, surrender: false };
  let ref = null;
  for (let i = 0; i < 500 && !ref; i++) {
    const r = Referee.deal(ROOM, { options, dealer: 0, rng: seededRng(`bj-over-${i}`), no: 1 });
    if (r.full.over && r.full.dealer.cards.length === 2) ref = r;
  }
  assert.ok(ref, 'no deal in 500 ended at the deal');
  const first = ref.first();
  assert.equal(first.public.over, true);
  assert.equal(first.public.turn, -1);
  assert.equal(first.public.scores.length, 3);
  // The hole card is opened with the rest
  assert.ok(first.public.shown.some(([, c]) => c === ref.full.dealer.cards[1]));
  for (const [v, u] of first.updates) {
    assert.equal(u.state.dealer.hole, false, `viewer ${v}`);
    assert.deepEqual(u.state.dealer.cards, ref.full.dealer.cards, `viewer ${v}`);
    assert.deepEqual(u.state.dealtEvents.map((e) => e.type), ['peek', 'reveal', 'over'], `viewer ${v}`);
  }
});

test('a hand still to play: the deal’s ruling isn’t the last, and its events stay with the dealing page', async () => {
  const { Referee } = await import('../../../shared/src/net/referee.js');
  const { seededRng } = await import('../../../shared/src/rules/deck.js');
  const r = Referee.deal(ROOM, { options: { players: 2, decks: 2, peek: true }, dealer: 0, rng: seededRng('bj-on'), no: 1 });
  if (r.full.over) return;
  const first = r.first();
  assert.equal(first.public.over, false);
  for (const [, u] of first.updates) assert.equal(u.state.dealtEvents, undefined);
});
