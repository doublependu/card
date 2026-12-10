// The shuffle shows on a stand-in deck with a stepped clock: every show, in every mode, with 52, 54 or 108 cards (and as few as 5), ends
// with every card squared on the given deck spot, face down, unbent and showing its own back, as a permutation of the cards, and no pose
// is ever NaN along the way. Two packs gather into halves and the riffle interleaves them; the new pack's ribbons show each pack's faces
// in new-deck order. That no card passes through another is checked in crossings-*.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Quaternion, Euler } from 'three';

// A clock the test steps: anim.js reads performance.now() when a tween starts and gets tick(seconds) each frame
let fakeMs = 1000;
performance.now = () => fakeMs;
const { tick, finish, resume } = await import('../src/render/anim.js');
const { shuffleShow, SHOWS, SHUFFLE_GROUP, newPackKey } = await import('../src/cards/shuffle.js');
const { stageFrame } = await import('../src/cards/choreo.js');
const { FELT_Y, CARD_T, BACK_LAYERS, faceOf, deckOf } = await import('../src/table/layout.js');

const UP = new Vector3(0, 1, 0);

/** A 32-bit generator from a string (xmur3 into mulberry32), as the shows take */
function seededRng(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) { h = Math.imul(h ^ text.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

class StandIn {
  constructor(ids) {
    this.count = Math.max(...ids) + 1;
    this.atlas = { ensure() {} };
    this.bad = 0;
    this.faces = new Map();
    // Scattered as after a hand: some face up and scaled, some bent, some marked, all over the carpet
    const rng = seededRng('scatter');
    this.poses = Array.from({ length: this.count }, (_, i) => ({
      pos: new Vector3((rng() % 1000) / 1000 - 0.5, FELT_Y + 0.001 + (i % 3) * 0.02, (rng() % 1000) / 1000 - 0.4),
      quat: new Quaternion().setFromEuler(new Euler(i % 2 ? Math.PI : 0, i * 0.3, 0)),
      bend: i % 5 ? 0 : 0.1, axis: 0, peel: 0, scale: i % 4 ? 1 : 1.25, visible: true, layer: faceOf(i), back: deckOf(i) & 1,
      mark: i % 7 ? 0 : 1, glow: 0, edge: 0, dim: 0
    }));
  }

  pose(i) { return this.poses[i]; }

  set(i, patch) {
    const p = this.poses[i];
    if (patch.pos) p.pos.copy(patch.pos);
    if (patch.quat) p.quat.copy(patch.quat);
    for (const k of ['bend', 'axis', 'peel', 'scale', 'visible', 'layer', 'back', 'mark', 'glow', 'edge', 'dim']) if (patch[k] !== undefined) p[k] = patch[k];
    if (patch.layer !== undefined && patch.layer < 54) this.faces.set(i, patch.layer);
    const nums = [p.pos.x, p.pos.y, p.pos.z, p.quat.x, p.quat.y, p.quat.z, p.quat.w, p.bend, p.scale, p.glow, p.edge];
    if (nums.some((x) => !Number.isFinite(x))) this.bad++;
  }
}

const ids = (count) => [...Array(count).keys()];

/** Runs a show to its end at 60 frames a second; `skipAt`: a tap that skips it after that many seconds */
async function run(options, { count = 52, skipAt = Infinity, cards = ids(count) } = {}) {
  const deck = new StandIn(cards);
  const fx = { counts: {}, snaps: 0, trails: (on) => { fx.trailsOn = on; }, snap: () => { fx.snaps++; }, sound: (n) => { fx.counts[n] = (fx.counts[n] ?? 0) + 1; }, glint: () => {} };
  let done = false, order = null;
  const show = shuffleShow(deck, cards, { rng: seededRng('show'), fx, ...options }).then((o) => { order = o; done = true; });
  let seconds = 0;
  while (!done && seconds < 30) {
    await new Promise((r) => setImmediate(r));
    fakeMs += 1000 / 60;
    seconds += 1 / 60;
    if (seconds >= skipAt) { finish(SHUFFLE_GROUP); skipAt = Infinity; }
    tick(fakeMs / 1000);
  }
  await show;
  resume(SHUFFLE_GROUP);
  return { deck, order, seconds, fx, cards, spot: options.spot ?? { x: 0, z: 0 } };
}

function checkSquared({ deck, order, cards, spot }, label) {
  const n = cards.length;
  assert.equal(deck.bad, 0, `${label}: NaN poses`);
  assert.equal(order.length, n, `${label}: ${n} cards`);
  assert.deepEqual(order.slice().sort((a, b) => a - b), cards.slice().sort((a, b) => a - b), `${label}: a permutation`);
  const down = new Vector3();
  order.forEach((i, idx) => {
    const p = deck.pose(i);
    const h = n - 1 - idx;
    assert.ok(Math.abs(p.pos.x - spot.x) < 1e-6 && Math.abs(p.pos.z - spot.z) < 1e-6, `${label}: card ${i} on the deck spot`);
    assert.ok(Math.abs(p.pos.y - (FELT_Y + CARD_T * (h + 0.5) + 0.0002)) < 1e-6, `${label}: card ${i} at its height`);
    down.set(0, 1, 0).applyQuaternion(p.quat);
    assert.ok(down.dot(UP) < -0.9999, `${label}: card ${i} face down`);
    assert.equal(p.bend, 0, `${label}: card ${i} unbent`);
    assert.equal(p.peel, 0, `${label}: card ${i} not peeled`);
    assert.equal(p.scale, 1, `${label}: card ${i} real size`);
    assert.equal(p.visible, true, `${label}: card ${i} visible`);
    assert.equal(p.mark, 0, `${label}: card ${i} unmarked`);
    assert.equal(p.layer, BACK_LAYERS[deckOf(i) & 1], `${label}: card ${i} shows its own back`);
  });
}

const QUALITY = { bend: true, edgeLight: true };
const home = { position: new Vector3(0, FELT_Y + 1.2, 1.1), target: new Vector3(0, FELT_Y, 0) };
const stage = stageFrame(home);
const SPOT = { x: 0.14, z: -0.06 };

for (const count of [52, 54, 108]) {
  for (const show of SHOWS) {
    test(`${count} cards: the ${show} show ends squared on the deck spot`, async () => {
      const r = await run({ show, mode: 'full', quality: QUALITY, stage, spot: SPOT }, { count });
      checkSquared(r, `${show} ${count}`);
      const most = show === 'pack' ? (count > 54 ? 7.5 : 7) : 4.2;
      assert.ok(r.seconds > 2 && r.seconds < most, `${show} ${count}: ${r.seconds.toFixed(1)} s`);
      assert.equal(r.fx.trailsOn ?? false, false, `${show} ${count}: trails off at the end`);
    });
  }
}

test('every show also ends squared at Low (no bend), without a stage, on the default spot', async () => {
  for (const count of [54, 108]) {
    for (const show of SHOWS) checkSquared(await run({ show, mode: 'full', quality: { bend: false, edgeLight: false }, stage: null }, { count }), `${show} ${count} low`);
  }
});

test('every show copes with as few as five cards', async () => {
  for (const show of SHOWS) checkSquared(await run({ show, mode: 'full', quality: QUALITY, stage, spot: SPOT }, { cards: [3, 17, 30, 44, 52] }), `${show} five`);
  checkSquared(await run({ mode: 'quick', quality: QUALITY, spot: SPOT }, { cards: [0, 1, 2, 3, 4] }), 'quick five');
});

test('quick and off end squared, and quickly, for one pack or two', async () => {
  for (const count of [52, 108]) {
    const quick = await run({ mode: 'quick', quality: QUALITY, stage, spot: SPOT }, { count });
    checkSquared(quick, `quick ${count}`);
    assert.ok(quick.seconds < 1.6, `quick ${count}: ${quick.seconds.toFixed(2)} s`);
    const off = await run({ mode: 'off', quality: QUALITY, stage, spot: SPOT }, { count });
    checkSquared(off, `off ${count}`);
    assert.ok(off.seconds < 0.8, `off ${count}: ${off.seconds.toFixed(2)} s`);
  }
});

test('a tap that skips a show still leaves the deck squared', async () => {
  for (const show of ['riffle', 'helix', 'wash', 'pack']) {
    const r = await run({ show, mode: 'full', quality: QUALITY, stage, spot: SPOT }, { count: 108, skipAt: 0.9 });
    checkSquared(r, `${show} skipped`);
    assert.ok(r.seconds < 1.2, `${show} skipped: ${r.seconds.toFixed(1)} s`);
  }
});

test('the riffle sounds a grain per clump and snaps once when it squares', async () => {
  for (const count of [52, 108]) {
    const r = await run({ show: 'riffle', mode: 'full', quality: QUALITY, stage }, { count });
    assert.ok(r.fx.counts.grain >= count * 0.28 && r.fx.counts.grain <= count, `${count}: grains ${r.fx.counts.grain}`);
    assert.equal(r.fx.snaps, 1, 'one ripple-and-sparks snap, when the halves meet');
  }
});

test('two packs: the riffle interleaves the green backs with the red', async () => {
  for (const mode of ['full', 'quick']) {
    const r = await run({ show: 'riffle', mode, quality: QUALITY, stage }, { count: 108 });
    let changes = 0;
    for (let k = 1; k < r.order.length; k++) if ((deckOf(r.order[k]) & 1) !== (deckOf(r.order[k - 1]) & 1)) changes++;
    assert.ok(changes >= 25, `${mode}: the packs change only ${changes} times down the deck`);
  }
});

test('the new pack\'s ribbons show each pack\'s faces in new-pack order, and every card its own back at the end', async () => {
  for (const count of [52, 108]) {
    const r = await run({ show: 'pack', mode: 'full', quality: QUALITY, stage, spot: SPOT }, { count });
    assert.equal(r.deck.faces.size, count, `${count}: every card showed a face`);
    const shown = [...r.deck.faces.values()].sort((a, b) => a - b);
    const own = ids(count).map(faceOf).sort((a, b) => a - b);
    assert.deepEqual(shown, own, `${count}: the faces of the packs, each once a pack`);
  }
  // Spades ace to king, hearts, clubs, diamonds, then the jokers; deck 0 before deck 1
  const laid = ids(108).sort((a, b) => newPackKey(a) - newPackKey(b));
  assert.deepEqual(laid.slice(0, 3), [51, 3, 7], 'A♠ 2♠ 3♠ first');
  assert.deepEqual(laid.slice(52, 56), [52, 53, 54 + 51, 54 + 3], 'the jokers end deck 0, then deck 1 begins');
});
