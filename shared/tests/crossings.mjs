// Cards that pass through each other: a frame-by-frame check for the shuffle and deal tests (plan 1, ported from poker's plan 2), with the
// stand-in decks and tables they run on. Each card is a thin box, CARD_T thick; a bent card (a bow or a peel, as material.js bends it) is
// checked as three flat pieces along its bent axis. In a frame:
//   a cut          an edge of one card's piece crosses another card's piece, more than 1 mm in from its edges;
//   too close      two cards that lie parallel and overlap are less than 90% of a card's thickness apart;
// and from one frame to the next:
//   a pass-through two parallel cards that overlap swap which one is on top.
// Up to 108 cards: 5,778 pairs a frame, most rejected by distance.
import { Vector3, Quaternion, Euler, PerspectiveCamera } from 'three';
import { CARD_W, CARD_H, CARD_T, FELT_Y, BACK_LAYERS, Seating, pileY, backLayerOf, deckOf } from '../src/table/layout.js';
import { bendHeight, DeckView } from '../src/cards/deck-view.js';
import { Table } from '../src/table/table.js';
import { Hand } from '../src/hand/hand.js';

const MARGIN = 0.001;
const PARALLEL = 0.985;
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);

/** A card's pieces in world space: { c (centre), u, v (unit axes in its plane), hu, hv (half sizes), n (normal), corners } */
export function pieces(p, bendOn = true) {
  const s = p.scale ?? 1;
  const bend = bendOn ? p.bend ?? 0 : 0;
  const ax = new Vector3(), az = new Vector3(), ay = new Vector3();
  ax.copy(X).applyQuaternion(p.quat);
  ay.copy(Y).applyQuaternion(p.quat);
  az.copy(Z).applyQuaternion(p.quat);
  if (Math.abs(bend) < 1e-4) return [flat(p.pos.clone(), ax, az, ay, (CARD_W / 2) * s, (CARD_H / 2) * s)];
  // The bent axis: 0 along the card (z), 1 across (x)
  const along = (p.axis ?? 0) < 0.5;
  const half = ((along ? CARD_H : CARD_W) / 2) * s, side = ((along ? CARD_W : CARD_H) / 2) * s;
  const dir = along ? az : ax, other = along ? ax : az;
  const out = [];
  const N = 3;
  for (let k = 0; k < N; k++) {
    const c0 = -1 + (2 * k) / N, c1 = -1 + (2 * (k + 1)) / N;
    const a = p.pos.clone().addScaledVector(dir, c0 * half).addScaledVector(ay, bendHeight(c0, bend, p.peel ?? 0) * half);
    const b = p.pos.clone().addScaledVector(dir, c1 * half).addScaledVector(ay, bendHeight(c1, bend, p.peel ?? 0) * half);
    const u = b.clone().sub(a);
    const len = u.length();
    u.divideScalar(len || 1);
    const n = new Vector3().crossVectors(other, u).normalize();
    if (n.dot(ay) < 0) n.negate();
    out.push(flat(a.add(b).multiplyScalar(0.5), other.clone(), u, n, side, len / 2));
  }
  return out;
}

function flat(c, u, v, n, hu, hv) {
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => c.clone().addScaledVector(u, a * hu).addScaledVector(v, b * hv));
  return { c, u, v, n, hu, hv, corners };
}

const tA = new Vector3(), tB = new Vector3();
/** Whether segment a-b crosses the face of piece R, more than MARGIN in from its edges */
function segCrosses(a, b, R) {
  const da = tA.subVectors(a, R.c).dot(R.n), db = tB.subVectors(b, R.c).dot(R.n);
  if (da * db >= 0 || Math.abs(da - db) < 1e-12) return false;
  const t = da / (da - db);
  const px = a.x + (b.x - a.x) * t - R.c.x, py = a.y + (b.y - a.y) * t - R.c.y, pz = a.z + (b.z - a.z) * t - R.c.z;
  const lu = px * R.u.x + py * R.u.y + pz * R.u.z, lv = px * R.v.x + py * R.v.y + pz * R.v.z;
  return Math.abs(lu) < R.hu - MARGIN && Math.abs(lv) < R.hv - MARGIN;
}

