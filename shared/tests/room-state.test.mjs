// A card room without a server: the log reducer (net/state.js) and the dealing page's referee (net/referee.js), with Crazy Eights' room.js
// as the game. Every page applies every op in the log's order; the referee rules and each page rebuilds its masked state from its own
// updates. Checks the seats, the deal's commitments, stale and foreign moves, a ruling whose card doesn't open its commitment, the clock's
// grace, Next hand, a voided hand dealt again, and the match's score.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNet, netApply, seatOf, waitingFor, nextHandAt, nextNo, canDeal, VOID_MS, READY_MS, START_GRACE } from '../src/net/state.js';
import { Referee } from '../src/net/referee.js';
import { applyUpdate } from '../src/net/mask.js';
import { same } from '../src/net/diff.js';
import { seededRng, randomInt } from '../src/rules/deck.js';
import { ROOM } from '../../games/crazy-eights/src/room.js';

/** A room's log: ops applied in order, with the sender and the server's time */
function room(settings) {
  let net = createNet(settings, ROOM);
  let ts = 1000;
  const count = 52;
  return {
    get net() { return net; },
    op(pid, op, dt = 100) {
      ts += dt;
      const r = netApply(net, op, { pid, ts }, { count });
      if (!r.error) net = r.net;
      return r.error;
    },
    get ts() { return ts; }
  };
}

test('seats, the table screen and Deal from my page', () => {
  const r = room({ players: 4, seconds: 30, robots: true });
  assert.equal(r.op('ada', { t: 'seat', seat: 0, name: 'Ada' }), null);
  assert.equal(r.op('bo', { t: 'seat', seat: 0, name: 'Bo' }), 'taken');
  assert.equal(r.op('ada', { t: 'seat', seat: 1, name: 'Ada' }), 'already seated');
  assert.equal(r.op('bo', { t: 'seat', seat: 2, name: 'Bo<script>' }), null);
  assert.equal(r.net.names[2], 'Boscript');
  assert.equal(r.op('tv', { t: 'screen' }), null);
  assert.equal(r.op('bo', { t: 'screen' }), 'leave your seat first');
  assert.equal(r.op('bo', { t: 'dealer' }), null);
  assert.equal(r.net.dealer, 'bo');
  assert.equal(r.op('bo', { t: 'leave', seat: 2 }), null);
  assert.equal(r.net.dealer, null, 'leaving your seat stops your page dealing');
  assert.equal(seatOf(r.net, 'ada'), 0);
  assert.ok(!canDeal(r.net), 'not before someone presses Deal');
  assert.equal(r.op('zed', { t: 'go' }), 'only players start and stop the game');
  assert.equal(r.op('ada', { t: 'go' }), null);
  assert.ok(canDeal(r.net));
  const solo = room({ players: 3, robots: false });
  solo.op('ada', { t: 'seat', seat: 0, name: 'Ada' });
  solo.op('ada', { t: 'go' });
  assert.ok(!canDeal(solo.net), 'without robots every seat needs a player');
});

