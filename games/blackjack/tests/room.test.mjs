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