function cuts(A, B) {
  for (let k = 0; k < 4; k++) if (segCrosses(A.corners[k], A.corners[(k + 1) % 4], B)) return true;
  for (let k = 0; k < 4; k++) if (segCrosses(B.corners[k], B.corners[(k + 1) % 4], A)) return true;
  return false;
}

const d3 = new Vector3();
/** Two near-parallel pieces overlap, seen along A's normal (separating axes in the plane), by more than MARGIN */
function overlaps(A, B) {
  d3.subVectors(B.c, A.c);
  for (const ax of [A.u, A.v, B.u, B.v]) {
    const ra = A.hu * Math.abs(A.u.dot(ax)) + A.hv * Math.abs(A.v.dot(ax));
    const rb = B.hu * Math.abs(B.u.dot(ax)) + B.hv * Math.abs(B.v.dot(ax));
    if (Math.abs(d3.dot(ax)) > ra + rb - 2 * MARGIN) return false;
  }
  return true;
}

/**
 * Watches a deck frame by frame. `look(poses)` after each frame; `report()` → { cuts, close, passes, frames, worst, examples }.
 * `cards`: which instances to watch (all by default).
 */
export class CrossingWatch {
  /** `ignore(a, b)`: pairs not to check (your hand's cards overlap by design: the deal tests leave those out) */
  constructor({ bendOn = true, cards = null, label = '', keep = 40, ignore = null } = {}) {
    this.bendOn = bendOn;
    this.ignore = ignore;
    this.keep = keep;
    this.cards = cards;
    this.label = label;
    this.prev = new Map();
    this.counts = { cuts: 0, close: 0, passes: 0, frames: 0, cutFrames: 0, worstCut: 0, minGap: Infinity };
    this.examples = [];
    this.t = 0;
  }

  /** Two cards changed places at once (two backs that look the same): their pairs start afresh, as a jump isn't a pass-through */
  forget(...ids) {
    const gone = new Set(ids);
    for (const key of [...this.prev.keys()]) {
      const pair = Math.floor(key / 16);
      if (gone.has(Math.floor(pair / 128)) || gone.has(pair % 128)) this.prev.delete(key);
    }
  }

  example(text) {
    if (this.examples.length < this.keep) this.examples.push(`${text} at ${this.t.toFixed(2)} s`);
  }

  look(poses, t = this.t) {
    this.t = t;
    const ids = this.cards ?? poses.map((_, i) => i);
    const P = ids.filter((i) => poses[i].visible !== false).map((i) => ({ i, list: pieces(poses[i], this.bendOn), pos: poses[i].pos, s: poses[i].scale ?? 1 }));
    const sign = new Map();
    let cutsNow = 0;
    for (let a = 0; a < P.length; a++) {
      for (let b = a + 1; b < P.length; b++) {
        const A = P[a], B = P[b];
        if (A.pos.distanceTo(B.pos) > CARD_H * 1.05 * Math.max(A.s, B.s) + 0.002) continue;
        if (this.ignore?.(A.i, B.i)) continue;
        let cut = false, close = false;
        A.list.forEach((pa, ka) => B.list.forEach((pb, kb) => {
          if (!cut && cuts(pa, pb)) cut = true;
          if (Math.abs(pa.n.dot(pb.n)) < PARALLEL || !overlaps(pa, pb)) return;
          const gap = d3.subVectors(pb.c, pa.c).dot(pa.n);
          const s = Math.sign(gap) * Math.sign(pa.n.dot(pb.n));
          const key = (A.i * 128 + B.i) * 16 + ka * 4 + kb;
          sign.set(key, s);
          const was = this.prev.get(key);
          if (was !== undefined && was !== s && s !== 0 && was !== 0) { this.counts.passes++; this.example(`pass ${A.i}/${B.i}`); }
          if (Math.abs(gap) < 0.9 * CARD_T) { close = true; this.counts.minGap = Math.min(this.counts.minGap, Math.abs(gap)); }
        }));
        if (cut) { cutsNow++; this.counts.cuts++; this.example(`cut ${A.i}/${B.i}`); }
        if (close) { this.counts.close++; this.example(`close ${A.i}/${B.i}`); }
      }
    }
    this.prev = sign;
    this.counts.frames++;
    if (cutsNow) { this.counts.cutFrames++; this.counts.worstCut = Math.max(this.counts.worstCut, cutsNow); }
  }

