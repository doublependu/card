// Bridge in a room: room.js's masking passes the shared property tests (shared/tests/room-props.mjs); dummy shows after the opening lead
// on every page; the declarer's play on dummy's turn is dummy's; the referee checks claims; the room's match scores a Chicago (in rounds
// of four deals) and a rubber as offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROOM, options, vulOf } from '../src/room.js';
import { roomProperties } from '../../../shared/tests/room-props.mjs';
import { Aliases } from '@card/shared/net/alias.js';
import { startViews, maskUpdate, applyUpdate } from '@card/shared/net/mask.js';
import { createNet, netApply } from '@card/shared/net/state.js';
import { seededRng, shuffle } from '@card/shared/rules/deck.js';
import { setContract } from '../src/rules/bridge.js';
import { makeCard } from '@card/shared/cards/ids.js';

test('random deals: nothing leaks, your choices are the same, every page keeps up', () => {
  assert.deepEqual(roomProperties(ROOM, { hands: 12, options: options({ rules: {} }), seed: 'bridge', leakEvery: 4 }), []);
});

/** A deal that reaches the play: the first one whose random auction doesn't pass out, played by the first legal move */
function playToLead(seed) {
  for (let k = 0; ; k++) {
    const rng = seededRng(`${seed}-${k}`);
    let full = ROOM.create(options({ rules: {} }), rng, { deck: shuffle(ROOM.cards(), rng), dealer: 2 });
    // Opening 1C and three passes
    for (const call of ['1C', 'P', 'P', 'P']) full = ROOM.apply(full, { type: 'call', seat: full.turn, call }).state;
    if (full.phase === 'play') return full;
  }
}

test('dummy shows to every page after the opening lead, and the declarer plays its cards', () => {
  let full = playToLead('dummy');
  const aliases = new Aliases(seededRng('a'));
  const pages = startViews(ROOM, full, aliases);
  const step = (m) => {
    const r = ROOM.apply(full, m);
    assert.equal(r.error, undefined, r.error);
    full = r.state;
    for (const [v, last] of pages) pages.set(v, applyUpdate(ROOM, last, maskUpdate(ROOM, full, r.events, v, aliases, last)));
    return r;
  };
  const dummy = full.dummy;
  for (const [v, page] of pages) if (v !== dummy) assert.notDeepEqual(page.hands[dummy], full.hands[dummy], `viewer ${v} doesn't see dummy before the lead`);
  step(ROOM.legal(full, ROOM.turn(full))[0]);
  for (const [v, page] of pages) assert.deepEqual(page.hands[dummy], full.hands[dummy], `viewer ${v} sees dummy after the lead`);
  // Dummy's turn: the room waits on the declarer, whose play (as the room logs it, with the declarer's seat) is dummy's
  while (full.turn !== full.dummy) step(ROOM.legal(full, ROOM.turn(full))[0]);
  assert.equal(ROOM.turn(full), full.declarer);
  const m = ROOM.legal(full, full.declarer)[0];
  const r = step({ ...m, seat: full.declarer });
  assert.equal(r.events[0].seat, dummy);
});

test('the referee refuses a claim that could fail, and accepts one that can’t', () => {
  const full = playToLead('claim');
  assert.match(ROOM.apply(full, { type: 'claim', seat: full.declarer, tricks: 13 }).error ?? '', /Not yet|start of a trick/);
  // North-South hold the top cards of every suit, in notrumps: once they win the opening lead, every card they hold is a winner
  const S = (r) => makeCard(r, 3), H = (r) => makeCard(r, 2), D = (r) => makeCard(r, 1), C = (r) => makeCard(r, 0);
  const hands = [
    [...[12, 11, 10, 9, 8, 7].map(S), ...[12, 11, 10, 9, 8, 7].map(H), D(12)],
    [...[6, 5, 4, 3].map(S), ...[6, 5, 4].map(H), ...[5, 4, 3].map(D), ...[4, 3, 2].map(C)],
    [...[11, 10, 9, 8, 7, 6].map(D), ...[12, 11, 10, 9, 8, 7, 6].map(C)],
    [...[2, 1, 0].map(S), ...[3, 2, 1, 0].map(H), ...[2, 1, 0].map(D), ...[5, 1, 0].map(C)]
  ];
  assert.equal(new Set(hands.flat()).size, 52);
  const rng = seededRng('stacked');
  const s = ROOM.create(options({ rules: {} }), rng, { deck: shuffle(ROOM.cards(), rng), dealer: 3 });
  s.hands = hands.map((h) => h.slice());
  s.deal = hands.map((h) => h.slice());
  setContract(s, { level: 7, strain: 4, declarer: 0 });
  // West leads; North-South win it, and the declarer (or dummy) is on lead: a claim of the other twelve holds
  let x = s;
  for (let i = 0; i < 4; i++) x = ROOM.apply(x, { ...ROOM.legal(x, ROOM.turn(x))[0], seat: ROOM.turn(x) }).state;
  assert.equal(x.won[0] + x.won[2], 1);
  assert.equal(ROOM.turn(x), 0);
  const ok = ROOM.apply(x, { type: 'claim', seat: 0, tricks: 12 });
  assert.equal(ok.error, undefined, ok.error);
  assert.deepEqual(ok.events.find((e) => e.type === 'claim').hands.flat().sort(), x.hands.flat().sort(), 'the cards still held ride on the claim');
  assert.equal(ROOM.faceUp(ok.state).length, 52);
  assert.deepEqual(ROOM.result(ok.state).tricks, 13);
});