test('a hand: the deal, moves, rulings, every page keeping up, and the score', () => {
  const r = room({ players: 3, seconds: 30, robots: true, rules: { target: 100 } });
  r.op('ada', { t: 'seat', seat: 0, name: 'Ada' });
  r.op('bo', { t: 'seat', seat: 1, name: 'Bo' });
  const rng = seededRng('room');
  const ref = Referee.deal(ROOM, { options: { players: 3 }, dealer: 2, rng, no: 1 });
  assert.equal(r.op('bo', { t: 'start', no: 2, commits: ref.commits }), 'wrong hand');
  assert.equal(r.op('ada', { t: 'start', no: 1, commits: ref.commits.slice(1) }), 'bad commitments');
  assert.equal(r.op('ada', { t: 'start', no: 1, commits: ref.commits }), null);
  assert.equal(r.net.hand.turnTs, r.ts + START_GRACE, 'the first clock waits for the deal to be drawn');
  const first = ref.first();
  assert.equal(r.op('ada', { t: 'rule', no: 1, k: 1, ...first.public }), null);
  // Each viewer's page starts from its whole state, then rebuilds every update
  const pages = new Map([...first.updates].map(([v, u]) => [v, u.state]));
  const pick = seededRng('moves');
  let guard = 0;
  while (!r.net.hand.over && guard++ < 500) {
    const seat = r.net.hand.turn;
    const owner = r.net.owners[seat];
    const sender = owner ?? 'ada'; // the dealing page moves for robots
    const moves = ROOM.legal(pages.get(seat), seat);
    const m = moves[randomInt(pick, moves.length)];
    if (guard === 3) {
      assert.equal(r.op(owner === 'bo' ? 'ada' : 'bo', { t: 'move', no: 1, k: r.net.hand.k, seat: owner ? seat : (seat + 1) % 3, m }), owner ? 'not your seat' : 'not their turn');
      assert.equal(r.op(sender, { t: 'move', no: 1, k: r.net.hand.k - 1, seat, m }), 'stale');
    }
    assert.equal(r.op(sender, { t: 'move', no: 1, k: r.net.hand.k, seat, m }), null);
    const res = ref.rule(m);
    assert.ok(!res.error, res.error);
    if (res.public.shown.length && guard < 20) {
      const forged = res.public.shown.map(([pos, c, salt]) => [pos, (c + 1) % 52, salt]);
      assert.equal(r.op('ada', { t: 'rule', no: 1, k: r.net.hand.k + 1, ...res.public, shown: forged }), 'a card doesn’t match the deal');
    }
    assert.equal(r.op('bo', { t: 'rule', no: 1, k: r.net.hand.k + 1, ...res.public }), 'not the dealing page');
    assert.equal(r.op('ada', { t: 'rule', no: 1, k: r.net.hand.k + 1, ...res.public }), null);
    for (const [v, u] of res.updates) {
      const next = applyUpdate(ROOM, pages.get(v), u);
      assert.ok(next && same(next, ref.last.get(v)), `viewer ${v} keeps up`);
      pages.set(v, next);
    }
  }
  assert.ok(r.net.hand.over, 'the hand ends');
  assert.equal(r.net.match.hands.length, 1);
  assert.deepEqual(r.net.match.totals, ROOM.scores(ref.full));
  // Next hand: it waits on the players here who haven't pressed it, or READY_MS
  assert.deepEqual(waitingFor(r.net, new Set(['ada', 'bo'])), [0, 1]);
  assert.equal(nextHandAt(r.net, new Set(['ada', 'bo'])), r.net.hand.endTs + READY_MS);
  r.op('ada', { t: 'ready', no: 1, seat: 0 });
  r.op('bo', { t: 'ready', no: 1, seat: 1 });
  assert.deepEqual(waitingFor(r.net), []);
  assert.ok(nextHandAt(r.net) < r.net.hand.endTs + READY_MS);
  assert.equal(nextNo(r.net), 2);
});

