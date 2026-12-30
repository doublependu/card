// The deal and the table's moves on a stand-in table and deck with a stepped clock, checked every frame for crossings (crossings.mjs): no
// card cuts another, passes through one, or lies closer to one than 90% of a card's thickness, at High or Low. The spray (Table.deal) to
// 2-5 seats with 52, 54 and 108 cards, your cards flying up into your hand each in its turn; Shengji's paced deal, a card at a time; and
// play: cards played to the trick from the fans, the trick collected to its winner as one block (Table.collect), a climbing game's plays
// in rows cleared into the middle face down, and the discards turned over into a new stock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { steppedClock, squaredPoses, standInTable, MovingStandIn, watchRun, crossed, sayCrossings } from './crossings.mjs';

const clock = steppedClock();
const anim = await import('../src/render/anim.js');
const { faceDown, faceUp } = await import('../src/cards/deck-view.js');
const { pileY, FELT_Y } = await import('../src/table/layout.js');

const SPOT = { x: 0.1, z: -0.04 };
/**
 * Your hand's cards overlap by design (they hang in front of the camera, each nearer than the last): pairs of cards that have been in it
 * (one leaving it to be played, say) aren't checked
 */
function handPairs(table) {
  const been = new Set();
  const add = table.hand.add;
  table.hand.add = function (cards, options) { for (const c of cards) been.add(c); return add.call(this, cards, options); };
  return (a, b) => been.has(a) && been.has(b);
}

/** A table with `count` cards squared on the deck spot and the deal order off the top: `each` cards to each seat, seat 1 first */
function setUp(count, seats, { bend = true, aspect = 16 / 9 } = {}) {
  const { poses, order } = squaredPoses(count, SPOT);
  const deck = new MovingStandIn(poses);
  deck.bendOn = bend;
  const table = standInTable({ seats, spot: SPOT, deck, aspect });
  return { table, deck, poses, top: order };
}

function dealOrder(top, seats, each) {
  const order = [];
  for (let k = 0; k < seats * each; k++) order.push([(1 + k) % seats, top[k]]);
  return order;
}

test('the spray: no card passes through another while 2-5 seats are dealt 52, 54 or 108 cards, at High or Low', async () => {
  const failures = [];
  for (const [count, seats, each] of [[52, 2, 7], [52, 3, 7], [52, 4, 13], [52, 5, 5], [54, 3, 17], [108, 4, 25], [108, 4, 27]]) {
    for (const bend of [true, false]) {
      const { table, deck, poses, top } = setUp(count, seats, { bend });
      const order = dealOrder(top, seats, each);
      const r = await watchRun(anim, clock, { poses, deck, bendOn: bend, group: 'deal', ignore: handPairs(table) }, () => table.deal(order, { gap: 0.05 }));
      if (crossed(r)) failures.push(sayCrossings(`${count} cards to ${seats} seats, ${bend ? 'High' : 'Low'}`, r));
      assert.equal(table.hand.cards.length, each, 'your cards are in your hand');
    }
  }
  assert.deepEqual(failures, []);
});

test('the paced deal (Shengji): a card at a time, 25 each, with the kitty left on the deck', async () => {
  const failures = [];
  for (const bend of [true, false]) {
    const { table, deck, poses, top } = setUp(108, 4, { bend });
    const order = dealOrder(top, 4, 25);
    const r = await watchRun(anim, clock, { poses, deck, bendOn: bend, group: 'deal', ignore: handPairs(table) }, async () => {
      const flights = [];
      for (const [seat, card] of order) {
        if (seat === 0) flights.push(table.hand.add([card], { stagger: 0, duration: 0.36, leave: true }));
        else {
          const fan = table.fans.get(seat) ?? [];
          table.fans.set(seat, fan);
          fan.push(card);
          flights.push(deck.move(card, table.fanPose(seat, fan.length - 1, 25), { duration: 0.32, lift: 0.015, group: 'deal', spin: 1, leave: true }));
        }
        await anim.wait(0.06);
      }
      await Promise.all(flights);
    });
    if (crossed(r)) failures.push(sayCrossings(`paced, ${bend ? 'High' : 'Low'}`, r));
  }
  assert.deepEqual(failures, []);
});

