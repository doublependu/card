// Tractor in a room: room.js's masking passes the shared property tests (shared/tests/room-props.mjs), the deal an open phase; the
// referee takes a declaration only once its cards have been dealt by the room's clock, and closes the deal only after the last call; the
// dealing page's robots declare as their cards come; the kitty is sealed to the starter and the buried eight shown at the end; the
// room's match moves the levels as offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOM, options, dealTime, closeTime, dealtBy, LEAD_MS } from '../src/room.js';
import { roomProperties } from '../../../shared/tests/room-props.mjs';
import { Aliases } from '@card/shared/net/alias.js';
import { startViews, maskUpdate, applyUpdate } from '@card/shared/net/mask.js';
import { createNet, netApply } from '@card/shared/net/state.js';
import { seededRng, shuffle } from '@card/shared/rules/deck.js';
import { rankOf } from '@card/shared/cards/ids.js';
import { dealTo } from '../src/rules/shengji.js';

test('random hands, the first and a later one: nothing leaks, your choices are the same, every page keeps up', () => {
  assert.deepEqual(roomProperties(ROOM, { hands: 4, options: options({ rules: {} }), seed: 'sj-first', leakEvery: 9, maxMoves: 200 }), []);
  assert.deepEqual(roomProperties(ROOM, { hands: 4, options: { ...options({ rules: {} }), level: 5, starter: 2 }, seed: 'sj-later', leakEvery: 9, maxMoves: 200 }), []);
});

const fresh = (seed, o = options({ rules: {} })) => {
  const rng = seededRng(seed);
  return ROOM.create(o, rng, { deck: shuffle(ROOM.cards(), rng), dealer: 1 });
};

test('the deal is one message, paced by the clock: a declaration counts once its cards have been dealt', () => {
  const start = 50000;
  // A later hand at level 5 (7s), so a 7 in someone's hand can be declared; find one and when it was dealt
  let full, seat, card, k;
  for (let i = 0; !card; i++) {
    full = fresh(`clock-${i}`, { ...options({ rules: {} }), level: 5, starter: 0 });
    k = full.deck.findIndex((c, j) => j < 100 && rankOf(c) === 5);
    if (k >= 0) { card = full.deck[k]; seat = dealTo(full, k); }
  }
  assert.equal(full.dealt, 100);
  assert.equal(full.hands[seat].length, 25);
  assert.equal(ROOM.turn(full), -1);
  assert.ok(ROOM.open(full));
  const m = { type: 'declare', seat, cards: [card] };
  assert.match(ROOM.apply(full, m, null, { ts: dealTime(start, k) - 1, start }).error, /reached you/);
  assert.equal(ROOM.apply(full, m, null, { ts: dealTime(start, k), start }).error, undefined);
  assert.match(ROOM.apply(full, m, null, { ts: closeTime(start) + 1, start }).error, /closed/);
  // The close: only after the last call
  assert.match(ROOM.apply(full, { type: 'close', seat: -1 }, null, { ts: closeTime(start) - 1, start }).error, /Still dealing/);
  const closed = ROOM.apply(full, { type: 'close', seat: -1 }, null, { ts: closeTime(start), start });
  assert.equal(closed.error, undefined);
  assert.equal(ROOM.open(closed.state), false);
  assert.equal(ROOM.turn(closed.state), 0);
  // And the table never deals a card by itself in a room
  assert.match(ROOM.apply(full, { type: 'deal' }).error, /clock/);
  // dealtBy: each seat's count by the clock
  assert.equal(dealtBy(full, 1, start, start + LEAD_MS), 1, 'the dealer’s seat takes the first card');
  assert.equal([0, 1, 2, 3].reduce((n, s) => n + dealtBy(full, s, start, dealTime(start, 99)), 0), 100);
});