  report() {
    return { ...this.counts, minGap: Number.isFinite(this.counts.minGap) ? +(this.counts.minGap * 1000).toFixed(3) : null, examples: this.examples };
  }
}

const faceUpQ = (yaw) => new Quaternion().setFromEuler(new Euler(0, yaw, 0));
const faceDownQ = (yaw) => faceUpQ(yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI));
/** A pose as the deck view starts one: card `i`'s own back showing */
const blank = (i) => ({
  pos: new Vector3(), quat: new Quaternion(), bend: 0, axis: 0, peel: 0, scale: 1, visible: true, layer: backLayerOf(i), back: deckOf(i) & 1,
  mark: 0, glow: 0, edge: 0, dim: 0
});

/** `count` cards (ids 0 to count-1) squared face down on `spot`, as Table.reset leaves them: card 0 at the bottom. Order: top first. */
export function squaredPoses(count, spot = { x: 0, z: 0 }) {
  const poses = Array.from({ length: count }, (_, i) => Object.assign(blank(i), { pos: new Vector3(spot.x, pileY(i), spot.z), quat: faceDownQ(0) }));
  return { poses, order: [...Array(count).keys()].reverse() };
}

/** A camera where the games put one for a table this shape (near enough for the hand's poses) */
export function standInCamera(aspect = 16 / 9) {
  const camera = new PerspectiveCamera(aspect < 1 ? 50 : 42, aspect, 0.05, 40);
  camera.position.set(0, FELT_Y + (aspect < 1 ? 1.25 : 0.95), aspect < 1 ? 0.75 : 0.9);
  camera.lookAt(0, FELT_Y, 0.02);
  camera.updateMatrixWorld(true);
  return camera;
}

/**
 * A Table with only what its poses and moves use: seats, a stage with a camera, no carpet, plates or sound. `deck`: a stand-in deck (for
 * the moves). Its hand is the real Hand's add() and pose3d() on a row of slots across the bottom of the screen.
 */
export function standInTable({ seats = 4, direction = 'cw', spot = { x: 0, z: 0 }, aspect = 16 / 9, deck = null, options = {} } = {}) {
  const width = 1280, height = Math.round(width / aspect);
  const camera = standInCamera(aspect);
  const stage = { width, height, aspect, camera, request() {}, shadowsDirty: false };
  const t = Object.create(Table.prototype);
  Object.assign(t, { stage, options: { deckSpot: spot, ...options }, deckSpot: spot, seating: new Seating(seats, { direction }), handSeat: 0, fans: new Map(), deck, sound() {}, changed() {} });
  const hand = Object.create(Hand.prototype);
  Object.assign(hand, {
    stage, deck, cards: [], flying: new Set(), state: new Map(), depthRank: new Map(), selected: new Set(), dim: new Set(), glow: new Set(),
    cursor: -1,
    applySort() { this.depthRank = new Map(this.cards.map((c, k) => [c, k])); },
    relayout() {},
    sync() {},
    emitSelect() {},
    // Slots that don't move as cards come and go (the real hand glides them; that's not what these tests check)
    slotOf(c) { const k = this.cards.indexOf(c); return { x: width / 2 + (k - 6) * 40, y: height - 70, rot: 0, lift: 0, h: 150 }; }
  });
  t.hand = hand;
  return t;
}

/** Hand cards as the hand draws them: held up in front of the camera, overlapping in a row */
function heldPoses(table, cards) {
  table.hand.cards = cards.slice();
  table.hand.applySort();
  return cards.map((c) => table.hand.pose3d(table.hand.slotOf(c), table.hand.depthIndex(c)));
}