test('play: tricks played from the fans and collected to their winners, plays cleared from rows, the discards made a stock', async () => {
  const failures = [];
  for (const bend of [true, false]) {
    const { table, deck, poses, top } = setUp(52, 4, { bend });
    const order = dealOrder(top, 4, 13);
    const r = await watchRun(anim, clock, { poses, deck, bendOn: bend, group: 'cards', ignore: handPairs(table) }, async () => {
      await table.deal(order, { gap: 0.05 });
      const won = new Map();
      // Three tricks: each seat plays one card to the middle, and the trick goes to its winner's pile, face down
      for (let n = 0; n < 3; n++) {
        const trick = [];
        for (const seat of [1, 2, 3, 0]) {
          const card = seat === 0 ? table.hand.cards[0] : table.fans.get(seat)[0];
          trick.push(card);
          await table.play(seat, [card], [table.trickPose(seat)], { duration: 0.3 });
        }
        const winner = n % 4;
        const base = won.get(winner) ?? 0;
        won.set(winner, base + 4);
        const at = table.seating.spot(winner, 0.1, 0.12);
        await table.collect(trick, (k) => ({ pos: new Vector3(at.x, pileY(base + k), at.z), quat: faceDown(at.facing), scale: 1 }), { duration: 0.32, flip: 'down' });
      }
      // A climbing game's plays: rows of two or three in front of each seat, then cleared into the middle, face down and askew
      let swept = 0;
      for (let round = 0; round < 2; round++) {
        const rows = [];
        for (const seat of [1, 2, 3]) {
          const cards = table.fans.get(seat).slice(0, 2 + (seat % 2));
          rows.push(...cards);
          await table.play(seat, cards, (k, cnt) => table.playPose(seat, k, cnt), { duration: 0.3 });
        }
        await table.collect(rows, (k) => {
          const j = Math.sin((swept + k) * 12.9898 + 4.1) * 43758.5453 % 1;
          return { pos: new Vector3(j * 0.012, pileY(swept + k), j * 0.008), quat: faceDown(j * 0.6), scale: 1 };
        }, { duration: 0.3, flip: 'down' });
        swept += rows.length;
      }
      // Crazy Eights: what's left in the fans played face up onto a discard pile, then turned over as one into a new stock
      const discards = [];
      for (const seat of [1, 2]) {
        for (const card of table.fans.get(seat).slice(0, 3)) {
          const k = discards.length;
          discards.push(card);
          await table.play(seat, [card], [{ pos: new Vector3(0.3 + Math.sin(k) * 0.004, pileY(k), 0.05), quat: faceUp(Math.sin(k * 3) * 0.3), scale: 1 }], { duration: 0.25 });
        }
      }
      await table.collect(discards, (k, cnt) => table.stackPose(cnt - 1 - k, { spot: { x: 0.18, z: 0.05 } }), { duration: 0.4, flip: 'down' });
    });
    if (crossed(r)) failures.push(sayCrossings(`play, ${bend ? 'High' : 'Low'}`, r));
  }
  assert.deepEqual(failures, []);
});

/** A deal of `counts[seat]` cards to each seat, round the table from seat 1, off the top */
function unevenOrder(top, counts) {
  const order = [], left = counts.slice();
  for (let k = 0, seat = 1 % counts.length; order.length < counts.reduce((a, b) => a + b, 0); k++, seat = (seat + 1) % counts.length) {
    if (left[seat]-- > 0) order.push([seat, top[order.length]]);
  }
  return order;
}