test('the dealing page’s robots declare as their cards come, and the table closes the deal', () => {
  const start = 1000;
  let full = fresh('robots');
  const persona = () => ({ bidder: 1 });
  let declared = 0;
  for (let now = start; now <= closeTime(start) + 1000; now += 400) {
    const m = ROOM.openMove(full, { now, start, robots: [0, 1, 2, 3], persona });
    if (!m) continue;
    const r = ROOM.apply(full, m, null, { ts: now + 50, start });
    assert.equal(r.error, undefined, `${JSON.stringify(m)}: ${r.error}`);
    full = r.state;
    if (m.type === 'declare') declared++;
    if (m.type === 'close') break;
  }
  assert.equal(ROOM.open(full), false, 'the deal closed');
  assert.ok(declared > 0 || full.redeal, 'someone declared (or the first hand is dealt again)');
});

test('the kitty is sealed to the starter, and the buried eight are shown to everyone at the end', () => {
  let full = fresh('kitty', { ...options({ rules: {} }), level: 0, starter: 3 });
  const aliases = new Aliases(seededRng('a'));
  const pages = startViews(ROOM, full, aliases);
  const step = (m) => {
    const r = ROOM.apply(full, m);
    assert.equal(r.error, undefined, r.error);
    full = r.state;
    for (const [v, last] of pages) pages.set(v, applyUpdate(ROOM, last, maskUpdate(ROOM, full, r.events, v, aliases, last)));
    return r;
  };
  for (const [v, page] of pages) if (v !== -1) assert.deepEqual(page.hands[v], full.hands[v]);
  // Someone declares (else the kitty is turned up to name trumps, for everyone to see)
  const declare = [0, 1, 2, 3].flatMap((s) => ROOM.legal(full, s))[0];
  assert.ok(declare, 'a level card to declare');
  step(declare);
  step({ type: 'close', seat: -1 });
  assert.equal(full.flipped, null);
  const kitty = full.kitty;
  for (const [v, page] of pages) {
    const sees = kitty.every((c) => page.hands[3].includes(c));
    assert.equal(sees, v === 3, `viewer ${v} ${v === 3 ? 'sees' : 'doesn’t see'} the kitty in the starter’s hand`);
  }
  step(ROOM.legal(full, 3)[0]);
  const buried = full.buried;
  while (!full.over) step(ROOM.legal(full, full.turn)[0]);
  for (const [v, page] of pages) assert.deepEqual(page.buried, buried, `viewer ${v} sees the buried eight at the end`);
});

test('the room’s match: levels from the defenders’ points, the next starter takes the first card, a hand dealt again', () => {
  let net = createNet({ players: 4, rules: {} }, ROOM);
  const go = (op) => { const r = netApply(net, op, { pid: 'p1', ts: 1 }, { count: 108, game: ROOM }); assert.equal(r.error, null, r.error); net = r.net; };
  go({ t: 'seat', seat: 0, name: 'Ada' });
  go({ t: 'go' });
  assert.deepEqual(options(net.settings, net.match), { ...options({ rules: {} }), level: 0, starter: -1 });
  // Hand 1: nobody declared, dealt again by the next seat
  go({ t: 'start', no: 1, commits: Array(108).fill('0'.repeat(32)) });
  go({ t: 'rule', no: 1, k: 1, ev: [], shown: [], turn: -1, over: true, scores: [0, 0], result: { redeal: true } });
  assert.equal(net.match.dealer, 1);
  assert.equal(net.match.hands.length, 1);
  // Hand 2: seat 2 started, the defenders took 30: the declarers go up two, and seat 2's partner starts next
  go({ t: 'start', no: 2, commits: Array(108).fill('0'.repeat(32)) });
  go({ t: 'rule', no: 2, k: 1, ev: [], shown: [], turn: -1, over: true, scores: [0, 30], result: { starter: 2, level: 0, points: 30, trump: 1, kittyBonus: 0, multiplier: 0, penalties: 0 } });
  assert.deepEqual(net.match.levels, [2, 0]);
  assert.deepEqual(net.match.totals, [2, 0]);
  assert.equal(net.match.starter, 0);
  assert.equal(net.match.dealer, 0);
  assert.deepEqual(options(net.settings, net.match), { ...options({ rules: {} }), level: 2, starter: 0 });
});
