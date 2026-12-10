// Every card on the table as one InstancedMesh: one draw call for up to 108 cards (two packs with jokers). Instances are physical cards,
// indexed by card id (deck * 54 + face), but which face an instance shows is set only when the card is known (always for your own cards
// and cards played, later or never for other hands), so a page never needs another player's cards to draw the table. Until then the
// front shows the card's own back: green for deck 0, red for deck 1 (pose.back, which a game may change). A pose has a scale too, and
// marks drawn by the shader: the wild badge and the trump tint (material.js).

import {
  InstancedMesh, InstancedBufferAttribute, Matrix4, Vector3, Quaternion, Euler, DynamicDrawUsage
} from 'three';
import { cardGeometry, GRID } from './geometry.js';
import { createCardMaterial, MARK } from './material.js';
import { tween, ease } from '../render/anim.js';
import { footprintsOverlap } from './choreo.js';
import { CARD_W, CARD_H, BACK_LAYERS, FACES, deckOf, pileY } from '../table/layout.js';

export { pileY, MARK };

/** The most cards one deck view holds: two packs of 54 */
export const MAX_CARDS = 108;

const m4 = new Matrix4();
const SCALE = new Vector3(1, 1, 1);
const ZERO = new Vector3(0, 0, 0);
const FLIP = new Quaternion().setFromEuler(new Euler(0, 0, Math.PI));
const UP = new Vector3(0, 1, 0);
const LEN = new Vector3();
/** A card's turn about the vertical, from its rotation (its length's direction on the carpet) */
const yawOf = (q) => { const z = LEN.set(0, 0, 1).applyQuaternion(q); return Math.atan2(z.x, z.z); };
const POSE_KEYS = ['bend', 'axis', 'peel', 'scale', 'visible', 'layer', 'back', 'mark', 'glow', 'edge', 'dim'];

/** A card lying flat, face up, turned `yaw` about the vertical */
export const faceUp = (yaw = 0) => new Quaternion().setFromEuler(new Euler(0, yaw, 0));
/** Face down: turned over along its length */
export const faceDown = (yaw = 0) => faceUp(yaw).multiply(FLIP);

/**
 * The bend's height at c (-1 to 1 along the bent axis), in half-lengths towards the face: material.js's bendShape, kept the same. A bow
 * about the middle, or with `peel` a lift of the end at sign(peel). A card lying face down has its face on the carpet, so lifting its end
 * off the carpet takes a negative bend.
 */
export function bendHeight(c, k, peel) {
  if (Math.abs(peel) < 0.001) return k * (1 - c * c);
  const sgn = Math.sign(peel), span = 2 * Math.abs(peel);
  const s = Math.max(0, (c - sgn * (1 - span)) * sgn) / span;
  return k * s * s;
}

// The bent axis's grid lines, along the card and across it: the mesh is flat between them, so its lowest point is on one
const LINES = [GRID.nz, GRID.nx].map((n) => Array.from({ length: n + 1 }, (_, j) => -1 + (2 * j) / n));
/** How far below its centre a card's lowest point is (m), bent as the vertex shader bends it */
export function cardDrop(quat, scale = 1, bend = 0, axis = 0, peel = 0) {
  const { x, y, z, w } = quat;
  // The rotation's row that gives world height
  const rx = 2 * (x * y + w * z), ry = 1 - 2 * (x * x + z * z), rz = 2 * (y * z - w * x);
  const half = axis < 0.5 ? CARD_H / 2 : CARD_W / 2, side = axis < 0.5 ? CARD_W / 2 : CARD_H / 2;
  let low = 0;
  for (const c of LINES[axis < 0.5 ? 0 : 1]) {
    const h = bend ? bendHeight(c, bend, peel) * half : 0;
    for (const a of [-1, 1]) {
      const lx = axis < 0.5 ? a * side : c * half, lz = axis < 0.5 ? c * half : a * side;
      low = Math.min(low, rx * lx + ry * h + rz * lz);
    }
  }
  return -low * scale;
}