test('plays from the fans: 2-8 cards (and Dou Dizhu\'s 20) end exactly in their poses, the lowest first, none passing through another, at 52, 54 and 108 cards', async () => {
  const failures = [];
  // [cards, seats dealt, the plays each robot makes (sizes)]
  const tables = [
    [52, [13, 13, 13, 13], { 1: [2, 3, 8], 2: [4, 5], 3: [6, 7] }],
    [54, [17, 20, 17], { 1: [20], 2: [2, 3, 4, 8] }],
    [108, [27, 27, 27, 27], { 1: [2, 3, 4, 5, 6, 7], 2: [8, 8, 8, 2], 3: [7, 6, 5, 4, 3, 2] }]
  ];
  for (const [count, counts, plays] of tables) {
    for (const bend of [true, false]) {
      const { table, deck, poses, top } = setUp(count, counts.length, { bend });
      const misplaced = [];
      let pick = 12345;
      const r = await watchRun(anim, clock, { poses, deck, bendOn: bend, group: 'cards', ignore: handPairs(table) }, async () => {
        await table.deal(unevenOrder(top, counts), { gap: 0.05 });
        for (let round = 0; round < 6; round++) {
          for (const [seat, sizes] of Object.entries(plays).map(([s, z]) => [Number(s), z])) {
            const size = sizes[round];
            if (!size) continue;
            // Cards from anywhere in the fan, as a robot picks them by rank
            const fan = table.fans.get(seat).slice();
            const cards = [];
            while (cards.length < size) { pick = (pick * 1103515245 + 12345) >>> 0; cards.push(fan.splice(pick % fan.length, 1)[0]); }
            // Half the plays give their poses in the cards' order, half as Tractor does (by the cards' sort, the cards as chosen)
            const sorted = cards.slice().sort((a, b) => (a % 54) - (b % 54));
            const list = round % 2 ? cards.map((c) => table.playPose(seat, sorted.indexOf(c), size)) : cards.map((_, k) => table.playPose(seat, k, size));
            await table.play(seat, cards, list, { duration: 0.34, stagger: 0.035 });
            cards.forEach((c, k) => {
              const p = deck.pose(c);
              if (p.pos.distanceTo(list[k].pos) > 1e-6 || p.quat.angleTo(list[k].quat) > 1e-6) misplaced.push(`${count} cards, seat ${seat}, ${size} cards: card ${k} off its pose by ${(p.pos.distanceTo(list[k].pos) * 1000).toFixed(2)} mm`);
            });
            // The games sweep a seat's play before its next one
            for (const c of cards) deck.set(c, { visible: false });
          }
        }
      });
      if (crossed(r)) failures.push(sayCrossings(`${count} cards, ${bend ? 'High' : 'Low'}`, r));
      failures.push(...misplaced.slice(0, 4));
    }
  }
  assert.deepEqual(failures, []);
});

test('the discards collected into a stock: each card ends in its own pose, so the stock is drawn from the top', async () => {
  const { table, deck, poses, top } = setUp(52, 4);
  const cards = top.slice(0, 6);
  cards.forEach((c, k) => { deck.set(c, { pos: new Vector3(0.3, pileY(k), 0.05), quat: faceUp(k * 0.2), scale: 1 }); deck.setFace(c, c); });
  const r = await watchRun(anim, clock, { poses, deck, group: 'cards' }, () => table.collect(cards, (k, n) => table.stackPose(n - 1 - k, { spot: { x: 0.18, z: 0.05 } }), { flip: 'down' }));
  assert.ok(!crossed(r), sayCrossings('the stock', r));
  cards.forEach((c, k) => assert.ok(deck.pose(c).pos.distanceTo(table.stackPose(cards.length - 1 - k, { spot: { x: 0.18, z: 0.05 } }).pos) < 1e-6, `card ${k} in its pose`));
});

test('a block collected to a pile lands face down in its poses, on top of what was there', async () => {
  const { table, deck, poses, top } = setUp(52, 4);
  const cards = top.slice(0, 4);
  cards.forEach((c, s) => deck.set(c, { ...table.trickPose(s), layer: c }));
  await watchRun(anim, clock, { poses, deck, group: 'cards' }, () => table.collect(cards, (k) => ({ pos: new Vector3(0.2, pileY(10 + k), 0.1), quat: faceDown(0), scale: 1 }), { flip: 'down' }));
  const heights = cards.map((c) => deck.pose(c).pos.y).sort((a, b) => a - b);
  heights.forEach((y, k) => assert.ok(Math.abs(y - pileY(10 + k)) < 1e-6, `card ${k} at its height`));
  for (const c of cards) {
    const p = deck.pose(c);
    assert.ok(Math.abs(p.pos.x - 0.2) < 1e-6 && Math.abs(p.pos.z - 0.1) < 1e-6, 'on the pile');
    assert.ok(new Vector3(0, 1, 0).applyQuaternion(p.quat).y < -0.999, 'face down');
    assert.ok(p.layer >= 54, 'showing its back');
  }
  assert.ok(FELT_Y > 0);
});
