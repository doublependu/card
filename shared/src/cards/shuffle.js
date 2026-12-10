// The shuffle shows, played before each hand. Each starts by gathering every card into the deck spot and ends with the deck squared there,
// face down, flat and unbent, each card showing its own back. Any number of cards from 5 to 108 (two packs with jokers); with two packs
// the riffle's halves are the two packs, so it visibly interleaves the green backs with the red:
//   riffle  the air riffle: rise to the stage, split, bow, riffle in clumps (slowing in the middle), push together with a ripple and
//           sparks, bridge with a glint and a cascade, turn square, a Charlier cut, and settle (about 3 s)
//   wash    the casino scramble on the carpet: a spiral burst, two eddies turning opposite ways with trails, a spiral into a column
//   strip   at the stage: packets hop from pile to pile with an overshoot, then a twisted ribbon springs up across into the other hand
//   helix   at the stage: the deck stands on its edge, opens like a book around an axis along the screen's vertical into a turning helix
//           of fins that glints, and closes back into the deck
//   pack    the session's first: a new pack turns face up, spreads in a ribbon in new-deck order (two packs, two ribbons), turns face
//           down in a wave, and is swept up (then the air riffle)
// Quick gathers and riffles flat on the carpet (about 1.2 s, 1.3 s for 108); Off only gathers. The deck spot is a parameter
// (`spot: { x, z }`); the stage is a frame floating towards the camera (see choreo.js); without one, staged shows play on the deck spot.
// Effects come through `fx` (trails, snap, sound, glint), so this file draws nothing itself and runs in Node for the tests. It's only a
// show: the deal's order comes from the dealer's shuffle.
//
// Cards never pass through each other (poker's plan 2; tests/crossings.mjs checks every frame). The rules: two cards never share space;
// a card that overlaps another stays on its side of it until they no longer overlap; a card turns over only where it has room. The shows
// keep them with three devices:
//   - cards lying flat with a consistent order wherever they overlap can't cross, however they move across: the gather, the strip and
//     the spring keep every card flat at its own height, and the wash gets its heights from Layers (choreo.js);
//   - a stream of cards that all move by the same distance along their normals keeps each one at least a card's thickness from the
//     next (the riffle's drops, the spring's ribbon);
//   - blocks move rigidly (a face-up pile turning over, a packet), and fins around one axis meet only on the axis (the helix opens like
//     the pages of a book).

import { Vector3, Quaternion } from 'three';
import { skipped } from '../render/anim.js';
import { CARD_H, CARD_W, CARD_T, FELT_Y, BACK_LAYERS, faceOf, deckOf, pileY } from '../table/layout.js';
import { cardDrop } from './deck-view.js';
import {
  drive, span, smooth, easeOut, spring, midSlow, bezier, unit, Frame, carpetFrame, stackY, AXIS_Y, AXIS_Z, lerp, Layers, footprintsOverlap
} from './choreo.js';

const GROUP = 'shuffle';
export const SHUFFLE_GROUP = GROUP;
/** The shows, by name (`?shuffle=` takes these) */
export const SHOWS = ['riffle', 'wash', 'strip', 'helix', 'pack'];

const FLIP = new Quaternion().setFromAxisAngle(AXIS_Z, Math.PI);
const P = new Vector3(), Q = new Quaternion(), LP = new Vector3(), LQ = new Quaternion(), RQ = new Quaternion(), TQ = new Quaternion();
const A3 = new Vector3(), B3 = new Vector3();
const F = new Frame();

/** Face down in a frame, turned `yaw` about its y */
const fd = (yaw, out = LQ) => out.setFromAxisAngle(AXIS_Y, yaw).multiply(FLIP);
/** Card i's own back, as a texture layer (the deck view knows; a stand-in in the tests may not) */
const backOf = (deck, i) => deck.backLayer?.(i) ?? BACK_LAYERS[(deck.pose(i).back ?? deckOf(i)) & 1];
/** How far past one pack a show is (0 for 52 or 54 cards, 1 for 108): the shows stretch a little for two packs */
const extraOf = (n) => Math.min(1, Math.max(0, (n - 54) / 54));
/** Where a show plays on the carpet: the deck spot pulled most of the way to the table's middle */
const middleOf = (spot) => ({ x: spot.x * 0.4, z: spot.z * 0.4 });
/** Quadratic ease out: moving from the start, at rest at the end */
const outQuad = (t) => 1 - (1 - t) * (1 - t);
/** A card's yaw on the carpet (about the vertical), from its rotation */
const yawOfQ = (q) => { const z = B3.set(0, 0, 1).applyQuaternion(q); return Math.atan2(z.x, z.z); };

// A new pack's order: spades, hearts, clubs, diamonds, each ace to king, then the jokers (black, red)
const SUIT_PLACE = [2, 3, 1, 0];
const packPlace = (face) => (face >= 52 ? face : SUIT_PLACE[face & 3] * 13 + ((face >> 2) === 12 ? 0 : (face >> 2) + 1));
/** A card's place in two new packs laid one after the other */
export const newPackKey = (card) => deckOf(card) * 64 + packPlace(faceOf(card));

function place(deck, frame, i, lp, lq, extra = null) {
  frame.toWorld(lp, lq, P, Q);
  const patch = extra ?? {};
  patch.pos = P;
  patch.quat = Q;
  deck.set(i, patch);
}

