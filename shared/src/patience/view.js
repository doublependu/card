// A patience table on the shared stage: the camera's framing from the game's layout (installed with stage.setLayout, refitted on every
// resize), the ring of pillows sized to hug the cards, faint outlines for the empty places, the cards' poses for a game state, and moving
// the cards there. One per app: the menu, every game and every lesson share it.
//
// A game subclasses PatienceView and gives:
//   layout(dims)          its layout (layout.js's tableau, with its places named)
//   poses(state, L)       every card's pose: Map card → { pos, quat, up, scale, bend, peel } (put() and column() help)
//   spot(L, name)         the centre { x, z } of a place by name ('t3', 'stock', 'f1')
//   places(L, state, marks) the outlines: [[spot, variant, name]], variant one of SLOT (below)
// and passes faceOf(card), the face a card shows (two packs: card % 54).

import {
  Vector3, Raycaster, Vector2, Plane, BufferGeometry, BufferAttribute, Mesh, MeshBasicMaterial, CanvasTexture, SRGBColorSpace
} from 'three';
import { FELT_Y, CARD_W, CARD_H, pileY } from '../table/layout.js';
import { faceUp, faceDown } from '../cards/deck-view.js';
import { spacing, framePoints, ringFor } from './layout.js';

export const v3 = (x, y, z) => new Vector3(x, y, z);
/** How high a dragged card floats */
export const RAISE = 0.045;
const SLOT_Y = FELT_Y + 0.00012;

/** The outlines' marks: an empty place, an A (a foundation built up from the ace), the stock's turn-over arrow, its dot (no passes
 * left), a K (a column or a pile only a king starts) */
export const SLOT = { plain: 0, ace: 1, turn: 2, done: 3, king: 4 };

/** A small fixed turn per card, so squared piles look laid by hand */
export function jitter(c) {
  const r = Math.sin(c * 12.9898 + 4.1) * 43758.5453;
  return r - Math.floor(r) - 0.5;
}

export class PatienceView {
  constructor(app, { faceOf = (c) => c % 54 } = {}) {
    this.app = app;
    this.stage = app.stage;
    this.table = app.table;
    this.faceOf = faceOf;
    this.cache = { key: '', L: null };
    this.listeners = new Set();
    this.slots = new Slots(this.stage);
    this.stage.scene.add(this.slots.mesh);
    const view = this;
    this.cameraLayout = {
      points: () => framePoints(view.L).map(([x, z]) => v3(x, FELT_Y, z)),
      pitch: () => view.L.pitch,
      fov: () => view.L.fov,
      band: () => view.L.band,
      target: { x: 0, y: FELT_Y, z: 0 },
      ring: { a: 0.5, b: 0.5, power: 4 },
      zoomTarget: { point: { x: 0, y: FELT_Y, z: 0 }, scale: 1, share: 0.3 }
    };
    this.applyRing(true);
    this.table.deckSpot = { x: 0, z: 0 };
    this.stage.setLayout(this.cameraLayout, 0.01);
    this.stage.onResize.add(() => this.resized());
    this.slots.build(this.places(this.L, null, {}), {});
  }

  // --- what a game gives ---

  layout() { throw new Error('PatienceView.layout'); }
  poses() { return new Map(); }
  spot(L, name) { return L.cols[Number(name.slice(1))]; }
  places(L) { return L.cols.map((p, i) => [p, SLOT.plain, `t${i}`]); }

  // --- the screen ---

  /** The layout for the screen as it is now */
  get L() {
    const s = this.stage;
    const cs = getComputedStyle(document.documentElement);
    const px = (v) => parseFloat(cs.getPropertyValue(v)) || 0;
    const safe = { t: px('--safe-t'), b: px('--safe-b'), l: px('--safe-l'), r: px('--safe-r') };
    const key = `${s.width}x${s.height}:${safe.t},${safe.b},${safe.l},${safe.r}`;
    if (this.cache.key !== key) this.cache = { key, L: this.layout({ width: s.width, height: s.height, safe }) };
    return this.cache.L;
  }

