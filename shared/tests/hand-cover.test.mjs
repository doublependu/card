// A selected card covers no other card's corner index (prompt 2's issue 1). The hand drawn as the game draws it: the real layout, the
// real lifts and the real Hand.pose3d, in front of a stand-in camera. Rays from the camera through points across each card's rank and
// suit (where faces.js draws them) must meet that card first. For every screen of the viewport check, every layout, hands of 5 to 33
// cards, and each card selected alone and in runs of two to five.
//
// One exception, by choice (plan 2, Decision 3): in two or three rows, a selected card may cover the suit under the rank of a card in a
// row behind it. The rank stays clear.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { Hand } from '../src/hand/hand.js';
import { layoutHand, liftsFor } from '../src/hand/layout.js';
import { CARD_W, CARD_H, CARD_T } from '../src/table/layout.js';
import { CORNER } from '../src/cards/geometry.js';
import { standInCamera } from './crossings.mjs';

const SCREENS = [
  ['small-phone', 360, 640, true], ['small-landscape', 640, 360, true], ['phone', 390, 844, true], ['phone-landscape', 844, 390, true],
  ['tablet', 820, 1180, true], ['tablet-landscape', 1180, 820, true], ['laptop', 1280, 720, false], ['desktop', 1920, 1080, false], ['ultrawide', 2560, 1080, false]
];
const SIZES = [5, 8, 13, 17, 20, 25, 27, 33];
const LAYOUTS = ['arc', 'rows2', 'rows3', 'columns'];

// The corner index in the face's own terms (u across from the left edge, v down from the top, both 0-1): the rank's glyph and the suit's
// pip under it (faces.js: the rank at 0.135 of the width, its baseline at 0.19 of the height, 0.21 tall; the pip at 0.265, 0.15 wide),
// a little inside their ink. The pip reaches 0.31 down, and a column shows 0.30 of each card above (COLUMN_STEP): its last pixel or two
// were never in view, so the samples stop at 0.29.
const RANK = { u: [0.05, 0.22], v: [0.05, 0.18], n: [4, 3] };
const SUIT = { u: [0.08, 0.19], v: [0.23, 0.29], n: [3, 2] };
const samples = (box, kind) => {
  const out = [];
  for (let i = 0; i < box.n[0]; i++) for (let j = 0; j < box.n[1]; j++) {
    out.push({ kind, u: box.u[0] + ((box.u[1] - box.u[0]) * i) / (box.n[0] - 1), v: box.v[0] + ((box.v[1] - box.v[0]) * j) / (box.n[1] - 1) });
  }
  return out;
};
const POINTS = [...samples(RANK, 'rank'), ...samples(SUIT, 'suit')];

/** A hand of `count` cards as a game deals one, sorted by rank (two packs from 27 cards on), with the Columns keys */
function dealt(count, seed) {
  const pack = count > 25 ? 108 : 52;
  const ids = [...Array(pack).keys()];
  let x = seed * 2654435761 >>> 0;
  for (let i = ids.length - 1; i > 0; i--) { x = (x * 1664525 + 1013904223) >>> 0; const j = x % (i + 1); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  const rank = (c) => (c % 52) >> 2;
  return ids.slice(0, count).sort((a, b) => rank(a) - rank(b) || a - b).map(rank);
}

/** Every card's face as drawn: its plane and axes in the world, from the real pose3d */
function drawn(width, height, r, selected) {
  const camera = standInCamera(width / height);
  const hand = Object.create(Hand.prototype);
  hand.stage = { width, height, aspect: width / height, camera };
  const order = r.cards.map((_, i) => i).sort((a, b) => r.cards[a].depth - r.cards[b].depth);
  const rank = new Map(order.map((i, k) => [i, k]));
  const lifts = liftsFor(r, selected);
  const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld);
  const cards = r.cards.map((c, i) => {
    const p = hand.pose3d({ x: c.x, y: c.y, rot: c.rot, lift: lifts[i], h: r.cardH }, rank.get(i));
    const ux = new Vector3(1, 0, 0).applyQuaternion(p.quat).multiplyScalar(p.scale);
    const uz = new Vector3(0, 0, 1).applyQuaternion(p.quat).multiplyScalar(p.scale);
    const n = new Vector3(0, 1, 0).applyQuaternion(p.quat);
    const front = p.pos.clone().addScaledVector(n, (CARD_T / 2) * p.scale);
    return { i, front, ux, uz, n, s2: p.scale * p.scale };
  });
  return { eye, cards };
}