test('a dealing page that goes quiet: the hand is voided after VOID_MS and dealt again with the same number', () => {
  const r = room({ players: 2, robots: true });
  r.op('ada', { t: 'seat', seat: 0, name: 'Ada' });
  const ref = Referee.deal(ROOM, { options: { players: 2 }, dealer: 1, rng: seededRng('v'), no: 1 });
  r.op('bo', { t: 'start', no: 1, commits: ref.commits });
  r.op('bo', { t: 'rule', no: 1, k: 1, ...ref.first().public });
  // On Ada's turn the hand waits on her, not the dealing page: her move then waits for a ruling that doesn't come
  if (r.net.hand.turn === 0) {
    assert.equal(r.op('ada', { t: 'void', no: 1 }, VOID_MS), 'too early', 'a player thinking doesn’t void the hand');
    assert.equal(r.op('ada', { t: 'move', no: 1, k: 1, seat: 0, m: ROOM.legal(ref.full, 0)[0] }), null);
  }
  assert.equal(r.op('ada', { t: 'void', no: 1 }, 1000), 'too early');
  assert.equal(r.op('ada', { t: 'void', no: 1 }, VOID_MS), null);
  assert.ok(r.net.hand.voided);
  assert.equal(nextNo(r.net), 1, 'the voided hand is dealt again');
  assert.equal(r.net.match.hands.length, 0, 'and the match’s count stands');
  const again = Referee.deal(ROOM, { options: { players: 2 }, dealer: 1, rng: seededRng('v2'), no: 1 });
  assert.equal(r.op('ada', { t: 'start', no: 1, commits: again.commits }), null);
  assert.equal(r.net.hand.dealerPid, 'ada');
});

test('a player whose clock ran out: the dealing page moves for them, and their next move takes the seat back', () => {
  const r = room({ players: 2, robots: true });
  r.op('ada', { t: 'seat', seat: 0, name: 'Ada' });
  r.op('bo', { t: 'seat', seat: 1, name: 'Bo' });
  r.op('tv', { t: 'screen' });
  const ref = Referee.deal(ROOM, { options: { players: 2 }, dealer: 1, rng: seededRng('c'), no: 1 });
  assert.equal(r.op('tv', { t: 'start', no: 1, commits: ref.commits }), null);
  r.op('tv', { t: 'rule', no: 1, k: 1, ...ref.first().public });
  const step = (sender) => {
    const h = r.net.hand;
    const m = ROOM.legal(ref.full, h.turn)[0];
    const seat = h.turn;
    const error = r.op(sender ?? r.net.owners[seat], { t: 'move', no: 1, k: h.k, seat, m });
    if (error) return { error, seat };
    const res = ref.rule(m);
    assert.equal(r.op('tv', { t: 'rule', no: 1, k: h.k + 1, ...res.public }), null);
    return { seat };
  };
  // The table screen plays the seat to move ("Robot playing for …")
  const { seat } = step('tv');
  assert.equal(r.net.hand.auto[seat], true);
  // A move for that seat by anyone else is refused; at its next turn the owner plays and takes it back
  while (r.net.hand.turn !== seat && !r.net.hand.over) step();
  if (!r.net.hand.over) {
    const owner = r.net.owners[seat];
    const someone = owner === 'ada' ? 'bo' : 'ada';
    assert.equal(step(someone).error, 'not your seat');
    step(owner);
    assert.equal(r.net.hand.auto[seat], false, 'the owner is back');
  }
});

test('the match ends at its target: no more hands until a player starts a new match, which counts from hand 1 again', () => {
  const r = room({ players: 2, robots: true, rules: { target: 1 } });
  r.op('ada', { t: 'seat', seat: 0, name: 'Ada' });
  r.op('ada', { t: 'go' });
  assert.equal(r.op('ada', { t: 'new' }), 'the match isn’t over');
  const ref = Referee.deal(ROOM, { options: { players: 2 }, dealer: r.net.match.dealer, rng: seededRng('m'), no: 1 });
  r.op('ada', { t: 'start', no: 1, commits: ref.commits });
  r.op('ada', { t: 'rule', no: 1, k: 1, ...ref.first().public });
  for (let guard = 0; !r.net.hand.over && guard < 500; guard++) {
    const seat = r.net.hand.turn;
    const m = ROOM.legal(ref.full, seat)[0];
    assert.equal(r.op('ada', { t: 'move', no: 1, k: r.net.hand.k, seat, m }), null);
    assert.equal(r.op('ada', { t: 'rule', no: 1, k: r.net.hand.k + 1, ...ref.rule(m).public }), null);
  }
  assert.ok(r.net.match.over, 'a hand that scores anything reaches 1');
  assert.ok(!canDeal(r.net));
  const again = Referee.deal(ROOM, { options: { players: 2 }, dealer: 0, rng: seededRng('m2'), no: 2 });
  assert.equal(r.op('ada', { t: 'start', no: 2, commits: again.commits }), 'the match is over');
  assert.equal(r.op('zed', { t: 'new' }), 'only players start a match');
  const dealer = r.net.match.dealer;
  assert.equal(r.net.matches ?? 1, 1);
  assert.equal(r.op('ada', { t: 'new' }), null);
  assert.equal(r.net.matches, 2, 'the room counts its matches');
  assert.ok(!r.net.match.over);
  assert.deepEqual(r.net.match.totals, [0, 0]);
  assert.equal(r.net.match.dealer, dealer, 'the deal carries on round the table');
  assert.equal(nextNo(r.net), 1);
  assert.ok(canDeal(r.net));
});