  /** Makes sure the stage frames this table (another layout may have been set) */
  install() {
    if (this.stage.layout !== this.cameraLayout) this.stage.setLayout(this.cameraLayout, 0.01);
  }

  resized() {
    this.applyRing();
    for (const fn of this.listeners) fn();
  }

  /** The pillows hug the cards: rebuilt when the table's shape changes enough to show */
  applyRing(force = false) {
    const ring = ringFor(this.L);
    this.cameraLayout.ring = ring;
    this.table.setRing(ring, { threshold: force ? 0 : 0.03 });
  }

  // --- poses ---

  /** A pose for the Map poses() returns */
  put(out, card, pos, up, yaw = 0) {
    out.set(card, { pos, quat: up ? faceUp(yaw) : faceDown(yaw), up, scale: 1, bend: 0, peel: 0 });
  }

  /** Where column i's cards go (`down` of them face down): [{ card, pos, up }], closed up to fit above the bottom */
  column(col, down, i, L = this.L) {
    const gap = spacing(down, col.length - down, L.colTop, L.bottom);
    const out = [];
    let z = L.cols[i].z;
    for (let k = 0; k < col.length; k++) {
      out.push({ card: col[k], pos: v3(L.cols[i].x, pileY(k), z), up: k >= down });
      z += k < down ? gap.down : gap.up;
    }
    return out;
  }

  /** Where a card would land on column i: its centre */
  columnLanding(col, down, i, L = this.L) {
    if (!col.length) return v3(L.cols[i].x, pileY(0), L.cols[i].z);
    const poses = this.column(col, down, i, L);
    const last = poses[poses.length - 1];
    const gap = spacing(down, col.length - down + 1, L.colTop, L.bottom);
    return v3(last.pos.x, pileY(col.length), last.pos.z + gap.up);
  }

  /** The screen rectangle of a place ('stock', 't3', 'f1'), centre and size, CSS px */
  slotRect(name, L = this.L) {
    const spot = this.spot(L, name);
    const xs = [], ys = [];
    for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = this.table.project({ x: spot.x + (dx * CARD_W) / 2, y: FELT_Y, z: spot.z + (dz * CARD_H) / 2 });
      xs.push(p.x); ys.push(p.y);
    }
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  }

  /**
   * Moves every card to its place for `state`. Cards in `moving` fly higher (over the others), staggered; the rest slide. Faces turn up
   * as cards turn; a card turning down shows its back once it's down. `instant`: no tweens.
   */
  async sync(state, { moving = [], duration = 0.22, stagger = 0.03, lift = 0.012, instant = false, order = null } = {}) {
    const deck = this.table.deck;
    const poses = this.poses(state);
    const moves = [];
    const movingSet = new Set(moving);
    const list = order ?? [...poses.keys()];
    let k = 0;
    for (const c of list) {
      const p = poses.get(c);
      if (!p) continue;
      const cur = deck.pose(c);
      const same = cur.pos.distanceToSquared(p.pos) < 1e-10 && Math.abs(cur.quat.dot(p.quat)) > 0.99999 && cur.visible;
      if (p.up) deck.setFace(c, this.faceOf(c));
      if (same) { if (!p.up) deck.setFace(c, null); continue; }
      if (instant) {
        deck.set(c, { pos: p.pos, quat: p.quat, scale: 1, bend: 0, peel: 0, visible: true });
        if (!p.up) deck.setFace(c, null);
        continue;
      }
      deck.set(c, { visible: true });
      const fly = movingSet.has(c);
      const flipping = Math.abs(cur.quat.dot(p.quat)) < 0.7;
      const delay = fly ? (k++) * stagger : 0;
      moves.push(deck.move(c, p, { duration: fly ? duration * 1.15 : duration, delay, lift: fly ? lift * 2.5 : flipping ? 0.015 : lift * 0.4, group: 'cards' })
        .then(() => { if (!p.up) deck.setFace(c, null); }));
    }
    this.stage.shadowsDirty = true;
    await Promise.all(moves);
  }

  /** The place outlines for a state, with highlights (lessons, hints): glow is a list of place names */
  marks(state, { glow = [] } = {}) {
    this.slots.build(this.places(this.L, state, { glow }), { glow });
  }

  /** The carpet point (at height y) under a screen point, or null */
  floorAt(x, y, height = FELT_Y) {
    const s = this.stage;
    ndc.set((x / s.width) * 2 - 1, -(y / s.height) * 2 + 1);
    ray.setFromCamera(ndc, s.camera);
    plane.constant = -height;
    return ray.ray.intersectPlane(plane, new Vector3());
  }
}

