// Big Two in a room: room.js's masking passes the shared property tests (shared/tests/room-props.mjs) for 3 and 4 players, with passing
// final for the round, and the spare card everyone saw stays known in its holder's hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOM } from '../src/room.js';
import { roomProperties } from '../../../shared/tests/room-props.mjs';
import { Aliases } from '@card/shared/net/alias.js';
import { startViews } from '@card/shared/net/mask.js';
import { createNet, netApply } from '@card/shared/net/state.js';
import { seededRng, shuffle } from '@card/shared/rules/deck.js';

for (const players of [3, 4]) {
  test(`${players} players: nothing leaks, your choices are the same, every page keeps up`, () => {
    assert.deepEqual(roomProperties(ROOM, { hands: players === 4 ? 12 : 8, options: { players }, seed: `big-two-${players}` }), []);
  });
}

test('passing final for the round: the same', () => {
  assert.deepEqual(roomProperties(ROOM, { hands: 6, options: { players: 4, passFinal: true }, seed: 'big-two-final' }), []);
});

test('three players: the spare card is known in its holder’s hand on every page; the rest are stand-ins', () => {
  const rng = seededRng('spare');
  const full = ROOM.create({ players: 3 }, rng, { deck: shuffle(ROOM.cards(), rng), dealer: 2 });
  const views = startViews(ROOM, full, new Aliases(seededRng('a')));
  const { card, to } = full.spare;
  for (const v of [-1, 0, 1, 2]) {
    assert.ok(views.get(v).hands[to].includes(card), `viewer ${v} knows where the spare card went`);
    const hidden = new Set(ROOM.hidden(full, v));
    for (let s = 0; s < 3; s++) if (s !== v) for (const c of views.get(v).hands[s]) assert.ok(c === card || hidden.has(c), 'a stand-in is a card this page can’t see');
  }
});

test('the room’s match: penalty points, and the lowest total wins', () => {
  let net = createNet({ players: 4, rules: { target: 10 } }, ROOM);
  assert.equal(net.match.lowWins, true);
  assert.equal(net.match.target, 10);
  const go = (op) => { const r = netApply(net, op, { pid: 'p1', ts: 1 }, { count: 52, game: ROOM }); assert.equal(r.error, null, r.error); net = r.net; };
  go({ t: 'seat', seat: 0, name: 'Ada' });
  go({ t: 'go' });
  go({ t: 'start', no: 1, commits: Array(52).fill('0'.repeat(32)) });
  go({ t: 'rule', no: 1, k: 1, ev: [], shown: [], turn: 0, over: true, scores: [0, 12, 4, 6] });
  assert.equal(net.match.over, true);
  assert.equal(net.match.winner, 0);
});