/** A room net with four seats taken, ready to record rulings */
function room(rules) {
  let net = createNet({ players: 4, rules }, ROOM);
  const go = (op) => { const r = netApply(net, op, { pid: 'p1', ts: 1 }, { count: 52, game: ROOM }); assert.equal(r.error, null, r.error); net = r.net; };
  go({ t: 'seat', seat: 0, name: 'Ada' });
  go({ t: 'go' });
  return {
    get net() { return net; },
    deal(no, result) {
      go({ t: 'start', no, commits: Array(52).fill('0'.repeat(32)) });
      go({ t: 'rule', no, k: 1, ev: [], shown: [], turn: 0, over: true, scores: [0, 0], result });
    }
  };
}

test('the room’s Chicago: vulnerability and dealer by the deal, game bonuses, a passed-out deal dealt again by the same dealer, rounds of four', () => {
  const r = room({ deals: 8 });
  assert.equal(r.net.match.dealer, 2);
  assert.deepEqual(vulOf(r.net.match), [false, false]);
  // Deal 1: North-South make 4♠ (game, not vulnerable): 120 + 300
  r.deal(1, { contract: { level: 4, strain: 3, declarer: 0, doubled: 0 }, tricks: 10, honours: [] });
  assert.deepEqual(r.net.match.totals, [420, 0]);
  assert.equal(r.net.match.dealer, 3);
  assert.deepEqual(options(r.net.settings, r.net.match).vul, [false, true]);
  // Deal 2 passed out: the same dealer deals again, the vulnerability stays
  r.deal(2, { contract: null });
  assert.equal(r.net.match.dealer, 3);
  assert.equal(r.net.match.played, 1);
  assert.equal(r.net.match.hands.length, 2);
  // Deals 2-4, then the next Chicago starts with nobody vulnerable and North dealing
  for (let no = 3; no <= 5; no++) r.deal(no, { contract: { level: 1, strain: 4, declarer: 1, doubled: 0 }, tricks: 6, honours: [] });
  assert.equal(r.net.match.played, 4);
  assert.equal(r.net.match.over, false);
  assert.equal(r.net.match.dealer, 2);
  assert.deepEqual(vulOf(r.net.match), [false, false]);
  for (let no = 6; no <= 9; no++) r.deal(no, { contract: { level: 3, strain: 4, declarer: 0, doubled: 0 }, tricks: 9, honours: [{ seat: 0, what: 'all four aces', points: 150 }] });
  assert.equal(r.net.match.over, true);
  assert.equal(r.net.match.winner, 0);
  assert.equal(r.net.match.rows.length, 8);
  assert.ok(r.net.match.rows.at(-1).lines.some(([label]) => /Honours/.test(label)));
});

test('the room’s rubber: vulnerable after a game, over when a side has two', () => {
  const r = room({ scoring: 'rubber' });
  r.deal(1, { contract: { level: 4, strain: 2, declarer: 1, doubled: 0 }, tricks: 10, honours: [] });
  assert.deepEqual(vulOf(r.net.match), [false, true]);
  assert.equal(r.net.match.over, false);
  r.deal(2, { contract: { level: 3, strain: 4, declarer: 3, doubled: 0 }, tricks: 9, honours: [] });
  assert.equal(r.net.match.over, true);
  assert.equal(r.net.match.winner, 1);
});