/** Shortest-way angle lerp */
const lerpAngle = (a, b, t) => a + ((((b - a) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) * t;

/** How a card lies: flat (face up or down), or held up (your hand, hanging in front of the camera) */
function lieOf(p) {
  const face = new Vector3(0, 1, 0).applyQuaternion(p.quat);
  const flat = Math.abs(face.y) > 0.999;
  return { face, flat, up: flat && face.y > 0 };
}

/**
 * Before the gather proper, where the table needs it (a rigid move can't pass a card through another):
 *   - face-up piles turn over, each as one block (cards that overlap are one pile), about a level line through its middle along its
 *     longer side, raised so no part goes lower than it started: a pile of plays or a discard pile turns over as you'd pick it up;
 *   - cards held up in your hand move apart in their own plane, the front ones a little forwards, so that none overlaps another when
 *     each tips over in the gather.
 */
async function prepareGather(ctx, cards, duration) {
  const { deck } = ctx;
  const info = cards.map((i) => { const p = deck.pose(i); return { i, ...lieOf(p), pos: p.pos.clone(), quat: p.quat.clone(), scale: p.scale ?? 1, bend: p.bend ?? 0 }; });
  const ups = info.filter((c) => c.up);
  const held = info.filter((c) => !c.flat);
  if (!ups.length && held.length < 2) return;
  // Face-up piles: connected by overlaps
  for (const c of ups) c.yaw = yawOfQ(c.quat);
  const piles = [];
  const seen = new Set();
  for (const c of ups) {
    if (seen.has(c)) continue;
    const pile = [c];
    seen.add(c);
    for (let k = 0; k < pile.length; k++) {
      for (const o of ups) {
        if (seen.has(o)) continue;
        if (footprintsOverlap(pile[k].pos.x, pile[k].pos.z, pile[k].yaw, pile[k].scale, o.pos.x, o.pos.z, o.yaw, o.scale, 0.003)) { seen.add(o); pile.push(o); }
      }
    }
    const xs = pile.map((c2) => c2.pos.x), zs = pile.map((c2) => c2.pos.z), ys = pile.map((c2) => c2.pos.y);
    const wide = Math.max(...xs) - Math.min(...xs) >= Math.max(...zs) - Math.min(...zs);
    // Along the longer side: a row of plays turns about the line along the row, a pile or a lone card about a card's length
    const axis = pile.length === 1 || Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) < 0.01
      ? new Vector3(Math.sin(pile[0].yaw), 0, Math.cos(pile[0].yaw))
      : wide ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1);
    const pivot = new Vector3((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2);
    const low0 = Math.min(...pile.map((c2) => c2.pos.y - cardDrop(c2.quat, c2.scale)));
    piles.push({ cards: pile, axis, pivot, low0, now: pile.map(() => ({ pos: new Vector3(), quat: new Quaternion() })) });
  }
  // Held cards: apart along the hand's row (the cards' own x), the front ones (higher in the drawing order) forwards along the normal
  let spread = null;
  if (held.length > 1) {
    const x = new Vector3(), n = new Vector3();
    for (const c of held) { x.add(A3.set(1, 0, 0).applyQuaternion(c.quat)); n.add(c.face); }
    x.normalize();
    n.normalize();
    const along = held.map((c) => c.pos.dot(x));
    const mid = (Math.min(...along) + Math.max(...along)) / 2;
    const ranked = held.map((c, k) => ({ c, a: along[k] })).sort((a, b) => a.a - b.a);
    const s = held.reduce((m, c) => Math.max(m, c.scale), 0);
    const sep = CARD_W * s * 1.15;
    // Forwards in the order the hand draws them (the later the nearer)
    const byDepth = held.slice().sort((a, b) => a.pos.dot(n) - b.pos.dot(n));
    spread = ranked.map(({ c, a }, k) => ({
      c, dx: mid + (k - (ranked.length - 1) / 2) * sep - a, dn: byDepth.indexOf(c) * 0.003 * Math.max(0.3, s), x, n
    }));
  }
  const turn = new Quaternion();
  const lowest = (list) => Math.min(...list.map((c) => c.pos.y - cardDrop(c.quat, c.scale)));
  for (const pile of piles) for (const c of pile.cards) deck.set(c.i, { bend: 0, peel: 0 });
  await drive(duration, (t) => {
    const u = smooth(t);
    for (const pile of piles) {
      turn.setFromAxisAngle(pile.axis, Math.PI * u);
      pile.cards.forEach((c, k) => {
        const now = pile.now[k];
        now.pos.copy(c.pos).sub(pile.pivot).applyQuaternion(turn).add(pile.pivot);
        now.quat.copy(c.quat).premultiply(turn);
        now.scale = c.scale;
      });
      const raise = Math.max(0, pile.low0 - lowest(pile.now)) + 0.003 * Math.sin(Math.PI * t);
      pile.cards.forEach((c, k) => deck.set(c.i, { pos: P.copy(pile.now[k].pos).setY(pile.now[k].pos.y + raise), quat: pile.now[k].quat }));
    }
    if (spread) {
      for (const s of spread) deck.set(s.c.i, { pos: P.copy(s.c.pos).addScaledVector(s.x, s.dx * u).addScaledVector(s.n, s.dn * u) });
    }
  }, { group: GROUP });
}

/**
 * Every card into the deck spot. Face-up piles turn over first, and your hand's cards move apart (prepareGather). The cards already
 * squared there (the deck that's left) stay at the bottom. The rest, all at once:
 *   rise   each to a height of its own (a card held up tips over face down), so that every card that lies on another rises above it;
 *   swirl  across to the deck spot on curved paths at those heights, spinning flat, growing to real size;
 *   settle down onto the deck together.
 * Each card's height is fixed by its place in the new pile: the farthest first (lowest), except that a card that lay on another goes
 * above it. `order` 'packs': deck 1's cards go under deck 0's where nothing stops it, so the halves of a two-pack riffle are the two
 * packs. Returns the order, top first.
 */
export async function gatherDeck(ctx, cards, { duration = 0.55, order = 'far', prepare = 0.24 } = {}) {
  const { deck, r } = ctx;
  const spot = ctx.spot;
  for (const i of cards) deck.set(i, { visible: true, glow: 0, dim: 0, mark: 0, peel: 0, edge: 0 });
  await prepareGather(ctx, cards, prepare);
  if (skipped(GROUP)) return cards.slice();
  const list = cards.map((i, k) => {
    const p = deck.pose(i);
    const { face, flat } = lieOf(p);
    // A card that isn't flat (yours, held up) tips over face down about the level axis that takes its face straight down
    let tip = null;
    if (!flat) {
      const axis = new Vector3(face.z, 0, -face.x);
      if (axis.lengthSq() < 1e-8) axis.set(1, 0, 0);
      tip = { axis: axis.normalize(), angle: Math.acos(Math.max(-1, Math.min(1, -face.y))) };
    }
    const lying = tip ? new Quaternion().setFromAxisAngle(tip.axis, tip.angle).multiply(p.quat) : p.quat;
    const yaw = yawOfQ(lying);
    const scale = p.scale ?? 1;
    const far = Math.hypot(p.pos.x - spot.x, p.pos.z - spot.z);
    const home = flat && face.y < 0 && far < 0.002 && Math.abs(Math.sin(yaw)) < 0.01 && scale === 1 && !p.bend;
    return { i, k, pos: p.pos.clone(), quat: p.quat.clone(), bend: p.bend, scale, far, yaw, flat, tip, up: flat && face.y > 0, home, pack: deckOf(i) & 1, spin: (r() - 0.5) * 2.4 };
  });
  const stub = list.filter((c) => c.home).sort((a, b) => a.pos.y - b.pos.y);
  const rest = list.filter((c) => !c.home);
  // A card that lies on another (overlapping it, higher) must go above it: placed after it; of those ready, (deck 1 first, for 'packs')
  // the farthest first
  for (const c of rest) c.under = rest.filter((o) => o !== c && o.pos.y < c.pos.y && footprintsOverlap(c.pos.x, c.pos.z, c.yaw, c.scale, o.pos.x, o.pos.z, o.yaw, o.scale, 0.002));
  const placed = new Set(), ranked = [];
  const packs = order === 'packs';
  const better = (c, b) => {
    if (packs && c.pack !== b.pack) return c.pack > b.pack;
    if (Math.abs(c.far - b.far) > 1e-9) return c.far > b.far;
    return c.pos.y < b.pos.y;
  };
  while (ranked.length < rest.length) {
    let best = null;
    for (const c of rest) {
      if (placed.has(c) || !c.under.every((u) => placed.has(u))) continue;
      if (!best || better(c, best)) best = c;
    }
    placed.add(best);
    ranked.push(best);
  }
  const m = stub.length;
  ranked.forEach((c, s) => {
    c.end = pileY(m + s);
    // The swirl's height: above the deck that's left, a little over two thicknesses apart
    c.alt = pileY(m) + 0.008 + s * CARD_T * 2.2;
    const d = A3.set(spot.x - c.pos.x, 0, spot.z - c.pos.z);
    const dist = Math.hypot(d.x, d.z);
    const perp = new Vector3(-d.z, 0, d.x).normalize().multiplyScalar(dist * 0.32);
    c.p0 = new Vector3(c.pos.x, 0, c.pos.z);
    c.p1 = c.p0.clone().add(perp);
    c.p3 = new Vector3(spot.x, 0, spot.z);
    c.p2 = c.p3.clone().addScaledVector(perp, -0.35);
    c.moves = dist > 0.002;
  });
  const flipped = new Quaternion(), turn = new Quaternion();
  await drive(duration, (t) => {
    const uA = smooth(span(t, 0, 0.3)), uB = smooth(span(t, 0.3, 0.85)), uC = smooth(span(t, 0.8, 1));
    for (const c of ranked) {
      const y = lerp(lerp(c.pos.y, c.alt, uA), c.end, uC);
      if (c.moves) bezier(c.p0, c.p1, c.p2, c.p3, uB, P);
      else P.copy(c.p0);
      P.y = y;
      if (uB > 0) fd(lerpAngle(c.yaw, 0, uB) + c.spin * uB * (1 - uB) * 4, Q);
      else if (c.tip) Q.copy(c.quat).premultiply(turn.setFromAxisAngle(c.tip.axis, c.tip.angle * uA));
      else Q.slerpQuaternions(c.quat, fd(c.yaw, flipped), uA);
      // Real size while flat at its own height (the swirl): a card that grows elsewhere might reach one it didn't overlap
      deck.set(c.i, { pos: P, quat: Q, bend: c.bend * (1 - uA), scale: lerp(c.scale, 1, uB) });
    }
  }, { group: GROUP });
  for (const c of list) deck.set(c.i, { layer: backOf(deck, c.i) });
  return [...stub, ...ranked].map((c) => c.i).reverse();
}

/** The squared deck from one frame to another; `lead`: which end moves first ('top' rising, 'bottom' settling) */
export function pileMove(ctx, order, from, to, duration, lead = 'top') {
  const n = order.length;
  return drive(duration, (t) => {
    order.forEach((i, idx) => {
      const h = n - 1 - idx;
      const u = smooth(Math.min(1, Math.max(0, (t - ((lead === 'top' ? idx : h) / Math.max(1, n - 1)) * 0.06) / 0.94)));
      from.lerp(to, u, F);
      LP.set(0, stackY(h), 0);
      place(ctx.deck, F, i, LP, fd(0), { bend: 0 });
    });
  }, { group: GROUP });
}

/**
 * The riffle in a frame. The deck splits into two halves end to end, the top half sliding aside above the bottom one, turning inwards;
 * once apart they rise, tilt their inner ends up and bow; then cards drop from the bottom of each half in alternating clumps of 1-3 (the
 * middle at 60% speed) onto the merged pile, which the halves rise above as it grows. Every card drops by the same height, so each stays
 * at least a card's thickness above the one before it, with its tilt and bow easing off as it falls. Then the pile is pushed together
 * (a ripple and sparks), and (with `bridge`) arches, glints and cascades flat from the bottom, and turns back lengthwise with a spring.
 * Returns the new order, top first.
 */
export async function riffleIn(ctx, order, fr, { duration = 1.45, bend = true, edge = false, bridge = true } = {}) {
  const { r, fx, deck } = ctx;
  const n = order.length;
  const top = order.slice(0, n >> 1), bottom = order.slice(n >> 1);
  const gap = CARD_H / 2 + 0.005;
  const T = bridge ? { split: 0.1, rise: 0.2, riffle: 0.6, push: 0.67, bridge: 0.86 } : { split: 0.14, rise: 0.26, riffle: 0.72, push: 0.86, bridge: 0.86 };
  // How far each card drops, and the halves' tilt and bow (towards the backs: the middle up)
  const DROP = 0.025, TILT = 0.2, COS = Math.cos(TILT);
  const bowMax = bend ? -0.2 : 0;
  // Who drops when: from the bottom of each half, alternating clumps
  const drops = [];
  const clumpStart = [];
  let a = bottom.length - 1, b = top.length - 1;
  let fromLeft = r() < 0.5;
  while (a >= 0 || b >= 0) {
    const clump = 1 + Math.floor(r() * 3);
    let first = true;
    for (let c = 0; c < clump; c++) {
      if (fromLeft && a >= 0) { drops.push(bottom[a--]); clumpStart.push(first); first = false; }
      else if (!fromLeft && b >= 0) { drops.push(top[b--]); clumpStart.push(first); first = false; }
    }
    fromLeft = !fromLeft;
    if (a < 0) fromLeft = false;
    if (b < 0) fromLeft = true;
  }
  const info = new Map();
  top.forEach((i, j) => info.set(i, { side: 1, m: top.length - 1 - j }));
  bottom.forEach((i, j) => info.set(i, { side: -1, m: bottom.length - 1 - j }));
  order.forEach((i, idx) => { info.get(i).h0 = n - 1 - idx; });
  const flight = Math.min(0.12, 0.1 / duration);
  const window = T.riffle - T.rise - flight;
  // A clump falls together, as one: its cards leave at the same moment and keep their places against each other all the way down
  let release = 0, twist = 0;
  drops.forEach((i, k) => {
    const c = info.get(i);
    c.k = k;
    if (clumpStart[k]) { release = T.rise + midSlow(k / Math.max(1, n - 1)) * window; twist = (r() - 0.5) * 0.3; }
    c.release = release;
    c.twist = twist;
  });
  // Each half's base (the height its bottom slot would have) at each release: the clump leaving is then exactly DROP above where it lands
  const halves = { 1: { v0: stackY(bottom.length), knots: [] }, [-1]: { v0: stackY(0), knots: [] } };
  drops.forEach((i, k) => {
    if (!clumpStart[k]) return;
    const c = info.get(i);
    halves[c.side].knots.push({ t: c.release, v: stackY(c.k) + DROP - c.m * CARD_T * COS });
  });
  const base = (side, t) => {
    const { v0, knots } = halves[side];
    if (!knots.length || t <= T.split) return v0;
    if (t <= knots[0].t) return lerp(v0, knots[0].v, smooth(span(t, T.split, T.rise)));
    for (let j = 1; j < knots.length; j++) if (t <= knots[j].t) return lerp(knots[j - 1].v, knots[j].v, (t - knots[j - 1].t) / (knots[j].t - knots[j - 1].t));
    return knots[knots.length - 1].v;
  };
  let nextSound = 0, snapped = false;
  const W = T.bridge - T.push;
  await drive(duration, (t) => {
    // Sounds: a grain at each clump's release, at most a few a frame (a skip would fire them all)
    let fired = 0;
    while (nextSound < drops.length && t >= info.get(drops[nextSound]).release) {
      if (clumpStart[nextSound] && fired++ < 2) fx.sound('grain');
      nextSound++;
    }
    const us = smooth(span(t, 0, T.split));
    const ur = smooth(span(t, T.split, T.rise));
    const push = span(t, T.riffle, T.push);
    const arch = bridge ? smooth(span(t, T.push, T.push + W * 0.3)) : 0;
    const turn = span(t, T.bridge, 1);
    if (bridge && edge) fx.glint(t > T.push && t < T.bridge ? span(t, T.push + W * 0.1, T.push + W * 0.6) * 1.6 - 0.3 : -1, t > T.push && t < T.bridge ? 1.2 : 0);
    if (!snapped && push > 0.6) {
      snapped = true;
      fr.toWorld(A3.set(0, stackY(n), 0), null, B3);
      fx.snap(B3, 1);
    }
    for (const i of order) {
      const c = info.get(i);
      const v = span(t, c.release, c.release + flight);
      const tiltNow = -c.side * TILT * ur;
      let x, y, yaw, tilt, bendNow, edgeNow = 0;
      if (v <= 0) {
        // Held in its half: split aside at its height, then raised on the half's base, tilted and bowed, stacked along the half's normal
        const bx = c.side * gap * us;
        const v0 = base(c.side, t);
        x = bx - Math.sin(tiltNow) * c.m * CARD_T;
        y = v0 + Math.cos(tiltNow) * c.m * CARD_T;
        yaw = (Math.PI / 2) * us;
        tilt = tiltNow;
        bendNow = bowMax * ur;
      } else {
        // Dropping onto the merged pile: down by DROP; the tilt and bow ease off early in the fall, and only then does it move inwards,
        // so two cards dropping from opposite halves meet only once both lie flat
        const fall = outQuad(v);
        const level = 1 - smooth(span(v, 0, 0.35));
        const x0 = c.side * gap - Math.sin(-c.side * TILT) * c.m * CARD_T;
        const mx = c.side * CARD_H * 0.28;
        x = lerp(x0, mx, smooth(span(v, 0.15, 0.85)));
        y = stackY(c.k) + DROP * (1 - fall);
        yaw = Math.PI / 2 + c.twist * Math.sin(Math.PI * v);
        tilt = -c.side * TILT * level;
        bendNow = bowMax * level;
        edgeNow = edge ? Math.sin(Math.PI * v) : 0;
        if (v >= 1) {
          // Merged: pushed together with a spring, then (bridge) arched and cascaded flat from the bottom, then turned lengthwise
          x = mx * (1 - spring(push, { freq: 2.6, damp: 6 }));
          y = stackY(c.k);
          tilt = 0;
          bendNow = 0;
          edgeNow = 0;
          if (bridge) {
            const f = c.k / Math.max(1, n - 1);
            const wave = smooth(span(t, T.push + W * (0.45 + f * 0.4), T.push + W * (0.6 + f * 0.4)));
            const held = arch * (1 - wave);
            bendNow = (bend ? -0.3 : 0) * held;
            y += 0.008 * held;
            edgeNow = edge ? 0.8 * Math.sin(Math.PI * wave) * arch : 0;
          }
          yaw = (Math.PI / 2) * (1 - spring(turn, { freq: 1.6, damp: 7 }));
        }
      }
      LP.set(x, y, 0);
      // Tilt (about the frame's z, lifting the inner end), then yaw
      TQ.setFromAxisAngle(AXIS_Z, tilt).multiply(RQ.setFromAxisAngle(AXIS_Y, yaw)).multiply(FLIP);
      place(deck, fr, i, LP, TQ, { bend: bendNow, axis: 0, peel: 0, edge: edgeNow });
    }
  }, { group: GROUP });
  fx.glint(-1, 0);
  return drops.slice().reverse();
}

/**
 * A Charlier cut: the top packet opens like a book from its left edge, the bottom one slides out from under it, the top packet closes and
 * drops to the bottom, and only then does the bottom one come back over it, above it
 */
export async function charlier(ctx, order, fr, { duration = 0.45 } = {}) {
  const { deck, r, fx } = ctx;
  const n = order.length;
  // The top packet: about a third to two thirds of the deck (18-34 of 52)
  const c = Math.max(1, Math.min(n - 1, Math.round(n * (0.35 + r() * 0.3))));
  const W = CARD_W;
  const base = (n - c) * CARD_T;
  // The bottom packet's arc over the top one: higher for a thicker packet
  const ARC = 0.035 + c * CARD_T;
  let snapped = false;
  await drive(duration, (t) => {
    if (!snapped && t > 0.97) { snapped = true; fx.sound('snap', 0.5); }
    const theta = 1.9 * smooth(span(t, 0, 0.3)) * (1 - smooth(span(t, 0.42, 0.68)));
    const drop = base * smooth(span(t, 0.42, 0.68));
    const s = span(t, 0.7, 1);
    const out = W * 1.15 * smooth(span(t, 0.16, 0.4)) * (1 - smooth(s));
    const swing = -0.3 * Math.sin(Math.PI * s);
    const cs = Math.cos(theta), sn = Math.sin(theta);
    order.forEach((i, idx) => {
      const h = n - 1 - idx;
      if (idx < c) {
        const rx = W / 2, ry = stackY(h) - base;
        LP.set(-W / 2 + rx * cs - ry * sn, base - drop + rx * sn + ry * cs, 0);
        TQ.setFromAxisAngle(AXIS_Z, theta).multiply(FLIP);
      } else {
        // Over the top packet as a block, its leading (left) edge up
        const ry = stackY(h) - stackY(0);
        LP.set(out - ry * Math.sin(swing), stackY(0) + ry * Math.cos(swing) + c * CARD_T * smooth(s) + ARC * Math.sin(Math.PI * s), 0);
        TQ.setFromAxisAngle(AXIS_Z, swing).multiply(FLIP);
      }
      place(deck, fr, i, LP, TQ, { bend: 0 });
    });
  }, { group: GROUP });
  return order.slice(c).concat(order.slice(0, c));
}

/**
 * The wash, on the carpet: burst out in a spiral, swirl in two eddies turning opposite ways (round the middle of the table, near the
 * deck spot), spiral into a column that snaps square. Two packs swirl wider. The cards' heights come from Layers: the burst keeps the
 * pile's order, the swirl lets cards slide over and under each other only where they're clear, and the column takes them in the order
 * they lie.
 */
export async function wash(ctx, order, { duration = 2.3 } = {}) {
  const { deck, r, fx } = ctx;
  const spot = ctx.spot;
  const mid = middleOf(spot);
  const n = order.length;
  const wide = 1 + 0.4 * extraOf(n);
  const eddies = [{ x: mid.x - 0.12, z: mid.z + 0.03, dir: 1 }, { x: mid.x + 0.12, z: mid.z + 0.03, dir: -1 }];
  const heights = order.map((_, k) => k);
  for (let k = n - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [heights[k], heights[j]] = [heights[j], heights[k]]; }
  const cards = order.map((i, idx) => ({
    i, idx, e: eddies[idx % 2], rad: (0.03 + r() * 0.085) * wide, phase: r() * Math.PI * 2, w: 1.5 + r() * 1.3, spin: (r() - 0.5) * 6,
    h: heights[idx], h0: n - 1 - idx, jitter: (r() - 0.5) * 0.4
  }));
  const layers = new Layers(order.slice().reverse());
  const at = new Map(cards.map((c) => [c.i, { x: 0, z: 0, yaw: 0, scale: 1, y: 0, rank: 0 }]));
  const T_B = 0.2, T_G = 0.66;
  fx.trails(true);
  fx.sound('whoosh');
  let whooshed = false, snapped = false;
  await drive(duration, (t) => {
    if (!whooshed && t > T_G) { whooshed = true; fx.sound('whoosh'); }
    if (!snapped && t > 0.965) { snapped = true; fx.snap(A3.set(spot.x, pileY(n), spot.z), 0.8); }
    for (const c of cards) {
      const land = Math.min(0.95, T_G + 0.08 + (c.h / Math.max(1, n - 1)) * 0.2);
      const g = span(t, T_G, land);
      const ang = c.phase + c.e.dir * (c.w * duration * t + 6 * g * g);
      const rr = c.rad * (1 + 0.18 * Math.sin(t * 9 + c.phase)) * (1 - g * g * g);
      const cx = lerp(c.e.x, spot.x, smooth(g)), cz = lerp(c.e.z, spot.z, smooth(g));
      const b = easeOut(span(t, (c.idx / n) * 0.05, T_B));
      // Along its path, spinning; on landing, squared (a little askew until the snap)
      const tangent = Math.atan2(-Math.sin(ang) * c.e.dir, Math.cos(ang) * c.e.dir * 0.8);
      const settle = c.jitter * (1 - spring(span(t, 0.965, 1), { freq: 2.4, damp: 6 }));
      const p = at.get(c.i);
      p.x = lerp(spot.x, cx + Math.cos(ang) * rr, b);
      p.z = lerp(spot.z, cz + Math.sin(ang) * rr * 0.8, b);
      p.yaw = lerpAngle(lerpAngle(0, tangent + c.spin * t, b), settle, smooth(g));
      // Alone it would lie on the carpet, then rise to its place in the column as it lands
      p.y = lerp(pileY(0), pileY(c.h), smooth(g)) + 0.004 * Math.sin(Math.PI * g);
      p.rank = t < T_B ? c.h0 : c.h;
    }
    layers.resolve(at);
    for (const c of cards) {
      const p = at.get(c.i);
      deck.set(c.i, { pos: P.set(p.x, p.y, p.z), quat: fd(p.yaw, Q), bend: 0 });
    }
  }, { group: GROUP });
  fx.trails(false);
  return layers.order.slice().reverse();
}

/**
 * Strip and spring, in a frame. The strip: packets rise off the top of pile A above both piles, hop across to B with a springy overshoot
 * in the air, and come straight down onto it. The spring: card by card from B's top, a twisted ribbon springs up and across into the
 * other hand, which holds the pile above (every card rises by the same height, so each stays above the one after it), and the pile
 * settles back down.
 */
export async function stripSpring(ctx, order, fr, { strip = 0.95, springTime = 0.85 } = {}) {
  const { deck, r, fx } = ctx;
  const n = order.length;
  const AX = -0.05, BX = 0.05;
  // Five or six packets (two more for two packs), at least three cards each when there are enough
  const count = Math.min(n, 5 + (r() < 0.5 ? 1 : 0) + (extraOf(n) > 0.5 ? 2 : 0));
  const least = Math.max(1, Math.min(3, Math.floor(n / count)));
  const sizes = [];
  let left = n;
  for (let k = 0; k < count - 1; k++) {
    const want = Math.round((left / (count - k)) * (0.6 + r() * 0.8));
    const s = Math.max(least, Math.min(want, left - (count - k - 1) * least));
    sizes.push(s);
    left -= s;
  }
  sizes.push(left);
  // Where each card goes: packet j lands on top of what's in B already
  const plan = new Map();
  let start = 0, base = 0;
  sizes.forEach((s, j) => {
    for (let q = 0; q < s; q++) plan.set(order[start + q], { j, hA: n - 1 - (start + q), hB: base + (s - 1 - q), lowA: n - start - s });
    start += s;
    base += s;
  });
  const HIGH = stackY(n) + 0.02;
  const hw = 0.84 / count;
  let hops = 0;
  await drive(strip * (1 + 0.15 * extraOf(n)), (t) => {
    while (hops < count && t >= 0.14 + hops * hw) { fx.sound('flick'); hops++; }
    const slide = smooth(span(t, 0, 0.12));
    for (const i of order) {
      const c = plan.get(i);
      const v = span(t, 0.14 + c.j * hw, 0.14 + c.j * hw + hw * 0.9);
      // Up clear of both piles, across with the overshoot, then down: the packet moves as a block
      const ux = span(v, 0.3, 0.8);
      const lift = (HIGH - stackY(c.lowA)) * smooth(span(v, 0, 0.3));
      const settle = smooth(span(v, 0.8, 1));
      const x = v > 0 ? lerp(AX, BX, spring(ux, { freq: 2.2, damp: 6 })) : lerp(0, AX, slide);
      const y = lerp(stackY(c.hA) + lift, stackY(c.hB), settle);
      LP.set(x, y, 0);
      TQ.setFromAxisAngle(AXIS_Z, -0.25 * Math.sin(Math.PI * ux)).multiply(FLIP);
      place(deck, fr, i, LP, TQ, { bend: 0 });
    }
  }, { group: GROUP });
  const inB = [...plan.entries()].sort((a, b) => b[1].hB - a[1].hB).map(([i]) => i);
  if (skipped(GROUP)) return inB;
  fx.trails(true);
  fx.sound('whoosh');
  // The other hand holds its pile this far above B's place
  const RISE = 0.045;
  let snapped = false;
  await drive(springTime * (1 + 0.15 * extraOf(n)), (t) => {
    if (!snapped && t > 0.97) { snapped = true; fr.toWorld(A3.set(0, stackY(n), 0), null, B3); fx.snap(B3, 0.7); }
    const down = smooth(span(t, 0.78, 1));
    inB.forEach((i, k) => {
      const h = n - 1 - k;
      const s0 = (k / Math.max(1, n - 1)) * 0.42;
      const v = span(t, s0, s0 + 0.32);
      // Up by RISE at a steady rate, across in an arc up the screen and back, turning about its own up
      const x = lerp(lerp(BX, AX, smooth(v)), 0, down);
      const y = stackY(h) + RISE * v * (1 - down);
      const z = -0.11 * Math.sin(Math.PI * v);
      const twist = 1.1 * Math.sin(Math.PI * v) * (k / Math.max(1, n - 1) - 0.5);
      LP.set(x, y, z);
      place(deck, fr, i, LP, fd(twist, TQ), { bend: 0 });
    });
  }, { group: GROUP });
  fx.trails(false);
  return inB;
}

/**
 * The helix, in a frame: the deck stands up on its long edge below an axis along the screen's vertical, its cards fan out around the
 * axis like the pages of a book (fins whose inner edges stay 1.5 cm from it, so fins at different angles never meet), slide apart along
 * it, open into a helix that turns once and glints as the backs swing round to face you, then close back into the deck the same way.
 * No two fins that overlap along the axis ever reach the same angle: with more cards, the fins sit closer along the axis and open less.
 * With two packs gathered as they lay, the fins mix the green backs and the red.
 */
export async function helix(ctx, order, fr, { duration = 1.9 } = {}) {
  const { deck, fx } = ctx;
  const n = order.length;
  const mid = (n - 1) / 2;
  const YC = 0.085, RC = 0.015 + CARD_W / 2, FAR = 2;
  // Along the axis: about 19 cm for a pack, a little more for two; fins that overlap along it (within a card's length) stay apart in angle
  const L = 0.19 * (1 + 0.2 * extraOf(n));
  const DZ = Math.min(0.0045, L / Math.max(1, n - 1));
  const ALPHA = Math.min(0.24, ((2 * Math.PI - 0.35) * DZ) / CARD_H);
  const EPS = CARD_T / RC;
  // Standing: the pile turned a quarter about its left bottom edge, and moved so its middle card is under the axis
  const pivotX = -CARD_W / 2;
  const TX = CARD_W / 2 + (n / 2) * CARD_T, TY = YC - RC - CARD_W / 2;
  let snapped = false;
  const cardQ = new Quaternion();
  await drive(duration * (1 + 0.1 * extraOf(n)), (t) => {
    const stand = smooth(span(t, 0, 0.12)) * (1 - smooth(span(t, 0.92, 1)));
    const curl = smooth(span(t, 0.12, 0.2)) * (1 - smooth(span(t, 0.86, 0.92)));
    const along = smooth(span(t, 0.2, 0.36)) * (1 - smooth(span(t, 0.78, 0.88)));
    const open = smooth(span(t, 0.36, 0.5)) * (1 - smooth(span(t, 0.66, 0.78)));
    const spin = 2 * Math.PI * smooth(span(t, 0.36, 0.84));
    fx.glint(t > 0.36 && t < 0.84 ? span(t, 0.4, 0.8) * 1.6 - 0.3 : -1, t > 0.36 && t < 0.84 ? 1.2 : 0);
    if (!snapped && t > 0.97) { snapped = true; fr.toWorld(A3.set(0, stackY(n), 0), null, B3); fx.snap(B3, 1); }
    // The axis: far off while the pile stands parallel, coming in to YC as the cards curl into a fan
    const rho = curl > 0 ? RC / Math.max(RC / FAR, curl) : FAR;
    order.forEach((i, idx) => {
      const h = n - 1 - idx;
      if (curl <= 0) {
        // The block: a quarter turn about the left bottom edge, and the move under the axis, together
        const beta = (Math.PI / 2) * stand;
        const dx = -pivotX, dy = stackY(h);
        const cs = Math.cos(beta), sn = Math.sin(beta);
        LP.set(pivotX + dx * cs - dy * sn + TX * stand, dx * sn + dy * cs + TY * stand, 0);
        TQ.setFromAxisAngle(AXIS_Z, beta).multiply(FLIP);
        place(deck, fr, i, LP, TQ, { bend: 0 });
        return;
      }
      // A fin around the axis at angle th, its centre rho from it (RC once curled)
      const k = idx - mid;
      const th = -Math.PI / 2 + k * (CARD_T / rho) + k * (ALPHA - EPS) * open + spin;
      const ax = 0, ay = YC - RC + rho;
      LP.set(ax + rho * Math.cos(th), ay + rho * Math.sin(th), -k * DZ * along);
      cardQ.setFromAxisAngle(AXIS_Z, th + Math.PI).multiply(FLIP);
      place(deck, fr, i, LP, cardQ, { bend: 0 });
    });
  }, { group: GROUP });
  fx.glint(-1, 0);
  return order.slice();
}

/**
 * A new pack, on the carpet near the middle of the table. The deck slides there; it turns face up as one block about its long edge;
 * with two packs, the top block slides back and lies down beside the bottom one, so each pack makes its own ribbon; each spreads into a
 * ribbon to the right in new-deck order (spades, hearts, clubs, diamonds, ace to king, then the jokers), each card resting on the one
 * before; a wave from the right turns each card over about its right edge onto the cards already turned (each lifts from its left side,
 * so it never touches the cards still face up, and comes down on the turned ones from above); and each ribbon is swept up from the right.
 * The back ribbon's block rises and slides over the front one, and the deck slides back to the deck spot. It's a show: a ribbon's cards
 * show its pack's faces in new-deck order whichever cards they are, and their backs again once turned.
 */
export async function newPack(ctx, order, options = {}) {
  const { deck, fx } = ctx;
  const spot = ctx.spot;
  const mid = middleOf(spot);
  const n = order.length;
  const two = n > 54;
  // Two packs have two more steps (the split and the merge): the rest go a little faster
  const { start = 0.28, turn = 0.4, split = 0.25, spread = 0.55, wave = 1.25, sweep = 0.5, merge = 0.3, slide = 0.3 } = two
    ? { start: 0.25, turn: 0.35, spread: 0.45, wave: 1.05, sweep: 0.4, slide: 0.25, ...options } : options;
  const rowGap = CARD_H * 1.3;
  const D = two ? 0.009 : 0.0125, HW = CARD_W / 2;
  // Rows: after the turn the deck is upside down, so the top block (the old bottom of the pile) is the back row
  const h = two ? n >> 1 : n;
  const rows = two
    ? [{ ids: order.slice(0, h), z: mid.z + rowGap / 2 }, { ids: order.slice(h), z: mid.z - rowGap / 2 }]
    : [{ ids: order.slice(), z: mid.z + 0.02 }];
  const longest = Math.max(...rows.map((row) => row.ids.length));
  const XP = mid.x - ((longest - 1) * D) / 2;
  const X0 = XP - CARD_W;
  const Z0 = rows[0].z;
  // Faces in new-deck order along each ribbon
  for (const row of rows) {
    const faces = row.ids.map(faceOf).sort((a, b) => packPlace(a) - packPlace(b));
    deck.atlas?.ensure?.([...new Set(faces)]);
    row.faces = faces;
  }
  const where = new Map();
  order.forEach((i, j) => where.set(i, j));
  // To the ribbon's start, flat, as a block
  const from = new Vector3(spot.x, 0, spot.z);
  await drive(start, (t) => {
    const u = smooth(t);
    order.forEach((i, j) => deck.set(i, { pos: P.set(lerp(from.x, X0, u), pileY(n - 1 - j), lerp(from.z, Z0, u)), quat: FLIP, bend: 0 }));
  }, { group: GROUP });
  if (skipped(GROUP)) return order.slice();
  rows.forEach((row) => row.ids.forEach((i, j) => deck.set(i, { layer: row.faces[j] })));
  const midY = FELT_Y + 0.0002 + (n * CARD_T) / 2;
  // The block turn about the right edge, at half the pile's thickness so no part dips into the carpet
  await drive(turn, (t) => {
    const phi = Math.PI * smooth(t);
    const cs = Math.cos(phi), sn = Math.sin(phi);
    order.forEach((i, j) => {
      const dx = -HW, dy = pileY(n - 1 - j) - midY;
      P.set(X0 + HW + dx * cs + dy * sn, midY - dx * sn + dy * cs, Z0);
      Q.setFromAxisAngle(AXIS_Z, -phi).multiply(FLIP);
      deck.set(i, { pos: P, quat: Q, bend: 0 });
    });
  }, { group: GROUP });
  fx.sound('flip');
  const up = new Quaternion();
  // Two packs: the top block (heights h and up) slides back to its row, above the front one, and once clear lies down on the carpet
  if (two && !skipped(GROUP)) {
    const back = rows[1];
    await drive(split, (t) => {
      const u = smooth(span(t, 0, 0.7)), down = smooth(span(t, 0.7, 1));
      back.ids.forEach((i, j) => deck.set(i, { pos: P.set(XP, lerp(pileY(h + j), pileY(j), down), lerp(Z0, back.z, u)), quat: up }));
    }, { group: GROUP });
  }
  // The ribbons: each block slides right and leaves its cards behind, each where it lies in height
  await drive(spread, (t) => {
    const u = smooth(t);
    for (const row of rows) row.ids.forEach((i, j) => deck.set(i, { pos: P.set(XP + j * D * u, pileY(j), row.z), quat: up }));
  }, { group: GROUP });
  // The wave, from the right: card j turns about its right edge; that edge rises before it's upright (only cards still face up are
  // under it then) and sinks after (only turned ones, which it comes down on). The cards show their own backs again once turned.
  let flips = 0;
  const shown = new Set();
  await drive(wave, (t) => {
    while (flips < 6 && t > flips * 0.15) { fx.sound('flick'); flips++; }
    for (const row of rows) {
      const m = row.ids.length;
      const w = 0.3, step = (1 - w) / Math.max(1, m - 1);
      row.ids.forEach((i, j) => {
        const s0 = (m - 1 - j) * step;
        const phi = Math.PI * smooth(span(t, s0, s0 + w));
        const hUp = pileY(j), hDown = pileY(m - 1 - j), hTop = Math.max(hUp, hDown);
        const y = phi < Math.PI / 2 ? lerp(hUp, hTop, phi / (Math.PI / 2)) : lerp(hTop, hDown, (phi - Math.PI / 2) / (Math.PI / 2));
        const px = XP + j * D + HW;
        P.set(px - HW * Math.cos(phi), y + HW * Math.sin(phi), row.z);
        Q.setFromAxisAngle(AXIS_Z, -phi);
        const patch = { pos: P, quat: Q, glow: Math.max(0, 1 - Math.abs(phi - Math.PI / 2) / 0.9) * 0.8 };
        if (phi > Math.PI / 2 && !shown.has(i)) { shown.add(i); patch.layer = backOf(deck, i); }
        deck.set(i, patch);
      });
    }
  }, { group: GROUP });
  for (const i of order) deck.set(i, { layer: backOf(deck, i), glow: 0 });
  // Swept up from the right: the packet slides left under each card in turn
  await drive(sweep, (t) => {
    for (const row of rows) {
      const m = row.ids.length;
      const X = lerp(XP + (m - 1) * D + CARD_W, XP + CARD_W, smooth(t));
      row.ids.forEach((i, j) => deck.set(i, { pos: P.set(Math.min(XP + j * D + CARD_W, X), pileY(m - 1 - j), row.z), quat: FLIP, glow: 0 }));
    }
  }, { group: GROUP });
  // Two packs: the back block rises over the front one and settles on it
  let pile = rows[0].ids.slice();
  if (two && !skipped(GROUP)) {
    const [front, back] = rows;
    const mf = front.ids.length, mb = back.ids.length;
    await drive(merge, (t) => {
      const rise = smooth(span(t, 0, 0.35)), across = smooth(span(t, 0.25, 0.8));
      back.ids.forEach((i, j) => {
        const y = lerp(pileY(mb - 1 - j), pileY(mf + mb - 1 - j) + 0.004, rise) - 0.004 * smooth(span(t, 0.8, 1));
        deck.set(i, { pos: P.set(XP + CARD_W, y, lerp(back.z, front.z, across)), quat: FLIP });
      });
    }, { group: GROUP });
    pile = back.ids.concat(front.ids);
  }
  await drive(slide, (t) => {
    const u = smooth(t);
    pile.forEach((i, j) => deck.set(i, { pos: P.set(lerp(XP + CARD_W, spot.x, u), pileY(n - 1 - j), lerp(rows[0].z, spot.z, u)), quat: FLIP }));
  }, { group: GROUP });
  return pile.length === n ? pile : order.slice();
}

/** Every card exactly squared on the deck spot, face down, flat, showing its own back: the deal starts from here */
function finalize(ctx, order) {
  const n = order.length;
  const spot = ctx.spot;
  const q = fd(0, new Quaternion());
  order.forEach((i, idx) => {
    ctx.deck.set(i, {
      pos: A3.set(spot.x, pileY(n - 1 - idx), spot.z), quat: q, bend: 0, axis: 0, peel: 0, edge: 0, glow: 0, dim: 0, mark: 0, scale: 1,
      layer: backOf(ctx.deck, i), visible: true
    });
  });
  ctx.fx.glint(-1, 0);
  ctx.fx.trails(false);
  return order;
}

/**
 * The whole show. mode: 'full' | 'quick' | 'off'; show: one of SHOWS; spot: the deck spot { x, z } it starts and ends on; stage: a Frame
 * towards the camera (null plays on the deck spot); fx: { trails(on), snap(worldPos, strength), sound(name, at), glint(x, strength) }, all
 * optional. `rng` is a 32-bit generator (only the show uses it). `cards`: the card ids to gather (5 to 108). Returns them in the pile's
 * order, top first.
 */
export async function shuffleShow(deck, cards, { mode = 'full', show = 'riffle', rng, quality = {}, stage = null, fx = {}, spot = { x: 0, z: 0 } }) {
  const noop = () => {};
  const ctx = { deck, rng, r: unit(rng), quality, spot: { x: spot.x, z: spot.z }, fx: { trails: noop, snap: noop, sound: noop, glint: noop, ...fx } };
  // A tap skips: the step under way ends, and the deck goes straight to its end rather than through every step's in a frame each
  const steps = mode !== 'full' ? quickSteps(ctx, cards, mode) : fullSteps(ctx, cards, show, stage, !!quality.bend, !!quality.edgeLight);
  let order = cards;
  for (const step of steps) {
    order = (await step(ctx, order)) ?? order;
    if (skipped(GROUP)) break;
  }
  if (order.length !== cards.length) order = cards;
  return finalize(ctx, order);
}

/** Two packs gather into halves, one pack each, so the riffle interleaves them */
const gatherOrder = (cards) => (new Set(cards.map((i) => deckOf(i) & 1)).size > 1 ? 'packs' : 'far');

/** Quick: gathered and riffled flat on the carpet; Off: only gathered */
function quickSteps(ctx, cards, mode) {
  const extra = extraOf(cards.length);
  const steps = [(c, list) => gatherDeck(c, list, { duration: 0.38, order: gatherOrder(cards), prepare: 0.16 })];
  if (mode !== 'off') steps.push((c, order) => riffleIn(c, order, carpetFrame(c.spot), { duration: 0.8 * (1 + 0.15 * extra), bend: false, edge: false, bridge: false }));
  return steps;
}

function fullSteps(ctx, cards, show, stage, bend, edge) {
  const extra = extraOf(cards.length);
  const floor = carpetFrame(ctx.spot);
  const fr = stage ?? floor;
  // The helix and the wash gather the packs as they lay, so they mix
  const order = show === 'riffle' || show === 'pack' ? gatherOrder(cards) : 'far';
  const steps = [(c, list) => gatherDeck(c, list, { order })];
  if (show === 'pack') {
    steps.push((c, list) => newPack(c, list));
    show = 'riffle';
  }
  if (show === 'wash') return [...steps, (c, list) => wash(c, list)];
  steps.push(async (c, list) => { await pileMove(c, list, floor, fr, 0.28, 'top'); });
  if (show === 'strip') steps.push((c, list) => stripSpring(c, list, fr, { bend }));
  else if (show === 'helix') steps.push((c, list) => helix(c, list, fr));
  else steps.push((c, list) => riffleIn(c, list, fr, { bend, edge, duration: 1.45 * (1 + 0.2 * extra) }), (c, list) => charlier(c, list, fr));
  steps.push(async (c, list) => { await pileMove(c, list, fr, floor, 0.3, 'bottom'); });
  return steps;
}