/**
 * The table at the end of a hand, as a game leaves it for the next shuffle. `kind`:
 *   'patience'  Solitaire left mid-game: seven columns of face-down cards with face-up runs on them, foundations, the stock and waste;
 *   'tricks'    tricks won, face down in piles in front of their winners, and the last trick face up in the middle (Bridge, Shengji);
 *   'climbing'  the seats' fans of what they still hold, each seat's last play face up in a row, an earlier pile of plays face up and
 *               askew beside the deck spot, five cards held in your hand, and the rest squared on the deck spot (Big Two, Guandan, Crazy Eights).
 * Returns { poses, order } (order: every card, as Table.shuffle passes them: by id).
 */
export function endOfHandPoses(count, { kind = 'tricks', spot = { x: 0, z: 0 }, seats = 4 } = {}) {
  const poses = Array.from({ length: count }, (_, i) => blank(i));
  const table = standInTable({ seats, spot });
  const ids = [...Array(count).keys()];
  // Which card goes where: a fixed scramble, so packs mix as they do in play
  const scr = ids.slice().sort((a, b) => ((a * 7919) % 104729) - ((b * 7919) % 104729));
  let next = 0;
  const take = (n) => scr.slice(next, (next += n));
  const put = (i, p) => Object.assign(poses[i], { pos: p.pos.clone(), quat: p.quat.clone(), scale: p.scale ?? 1, bend: p.bend ?? 0, peel: p.peel ?? 0 });
  if (kind === 'tricks') {
    const last = take(seats);
    last.forEach((c, s) => put(c, table.trickPose(s)));
    const rest = count - next;
    for (let s = 0; s < seats; s++) {
      const pile = take(s === seats - 1 ? count - next : Math.floor(rest / seats));
      const at = table.seating.spot(s, 0.1, 0.12);
      pile.forEach((c, k) => put(c, { pos: new Vector3(at.x + Math.sin(k * 1.7) * 0.003, pileY(k), at.z + Math.cos(k * 2.3) * 0.003), quat: faceDownQ(at.facing + (k % 4) * 0.05) }));
    }
  } else if (kind === 'patience') {
    // Solitaire mid-game: seven columns (face down, then a face-up run down the screen), four foundations, the stock and the waste
    for (let col = 0; col < 7 && next < count; col++) {
      const x = (col - 3) * CARD_W * 1.12;
      const down = take(Math.min(col, count - next)), upRun = take(Math.min(1 + (col % 4), count - next));
      down.forEach((c, k) => put(c, { pos: new Vector3(x, pileY(k), -0.05 + k * 0.006), quat: faceDownQ(0) }));
      upRun.forEach((c, k) => put(c, { pos: new Vector3(x, pileY(down.length + k), -0.05 + down.length * 0.006 + k * 0.022), quat: faceUpQ(0) }));
    }
    for (let f = 0; f < 4 && next < count; f++) {
      const pile = take(Math.min(3 + f, count - next));
      pile.forEach((c, k) => put(c, { pos: new Vector3((f - 0.5) * CARD_W * 1.12, pileY(k), -0.17), quat: faceUpQ(0) }));
    }
    const waste = take(Math.min(3, count - next));
    waste.forEach((c, k) => put(c, { pos: new Vector3(-3 * CARD_W * 1.12 + CARD_W * 1.12 + k * 0.012, pileY(k), -0.17), quat: faceUpQ(0) }));
    const stock = take(count - next);
    stock.forEach((c, k) => put(c, { pos: new Vector3(-3 * CARD_W * 1.12, pileY(k), -0.17), quat: faceDownQ(0) }));
  } else {
    const held = take(5);
    heldPoses(table, held).forEach((p, k) => put(held[k], p));
    for (let s = 1; s < seats; s++) {
      const fan = take(3 + s);
      fan.forEach((c, k) => put(c, table.fanPose(s, k, fan.length)));
      const play = take(s);
      play.forEach((c, k) => put(c, table.playPose(s, k, play.length)));
    }
    const pile = take(Math.min(18, count - next - 6));
    pile.forEach((c, k) => {
      const j = Math.sin(k * 12.9898) * 43758.5453, r = j - Math.floor(j) - 0.5;
      // As Crazy Eights' discard pile lies beside its stock (9.6 cm between their middles)
      put(c, { pos: new Vector3(spot.x + 0.096 + r * 0.01, pileY(k), spot.z + r * 0.006), quat: faceUpQ(r * 0.35) });
    });
    const stub = take(count - next);
    stub.forEach((c, k) => put(c, { pos: new Vector3(spot.x, pileY(k), spot.z), quat: faceDownQ(0) }));
  }
  return { poses, order: ids };
}