/**
 * A toy game with an open phase, as Shengji's deal: two seats, each dealt two cards; while the phase is open either may "say" a card it
 * holds once the room's clock has reached its deal time (start + 1000 ms × its place), and the table closes the phase at start + 5000;
 * then they play in turn.
 */
const TOY = {
  seats: { min: 2, max: 2 }, cardKeys: new Set(['hands', 'cards', 'card']), historyKeys: new Set(),
  cards: () => [0, 1, 2, 3],
  create: (o, rng, { deck }) => ({ n: 2, deck: deck.slice(), hands: [deck.slice(0, 2), deck.slice(2, 4)], phase: 'open', said: [], turn: -1, over: false }),
  open: (s) => s.phase === 'open',
  apply(s0, m, rng, ctx = {}) {
    const s = structuredClone(s0);
    if (m.type === 'say') {
      if (s.phase !== 'open' || !s.hands[m.seat].includes(m.card)) return { error: 'no' };
      if (ctx.ts !== undefined && ctx.ts < ctx.start + 1000 * (s.deck.indexOf(m.card) + 1)) return { error: 'not dealt yet' };
      s.said.push(m.card);
      return { state: s, events: [{ type: 'say', seat: m.seat, card: m.card }] };
    }
    if (m.type === 'close') {
      if (s.phase !== 'open' || (ctx.ts !== undefined && ctx.ts < ctx.start + 5000)) return { error: 'still open' };
      s.phase = 'play';
      s.turn = 0;
      return { state: s, events: [{ type: 'close' }] };
    }
    if (s.phase !== 'play' || m.seat !== s.turn || !s.hands[m.seat].includes(m.card)) return { error: 'no' };
    s.hands[m.seat] = s.hands[m.seat].filter((c) => c !== m.card);
    s.turn = 1 - s.turn;
    s.over = s.hands.every((x) => !x.length);
    return { state: s, events: [{ type: 'play', seat: m.seat, cards: [m.card] }] };
  },
  legal: (s, seat) => (s.phase === 'open' ? s.hands[seat].map((card) => ({ type: 'say', seat, card })) : s.turn === seat ? s.hands[seat].map((card) => ({ type: 'play', seat, card })) : []),
  view: (s, seat) => ({ hand: s.hands[seat] }),
  turn: (s) => (s.over || s.phase === 'open' ? -1 : s.turn),
  over: (s) => s.over,
  scores: () => [0, 0],
  holds: (s, seat) => s.hands[seat],
  faceUp: (s) => s.said.slice(),
  hidden: (s, v) => s.hands.flatMap((h, seat) => (seat === v ? [] : h)),
  see: (e, v, a) => { if (e.type === 'say') a.reveal(v, e.card); if (e.type === 'play') a.reveal(v, e.cards[0]); },
  mask: (s, v, a) => ({ ...structuredClone(s), deck: a.list(v, s.deck), hands: s.hands.map((h) => a.list(v, h)) }),
  maskEvent: (e) => structuredClone(e)
};