export class DeckView {
  /** count: instances, up to 108; instance i is card id i (deck * 54 + face) */
  constructor(stage, atlas, quality, count = 52) {
    if (!(count >= 1 && count <= MAX_CARDS)) throw new RangeError(`A deck view holds 1-${MAX_CARDS} cards, not ${count}`);
    this.stage = stage;
    this.atlas = atlas;
    this.count = count;
    // Each card's flight in progress (a token per move): a newer move or a set() with a position replaces it
    this.moving = [];
    this.inMove = false;
    // Bumped on every commit that changed something, so others (the blob shadows) can tell when cards moved
    this.version = 0;
    // Without it the shader leaves cards flat, whatever their bend
    this.bendOn = !!quality.bend;
    const geometry = cardGeometry(quality.bend ? {} : { nx: 1, nz: 1 });
    this.poses = Array.from({ length: count }, (_, i) => {
      const back = deckOf(i) & 1;
      return {
        pos: new Vector3(), quat: faceDown(), bend: 0, axis: 0, peel: 0, scale: 1, visible: true,
        layer: BACK_LAYERS[back], back, mark: 0, glow: 0, edge: 0, dim: 0
      };
    });
    // iLayer: the front's texture layer (a face, or the card's back while it's unknown)
    this.layers = new InstancedBufferAttribute(new Float32Array(count), 1);
    // iBend: amount, axis (0 along the card, 1 across), peel (0 bows about the middle; ±0-1 lifts one end, from a pivot that far in)
    this.bends = new InstancedBufferAttribute(new Float32Array(count * 3), 3);
    // iFx: glow, edge light, (spare), dim
    this.fx = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    // iExtra: the back's texture layer, the marks (bits: 1 wild, 2 trump)
    this.extra = new InstancedBufferAttribute(new Float32Array(count * 2), 2);
    for (const a of [this.layers, this.bends, this.fx, this.extra]) a.setUsage(DynamicDrawUsage);
    geometry.setAttribute('iLayer', this.layers);
    geometry.setAttribute('iBend', this.bends);
    geometry.setAttribute('iFx', this.fx);
    geometry.setAttribute('iExtra', this.extra);
    const { material, uniforms } = createCardMaterial({ quality, atlas });
    this.uniforms = uniforms;
    this.mesh = new InstancedMesh(geometry, material, count);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.castShadow = quality.shadows > 0;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'cards';
    // The backs in use, drawn before the first frame
    atlas.ensure?.([...new Set(this.poses.map((p) => BACK_LAYERS[p.back]))]);
    this.dirty = true;
    stage.beforeFrame.add(() => this.commit());
  }

  pose(i) {
    return this.poses[i];
  }

  /** Changes card i's pose: any of pos, quat, bend, axis, peel, scale, visible, layer, back, mark, glow, edge, dim */
  set(i, patch) {
    const p = this.poses[i];
    // A new position from outside stops a flight in progress: the last word wins (a card in flight when the screen turns)
    if (patch.pos && !this.inMove && this.moving[i]) this.moving[i] = null;
    if (patch.pos) p.pos.copy(patch.pos);
    if (patch.quat) p.quat.copy(patch.quat);
    if (patch.back !== undefined && patch.back !== p.back) {
      // A card showing its back keeps showing its (new) back
      if (p.layer === BACK_LAYERS[p.back] && patch.layer === undefined) p.layer = BACK_LAYERS[patch.back & 1];
      this.atlas.ensure?.([BACK_LAYERS[patch.back & 1]]);
    }
    for (const k of POSE_KEYS) if (patch[k] !== undefined) p[k] = patch[k];
    if (patch.layer !== undefined) this.atlas.ensure?.([patch.layer]);
    this.dirty = true;
    this.stage.request(1);
  }

  /** Shows face 0-53 on card i, or the card's own back for null or -1 */
  setFace(i, face) {
    this.set(i, { layer: this.layerFor(i, face) });
  }

  /** The texture layer card i shows for `face` (null or -1: its own back) */
  layerFor(i, face) {
    return face == null || face < 0 ? BACK_LAYERS[this.poses[i].back & 1] : face;
  }

  /** Card i's own back, as a texture layer */
  backLayer(i) {
    return BACK_LAYERS[this.poses[i].back & 1];
  }

  /** The faces showing on visible cards now (for a four-colour redraw) */
  facesShown() {
    const out = new Set();
    for (const p of this.poses) if (p.visible && p.layer < FACES) out.add(p.layer);
    return [...out];
  }