/** A stand-in for DeckView over `poses`: what shuffle.js and DeckView.move use */
export class StandInDeck {
  constructor(poses) {
    this.poses = poses;
    this.count = poses.length;
    this.atlas = { ensure() {} };
    this.bendOn = true;
    this.moving = [];
    this.inMove = false;
  }

  pose(i) { return this.poses[i]; }

  backLayer(i) { return BACK_LAYERS[this.poses[i].back & 1]; }

  set(i, patch) {
    const p = this.poses[i];
    if (patch.pos && !this.inMove && this.moving[i]) this.moving[i] = null;
    if (patch.pos) p.pos.copy(patch.pos);
    if (patch.quat) p.quat.copy(patch.quat);
    for (const k of ['bend', 'axis', 'peel', 'scale', 'visible', 'layer', 'back', 'mark', 'glow', 'edge', 'dim']) if (patch[k] !== undefined) p[k] = patch[k];
  }

  setFace(i, face) { this.set(i, { layer: face == null || face < 0 ? this.backLayer(i) : face }); }
}

/** A stand-in deck that moves cards with DeckView's own move() */
export class MovingStandIn extends StandInDeck {}
MovingStandIn.prototype.move = DeckView.prototype.move;
MovingStandIn.prototype.drop = DeckView.prototype.drop;
MovingStandIn.prototype.stop = DeckView.prototype.stop;

/** A clock the tests step: anim.js reads performance.now() when a tween starts and gets tick(seconds) each frame */
export function steppedClock() {
  let ms = 1000;
  performance.now = () => ms;
  return { step(seconds) { ms += seconds * 1000; return ms / 1000; }, now: () => ms / 1000 };
}

/** A 32-bit generator from a string (xmur3 into mulberry32), as the shows take */
export function seededRng(text) {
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

/**
 * Plays `run(deck)` (a show, a deal) on a stand-in deck from `start` at 60 frames a second, checking every frame. `skipAt`: a tap that
 * skips `group` after that many seconds; after a skip the cards jump rather than move, so from then on each frame is checked alone
 * (cuts and cards too close), not against the one before. Returns the watch's report with `seconds`.
 */
export async function watchRun(anim, clock, { poses, deck = new StandInDeck(poses), bendOn = true, skipAt = Infinity, group = 'shuffle', ignore = null }, run) {
  const watch = new CrossingWatch({ bendOn, ignore });
  deck.onSwap = (...ids) => watch.forget(...ids);
  let done = false, error = null;
  const going = Promise.resolve().then(() => run(deck)).then(() => { done = true; }, (e) => { error = e; done = true; });
  let seconds = 0;
  watch.look(deck.poses, 0);
  while (!done && seconds < 60) {
    await new Promise((r) => setImmediate(r));
    clock.step(1 / 60);
    seconds += 1 / 60;
    if (seconds >= skipAt) { anim.finish(group); skipAt = -1; }
    anim.tick(clock.now());
    if (skipAt < 0) watch.prev = new Map();
    watch.look(deck.poses, seconds);
  }
  await going;
  anim.resume(group);
  if (error) throw error;
  return { ...watch.report(), seconds };
}

export const crossed = (r) => r.cuts + r.close + r.passes > 0;
export const sayCrossings = (label, r) => `${label}: ${r.cuts} cuts, ${r.close} too close, ${r.passes} pass-throughs (${r.examples.slice(0, 3).join('; ')})`;
