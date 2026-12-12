// Guandan in a room: room.js's masking passes the shared property tests (shared/tests/room-props.mjs) for a first hand (a card turned up
// in the deal) and for hands with tribute (double, single, and cancelled by both red jokers); the tribute cards stay known where they go;
// the room's match is Guandan's levels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOM, options } from '../src/room.js';
import { roomProperties } from '../../../shared/tests/room-props.mjs';
import { Aliases } from '@card/shared/net/alias.js';
import { startViews, maskUpdate, applyUpdate } from '@card/shared/net/mask.js';
import { createNet, netApply } from '@card/shared/net/state.js';
import { seededRng, shuffle } from '@card/shared/rules/deck.js';

test('a first hand: nothing leaks, your choices are the same, every page keeps up', () => {
  assert.deepEqual(roomProperties(ROOM, { hands: 3, options: {}, seed: 'gd-first', leakEvery: 5 }), []);
});

test('a double tribute after a 1-2, at level 5: the same', () => {
  assert.deepEqual(roomProperties(ROOM, { hands: 3, options: { level: 3, previous: [0, 2, 1, 3] }, seed: 'gd-double', leakEvery: 5 }), []);
});

test('a single tribute after a 1-3, with the "10 or lower" return: the same', () => {
  assert.deepEqual(roomProperties(ROOM, { hands: 3, options: { level: 6, previous: [1, 0, 3, 2], returnRule: 'ten' }, seed: 'gd-single', leakEvery: 5 }), []);
});

test('tribute cards are known in the hands that take them, on every page', () => {
  const o = { ...options({ rules: {} }), level: 2, previous: [0, 2, 1, 3] };
  // A deal where the tribute is paid (not cancelled by both red jokers)
  let full = null;
  for (let k = 0; full?.phase !== 'tribute'; k++) { const rng = seededRng(`tribute-${k}`); full = ROOM.create(o, rng, { deck: shuffle(ROOM.cards(), rng), dealer: 3 }); }
  const aliases = new Aliases(seededRng('a'));
  const pages = startViews(ROOM, full, aliases);
  while (full.phase === 'tribute') {
    const r = ROOM.apply(full, ROOM.legal(full, full.turn)[0]);
    full = r.state;
    for (const [v, last] of pages) pages.set(v, applyUpdate(ROOM, last, maskUpdate(ROOM, full, r.events, v, aliases, last)));
  }
  const t = full.tribute;
  for (const [v, page] of pages) {
    for (const g of t.given) assert.ok(page.hands[g.to].includes(g.card), `viewer ${v} knows the tribute ${g.card} went to seat ${g.to}`);
    for (const g of t.returned) assert.ok(page.hands[g.to].includes(g.card), `viewer ${v} knows ${g.card} came back to seat ${g.to}`);
  }
});

test('the first hand’s turned-up card is known in its holder’s hand on every page', () => {
  const rng = seededRng('turn-up');
  const full = ROOM.create(options({ rules: {} }), rng, { deck: shuffle(ROOM.cards(), rng), dealer: 3 });
  const views = startViews(ROOM, full, new Aliases(seededRng('a')));
  const holder = full.hands.findIndex((h) => h.includes(full.turnUp));
  for (const [v, page] of views) assert.ok(page.hands[holder].includes(full.turnUp), `viewer ${v}`);
});

test('the room’s match: levels from the finishing order, the declarers, and the next hand’s level and tribute', () => {
  let net = createNet({ players: 4, rules: {} }, ROOM);
  assert.deepEqual(net.match.levels, [0, 0]);
  const go = (op) => { const r = netApply(net, op, { pid: 'p1', ts: 1 }, { count: 108, game: ROOM }); assert.equal(r.error, null, r.error); net = r.net; };
  go({ t: 'seat', seat: 0, name: 'Ada' });
  go({ t: 'go' });
  go({ t: 'start', no: 1, commits: Array(108).fill('0'.repeat(32)) });
  // Seats 1 and 3 go out first and second: a 1-2, three levels for their team
  go({ t: 'rule', no: 1, k: 1, ev: [], shown: [], turn: 0, over: true, scores: [3, 1, 4, 2] });
  assert.deepEqual(net.match.levels, [0, 3]);
  assert.equal(net.match.declarers, 1);
  assert.deepEqual(net.match.previous, [1, 3, 0, 2]);
  assert.deepEqual(net.match.totals, [0, 3, 0, 3]);
  const o = options(net.settings, net.match);
  assert.equal(o.level, 3);
  assert.deepEqual(o.previous, [1, 3, 0, 2]);
  const rng = seededRng('next');
  const full = ROOM.create(o, rng, { deck: shuffle(ROOM.cards(), rng), dealer: net.match.dealer });
  assert.equal(full.level, 3);
  assert.ok(full.tribute, 'the next hand starts with tribute');
  assert.equal(full.options.level, undefined, 'the match’s level isn’t one of the hand’s options');
});