const ray = new Raycaster();
const ndc = new Vector2();
const plane = new Plane(new Vector3(0, 1, 0), -FELT_Y);

const VARIANTS = 5;

/** The outlines of the places, each with its mark (SLOT). One mesh, one draw call, rebuilt when the layout or a mark changes. */
class Slots {
  constructor(stage) {
    this.stage = stage;
    const cell = 128, h = Math.round(cell * 1.4);
    const canvas = document.createElement('canvas');
    canvas.width = cell * VARIANTS;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    for (let v = 0; v < VARIANTS; v++) {
      const x = v * cell;
      ctx.save();
      ctx.translate(x, 0);
      const r = 10, m = 4;
      ctx.beginPath();
      ctx.roundRect(m, m, cell - 2 * m, h - 2 * m, r);
      ctx.fillStyle = 'rgba(110, 86, 52, 0.10)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(96, 74, 44, 0.42)';
      ctx.stroke();
      ctx.fillStyle = 'rgba(96, 74, 44, 0.38)';
      ctx.strokeStyle = 'rgba(96, 74, 44, 0.42)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (v === SLOT.ace || v === SLOT.king) { ctx.font = `700 ${cell * 0.5}px sans-serif`; ctx.fillText(v === SLOT.ace ? 'A' : 'K', cell / 2, h / 2); }
      if (v === SLOT.turn) {
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(cell / 2, h / 2, cell * 0.24, -Math.PI * 0.35, Math.PI * 1.35);
        ctx.stroke();
        const a = Math.PI * 1.35, cx = cell / 2 + Math.cos(a) * cell * 0.24, cy = h / 2 + Math.sin(a) * cell * 0.24;
        ctx.beginPath();
        ctx.moveTo(cx - 14, cy - 2); ctx.lineTo(cx + 6, cy - 12); ctx.lineTo(cx + 6, cy + 12); ctx.closePath();
        ctx.fill();
      }
      if (v === SLOT.done) { ctx.beginPath(); ctx.arc(cell / 2, h / 2, cell * 0.08, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.material = new MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false, vertexColors: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.geometry = new BufferGeometry();
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.name = 'slots';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** quads: [[spot, variant, name]]; glow: names lit */
  build(quads, { glow = [] }) {
    const pos = new Float32Array(quads.length * 4 * 3), uv = new Float32Array(quads.length * 4 * 2), col = new Float32Array(quads.length * 4 * 3);
    const idx = [];
    const hw = CARD_W / 2, hh = CARD_H / 2;
    quads.forEach(([p, variant, name], q) => {
      const corners = [[-hw, -hh, 0, 1], [hw, -hh, 1, 1], [hw, hh, 1, 0], [-hw, hh, 0, 0]];
      const lit = glow.includes(name);
      corners.forEach(([dx, dz, u, v], k) => {
        const o = q * 4 + k;
        pos.set([p.x + dx, SLOT_Y, p.z + dz], o * 3);
        uv.set([(variant + u) / VARIANTS, v], o * 2);
        col.set(lit ? [1.6, 1.15, 0.2] : [1, 1, 1], o * 3);
      });
      const b = q * 4;
      idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    });
    this.geometry.setAttribute('position', new BufferAttribute(pos, 3));
    this.geometry.setAttribute('uv', new BufferAttribute(uv, 2));
    this.geometry.setAttribute('color', new BufferAttribute(col, 3));
    this.geometry.setIndex(idx);
    this.geometry.computeBoundingSphere();
    this.stage.request(1);
  }
}