  commit() {
    if (!this.dirty) return;
    this.dirty = false;
    this.version++;
    // Cards moved: the shadow map is drawn again this frame (it isn't otherwise)
    if (this.mesh.castShadow) this.stage.shadowsDirty = true;
    for (let i = 0; i < this.count; i++) {
      const p = this.poses[i];
      m4.compose(p.pos, p.quat, p.visible ? SCALE.setScalar(p.scale) : ZERO);
      this.mesh.setMatrixAt(i, m4);
      this.layers.array[i] = p.layer;
      this.bends.array[i * 3] = p.bend;
      this.bends.array[i * 3 + 1] = p.axis;
      this.bends.array[i * 3 + 2] = p.peel;
      this.fx.array[i * 4] = p.glow;
      this.fx.array[i * 4 + 1] = p.edge;
      this.fx.array[i * 4 + 3] = p.dim;
      this.extra.array[i * 2] = BACK_LAYERS[p.back & 1];
      this.extra.array[i * 2 + 1] = p.mark;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.layers.needsUpdate = true;
    this.bends.needsUpdate = true;
    this.fx.needsUpdate = true;
    this.extra.needsUpdate = true;
  }

  /** How far below its centre a pose's lowest point is, as drawn at this level */
  drop(quat, scale, bend, axis, peel) {
    return cardDrop(quat, scale, this.bendOn ? bend : 0, axis, peel);
  }

  /**
   * Moves card i to `to` ({ pos, quat, bend?, scale?, axis?, peel? }) along an arc `lift` metres high. `bendPeak` bends it mid-flight
   * (a card snapped off the deck). Resolves on arrival.
   *
   * No part of the card goes lower than the line between its lowest points where it starts and where it ends, so a card turning over
   * on the carpet rolls on its edge as a real one does, rather than sinking a strip of itself into the carpet. The cards of a packet
   * turning as one are raised alike, so they stay apart. `leave`: it comes off the top of a pile (the deck, the stock), so while it's
   * over where it started it goes no lower than it started (a card pitched from the deck would otherwise dip into it on its way down to
   * the carpet), and it comes down to its path over the next 2 cm. `spin`: whole turns about the vertical on the way (rounded, so it
   * starts and ends as it would without). `clear`: its lowest point also stays up to this much above that line, most at the middle of
   * the way, so a card turning over as it crosses the table passes over the piles on it.
   */
  move(i, to, { duration = 0.35, delay = 0, lift = 0.04, bendPeak = 0, easing = ease.inOut, group = 'cards', edgeGlow = 0, spin = 0, leave = false, clear = 0 } = {}) {
    const p = this.poses[i];
    const fromPos = p.pos.clone(), fromQuat = p.quat.clone(), fromBend = p.bend, fromScale = p.scale;
    const toPos = to.pos.clone(), toQuat = to.quat ? to.quat.clone() : fromQuat.clone();
    const toBend = to.bend ?? 0;
    const toScale = to.scale ?? fromScale;
    const lowFrom = fromPos.y - this.drop(fromQuat, fromScale, fromBend, p.axis, p.peel);
    if (to.axis !== undefined) p.axis = to.axis;
    if (to.peel !== undefined) p.peel = to.peel;
    const lowTo = toPos.y - this.drop(toQuat, toScale, toBend, p.axis, p.peel);
    const turns = Math.round(spin);
    const fromYaw = yawOf(fromQuat);
    let freed = null;
    const pos = new Vector3(), quat = new Quaternion(), turn = new Quaternion();
    const token = {};
    this.moving[i] = token;
    return tween(duration, (k, t) => {
      if (this.moving[i] !== token) return;
      if (k >= 1) this.moving[i] = null;
      pos.lerpVectors(fromPos, toPos, k);
      pos.y += Math.sin(Math.PI * t) * lift;
      quat.slerpQuaternions(fromQuat, toQuat, k);
      // Spin: whole turns about the vertical on the way, unwinding to nothing on arrival
      if (turns) quat.premultiply(turn.setFromAxisAngle(UP, turns * Math.PI * 2 * (1 - k)));
      const bend = fromBend + (toBend - fromBend) * k + Math.sin(Math.PI * t) * bendPeak;
      const scale = fromScale + (toScale - fromScale) * k;
      const low = pos.y - this.drop(quat, scale, bend, p.axis, p.peel);
      let under = lowFrom + (lowTo - lowFrom) * k + clear * Math.sin(Math.PI * t) - low;
      if (leave && t < 1) {
        const d = Math.hypot(pos.x - fromPos.x, pos.z - fromPos.z);
        if (freed === null && !footprintsOverlap(pos.x, pos.z, yawOf(quat), scale, fromPos.x, fromPos.z, fromYaw, fromScale, 0.002)) freed = d;
        const hold = freed === null ? 1 : 1 - Math.min(1, (d - freed) / 0.02);
        under = Math.max(under, (lowFrom - low) * hold * hold * (3 - 2 * hold));
      }
      if (under > 0) pos.y += under;
      this.inMove = true;
      this.set(i, { pos, quat, bend, scale: to.scale !== undefined ? scale : undefined, edge: edgeGlow ? Math.sin(Math.PI * t) * edgeGlow : p.edge });
      this.inMove = false;
    }, { delay, easing, group });
  }

  /** Stops card i's flight where it is */
  stop(i) {
    this.moving[i] = null;
  }

  /** Every instance not in use, out of sight */
  hideAll() {
    for (let i = 0; i < this.count; i++) this.poses[i].visible = false;
    this.dirty = true;
    this.stage.request(1);
  }
}
