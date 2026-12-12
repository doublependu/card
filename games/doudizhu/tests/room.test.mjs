// Dou Dizhu in a room: room.js's masking passes the shared property tests (shared/tests/room-props.mjs), with the landlord's cards shown
// to everyone and (the house rule) to the landlord alone; the face-up card stays known; a thrown-in deal doesn't count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOM } from '../src/room.js';
import { roomProperties } from '../../../shared/tests/room-props.mjs';
import { Aliases } from '@card/shared/net/alias.js';
import { startViews, maskUpdate } from '@card/shared/net/mask.js';
import { createNet } from '@card/shared/net/state.js';
import { seededRng, shuffle } from '@card/shared/rules/deck.js';

test('nothing leaks, your choices are the same, every page keeps up', () => {
  assert.deepEqual(roomProperties(ROOM, { hands: 14, options: { reveal: true }, seed: 'ddz' }), []);
});

test('the landlord’s cards seen by the landlord only: the same', () => {
  assert.deepEqual(roomProperties(ROOM, { hands: 10, options: { reveal: false }, seed: 'ddz-hidden' }), []);
});

/** A hand to the end of its auction: seat `lord` bids 3 at once */
function auction(reveal, seed) {
  const rng = seededRng(seed);
  const full = ROOM.create({ reveal }, rng, { deck: shuffle(ROOM.cards(), rng), dealer: 2 });
  const aliases = new Aliases(seededRng(`${seed}-a`));
  const views = startViews(ROOM, full, aliases);
  const lord = full.turn;
  const r = ROOM.apply(full, { type: 'bid', seat: lord, bid: 3 });
  const u = new Map([-1, 0, 1, 2].map((v) => [v, maskUpdate(ROOM, r.state, r.events, v, aliases, views.get(v))]));
  return { full, views, r, u, lord };
}

test('the face-up card is known in its holder’s hand on every page, and the landlord’s cards are stand-ins until the auction ends', () => {
  const { full, views } = auction(true, 'marker');
  for (const v of [-1, 0, 1, 2]) {
    assert.ok(views.get(v).hands[full.first].includes(full.marker), `viewer ${v} knows who has the face-up card`);
    assert.ok(views.get(v).kitty.every((c) => !full.kitty.includes(c) || ROOM.hidden(full, v).includes(c)));
    assert.notDeepEqual(views.get(v).kitty, full.kitty, `viewer ${v} doesn’t see the landlord’s cards yet`);
  }
});

test('the landlord’s cards turn up for all, or (the house rule) for the landlord alone', () => {
  const open = auction(true, 'kitty');
  for (const v of [-1, 0, 1, 2]) assert.deepEqual(open.u.get(v).state.kitty, open.full.kitty, `viewer ${v} sees them`);
  const shut = auction(false, 'kitty');
  assert.deepEqual(shut.u.get(shut.lord).state.kitty, shut.full.kitty, 'the landlord sees them');
  for (const v of [-1, 0, 1, 2]) if (v !== shut.lord) assert.notDeepEqual(shut.u.get(v).state.kitty, shut.full.kitty, `viewer ${v} doesn’t`);
});

test('the room’s match: a deal thrown in is on the sheet but doesn’t count towards its length', () => {
  const m = createNet({ players: 3, rules: { hands: 2 } }, ROOM).match;
  ROOM.addHand(m, [0, 0, 0]);
  ROOM.addHand(m, [4, -2, -2]);
  assert.equal(m.over, false);
  ROOM.addHand(m, [-2, 4, -2]);
  assert.equal(m.over, true);
  assert.equal(m.hands.length, 3);
  assert.deepEqual(m.totals, [2, 2, -4]);
});