/** The point of card a's face at (u, v) */
function pointOn(a, u, v) {
  return a.front.clone().addScaledVector(a.ux, (u - 0.5) * CARD_W).addScaledVector(a.uz, (v - 0.5) * CARD_H);
}

/** Does card b's face cross the ray from the eye to p before it gets to p? */
function covers(b, eye, p) {
  const dir = p.clone().sub(eye);
  const den = dir.dot(b.n);
  if (Math.abs(den) < 1e-12) return false;
  const t = b.front.clone().sub(eye).dot(b.n) / den;
  if (t <= 0 || t >= 1 - 1e-7) return false;
  const hit = eye.clone().addScaledVector(dir, t).sub(b.front);
  const lx = Math.abs(hit.dot(b.ux) / b.s2), lz = Math.abs(hit.dot(b.uz) / b.s2);
  const hw = CARD_W / 2, hh = CARD_H / 2;
  if (lx > hw || lz > hh) return false;
  // The rounded corners
  const ox = lx - (hw - CORNER), oz = lz - (hh - CORNER);
  return !(ox > 0 && oz > 0 && ox * ox + oz * oz > CORNER * CORNER);
}

/** The corner points of each card that another card covers: [{ card, by, kind }] */
function coveredPoints(width, height, r, selected) {
  const { eye, cards } = drawn(width, height, r, selected);
  const out = [];
  for (const a of cards) {
    for (const pt of POINTS) {
      const p = pointOn(a, pt.u, pt.v);
      for (const b of cards) {
        if (b !== a && covers(b, eye, p)) { out.push({ card: a.i, by: b.i, kind: pt.kind, u: pt.u, v: pt.v }); break; }
      }
    }
  }
  return out;
}

const rowOf = (r, i) => Math.floor(r.cards[i].depth / 1000);
/** A cover the plan allows: in rows, a selected card over the suit of a card in a row behind it */
const allowed = (r, selected, c) => r.mode === 'rows' && c.kind === 'suit' && selected[c.by] && rowOf(r, c.by) > rowOf(r, c.card);

/** The selections each hand is checked with: nothing, each card alone, and runs of two to five in the hand's order */
function selections(count) {
  const out = [[]];
  for (let len = 1; len <= Math.min(5, count); len++) for (let i = 0; i + len <= count; i++) out.push(Array.from({ length: len }, (_, k) => i + k));
  return out;
}

for (const [name, width, height, touch] of SCREENS) {
  test(`no selected card covers another card's corner on ${name}`, () => {
    const fails = [];
    for (const count of SIZES) {
      for (const kind of LAYOUTS) {
        const keys = dealt(count, count + width);
        const r = layoutHand({ count, width, height, aspect: CARD_W / CARD_H, touch, mode: kind, columns: kind === 'columns', keys });
        if (kind === 'columns' && r.mode !== 'columns') continue; // too tall for Columns on this screen: the rows took over
        for (const sel of selections(count)) {
          const selected = r.cards.map((_, i) => sel.includes(i));
          const bad = coveredPoints(width, height, r, selected).filter((c) => !allowed(r, selected, c));
          if (bad.length) {
            const c = bad[0];
            fails.push(`${count} cards, ${kind}${kind !== r.mode && !kind.startsWith('rows') ? ` (${r.mode})` : ''}, selected [${sel.join(' ')}]: ` +
              `card ${c.card}'s ${c.kind} (u ${c.u.toFixed(2)}, v ${c.v.toFixed(2)}) under card ${c.by} (${bad.length} points)`);
          }
        }
      }
    }
    assert.equal(fails.length, 0, `${fails.length} covered:\n${fails.slice(0, 12).join('\n')}`);
  });
}

test('in columns, the cards above a selected card rise with it, and the column top rises one lift at most', () => {
  const keys = [3, 3, 3, 3, 5, 8, 8];
  const r = layoutHand({ count: keys.length, width: 1280, height: 720, mode: 'columns', columns: true, keys });
  assert.equal(r.mode, 'columns');
  const lift = 0.22 * r.cardH;
  const close = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-9);
  assert.ok(close(liftsFor(r, [false, false, true, false, false, false, false]), [lift, lift, lift, 0, 0, 0, 0]));
  assert.ok(close(liftsFor(r, [true, false, true, false, false, false, false]), [lift, lift / 2, lift / 2, 0, 0, 0, 0]));
  assert.ok(close(liftsFor(r, [false, false, false, false, true, false, true]), [0, 0, 0, 0, lift, lift, lift]));
});