test('an open phase: any seat may move, the dealing page moves for the table, the ruling sees the move’s server time', () => {
  let net = createNet({ players: 2, seconds: 30, robots: true }, TOY);
  let ts = 1000;
  const op = (pid, o, dt = 100) => { ts += dt; const r = netApply(net, o, { pid, ts }, { count: 4, game: TOY }); if (!r.error) net = r.net; return r.error; };
  op('ada', { t: 'seat', seat: 0, name: 'Ada' });
  op('bo', { t: 'seat', seat: 1, name: 'Bo' });
  const ref = Referee.deal(TOY, { options: {}, dealer: 0, rng: seededRng('toy'), no: 1 });
  op('ada', { t: 'start', no: 1, commits: ref.commits });
  const first = ref.first();
  assert.equal(first.public.open, true);
  assert.equal(op('ada', { t: 'rule', no: 1, k: 1, ...first.public }), null);
  const h = () => net.hand;
  assert.equal(h().open, true);
  assert.equal(h().dealTs, ts);
  const start = h().dealTs;
  const rule = () => {
    const res = ref.rule(h().pending.m, { ts: h().pending.ts, start: h().dealTs });
    if (res.error) { op('ada', { t: 'refuse', no: 1, k: h().k, why: res.error }); return res.error; }
    assert.equal(op('ada', { t: 'rule', no: 1, k: h().k + 1, ...res.public }), null);
    return null;
  };
  // Bo's second card (the deck's 4th) isn't dealt until start + 4000
  const bos = ref.full.hands[1];
  const late = bos.find((c) => ref.full.deck.indexOf(c) === 3);
  assert.equal(op('bo', { t: 'move', no: 1, k: 1, seat: 1, m: { type: 'say', card: late } }), null, 'out of turn is fine in an open phase');
  assert.equal(rule(), 'not dealt yet');
  assert.equal(op('ada', { t: 'move', no: 1, k: 1, seat: 1, m: { type: 'say', card: late } }), 'not your seat');
  assert.equal(op('bo', { t: 'move', no: 1, k: 1, seat: 1, m: { type: 'say', card: late } }, 4000), null);
  assert.equal(rule(), null);
  assert.equal(h().k, 2);
  assert.equal(h().open, true);
  // The table's own move: only from the dealing page, and the referee checks its time
  assert.equal(op('bo', { t: 'move', no: 1, k: 2, seat: -1, m: { type: 'close' } }), 'not your seat');
  assert.equal(op('ada', { t: 'move', no: 1, k: 2, seat: -1, m: { type: 'close' } }), null);
  assert.ok(ts < start + 5000);
  assert.equal(rule(), 'still open');
  assert.equal(op('ada', { t: 'move', no: 1, k: 2, seat: -1, m: { type: 'close' } }, 1000), null);
  assert.equal(rule(), null);
  // Turns again
  assert.equal(h().open, undefined);
  assert.equal(h().turn, 0);
  assert.equal(op('bo', { t: 'move', no: 1, k: h().k, seat: 1, m: { type: 'play', card: bos[0] } }), 'not their turn');
});

test("a page's Next hand counts in every deal: a new match numbers its hands from 1 again, and a voided hand is dealt again", async () => {
  const { RoomPage } = await import('../src/net/room-page.js');
  const sent = [];
  const page = new RoomPage({ table: {} }, { log: { submit: (op) => sent.push(op) } }, { ROOM }, { settings: { players: 3 } });
  page.mySeat = 0;
  for (const [matches, commit] of [[1, 'a'], [2, 'b'], [2, 'c']]) {
    page.net = { ...page.net, matches, hand: { no: 1, over: true, voided: false, ready: [], commits: [commit.repeat(32)] } };
    page.sendReady(1);
    page.sendReady(1);
  }
  assert.deepEqual(sent.map((op) => op.t), ['ready', 'ready', 'ready'], 'once in each deal');
});
