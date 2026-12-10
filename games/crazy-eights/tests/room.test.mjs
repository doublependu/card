// Crazy Eights in a room: room.js's masking passes the shared property tests (shared/tests/room-props.mjs) for 2-5 players, with the
// party cards and "draw until you can play", and the stand-ins behave.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOM } from '../src/room.js';
import { roomProperties } from '../../../shared/tests/room-props.mjs';
import { Aliases } from '@card/shared/net/alias.js';
import { startViews } from '@card/shared/net/mask.js';
import { seededRng, shuffle } from '@card/shared/rules/deck.js';

for (const players of [2, 3, 4, 5]) {
  test(`${players} players: nothing leaks, your choices are the same, every page keeps up`, () => {
    assert.deepEqual(roomProperties(ROOM, { hands: players === 4 ? 16 : 8, options: { players }, seed: `eights-${players}` }), []);
  });
}

test('party cards and drawing until you can play: the same', () => {
  assert.deepEqual(roomProperties(ROOM, { hands: 10, options: { players: 4, party: true, draw: 'until' }, seed: 'eights-party' }), []);
});

test('a page holds its own hand and the discard as they are, and stand-ins from among the cards it can’t see', () => {
  const rng = seededRng('stand-ins');
  const full = ROOM.create({ players: 4 }, rng, { deck: shuffle(ROOM.cards(), rng), dealer: 3 });
  const aliases = new Aliases(seededRng('a'));
  const views = startViews(ROOM, full, aliases);
  const mine = views.get(1);
  assert.deepEqual(mine.hands[1], full.hands[1]);
  assert.deepEqual(mine.discard, full.discard);
  const hidden = new Set(ROOM.hidden(full, 1));
  const shown = [...mine.hands[0], ...mine.hands[2], ...mine.hands[3], ...mine.stock];
  assert.equal(new Set(shown).size, shown.length, 'one stand-in per card');
  for (const c of shown) assert.ok(hidden.has(c), 'a stand-in is a card this page can’t see');
  const watcher = views.get(-1);
  assert.ok(watcher.hands.every((h, s) => h.every((c) => hidden.has(c) || full.hands[1].includes(c))), 'a page without a seat sees no hand');
});
