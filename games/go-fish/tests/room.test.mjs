// Go Fish in a room: room.js's masking passes the shared property tests (shared/tests/room-props.mjs) for 2-6 players, with the quick
// ending and the turn going to the fisher, and cards handed over stay known where they went.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOM } from '../src/room.js';
import { roomProperties } from '../../../shared/tests/room-props.mjs';
import { Aliases } from '@card/shared/net/alias.js';
import { startViews, maskUpdate, applyUpdate } from '@card/shared/net/mask.js';
import { seededRng, shuffle } from '@card/shared/rules/deck.js';

for (const players of [2, 3, 4, 5, 6]) {
  test(`${players} players: nothing leaks, your choices are the same, every page keeps up`, () => {
    assert.deepEqual(roomProperties(ROOM, { hands: players === 4 ? 6 : 3, options: { players }, seed: `fish-${players}` }), []);
  });
}

test('the quick ending and the turn to the fisher: the same', () => {
  assert.deepEqual(roomProperties(ROOM, { hands: 4, options: { players: 4, ending: 'quick', after: 'fisher' }, seed: 'fish-quick' }), []);
});

test('a page holds the stand-ins for the others’ cards, and the real ids of the cards it saw handed over', () => {
  const rng = seededRng('stand-ins');
  const full = ROOM.create({ players: 3 }, rng, { deck: shuffle(ROOM.cards(), rng), dealer: 2 });
  const aliases = new Aliases(seededRng('a'));
  const views = startViews(ROOM, full, aliases);
  const hidden = new Set(ROOM.hidden(full, 2));
  assert.ok(views.get(2).hands[0].every((c) => hidden.has(c)), 'Ada’s cards are stand-ins on Cy’s page');
  // Ada asks Bo for a rank Bo holds, if there is one
  const seat = full.turn;
  const move = ROOM.legal(full, seat).find((m) => full.hands[m.target].some((c) => c >> 2 === m.rank)) ?? ROOM.legal(full, seat)[0];
  const r = ROOM.apply(full, move);
  const u = maskUpdate(ROOM, r.state, r.events, 2, aliases, views.get(2));
  const after = applyUpdate(ROOM, views.get(2), u);
  assert.ok(after, 'Cy’s page keeps up');
  for (const c of r.state.shown) assert.ok(after.hands.flat().includes(c), `${c}, handed over, is known on Cy’s page`);
});
