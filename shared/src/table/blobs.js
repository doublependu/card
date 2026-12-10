// Soft shadows on Low, where there's no shadow map: one instanced mesh of soft dark quads on the carpet, under each card (up to 108) and
// each pillow. White cards on a cream carpet need them to stand out. A card's blob spreads and fades as it rises, which shows how high it
// floats. Cards stacked on one spot (a pile) share one blob, which would otherwise add up to black. One draw call, refreshed only on
// frames where a card or a pillow moved.

import {
  InstancedMesh, PlaneGeometry, ShaderMaterial, InstancedBufferAttribute, Matrix4, Vector3, Quaternion, DynamicDrawUsage, CustomBlending,
  SrcAlphaFactor, OneMinusSrcAlphaFactor, AddEquation
} from 'three';
import { FELT_Y, CARD_W, CARD_H } from './layout.js';

/** Room for the pillows of any arrangement */
const PILLOW_ROOM = 32;
/** Cards within this of each other (m), turned alike, lie in one pile and share a blob */
const PILE_CELL = 0.006;
const m4 = new Matrix4();
const q = new Quaternion();
const p = new Vector3();
const s = new Vector3();
const axis = new Vector3();
const UP = new Vector3(0, 1, 0);

export class Blobs {
  constructor(stage, { deck, pillows = null }) {
    this.stage = stage;
    this.deck = deck;
    this.pillows = pillows;
    this.capacity = deck.count + PILLOW_ROOM;
    this.seen = -1;
    this.pillowsDirty = true;
    if (pillows) {
      const was = pillows.onChange;
      pillows.onChange = () => { this.pillowsDirty = true; was?.(); };
    }
    const geometry = new PlaneGeometry(1, 1);
    geometry.rotateX(-Math.PI / 2);
    // x: strength, y: shape (0 a rounded box, 1 round), z: softness
    this.params = new InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3);
    this.params.setUsage(DynamicDrawUsage);
    geometry.setAttribute('iBlob', this.params);
    // Blended, but drawn with the opaque things (poker's fix): after the carpet (render order -2) and before whatever lies on it, so it can
    // only darken the carpet. As a transparent thing it came after the cards, and a card lying on the carpet wore its own blob on its face.
    const material = new ShaderMaterial({
      transparent: false,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: SrcAlphaFactor,
      blendDst: OneMinusSrcAlphaFactor,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
      vertexShader: `
        attribute vec3 iBlob;
        varying vec2 vUv;
        varying vec3 vBlob;
        void main() {
          vUv = uv * 2.0 - 1.0;
          vBlob = iBlob;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vBlob;
        void main() {
          float soft = vBlob.z;
          float a;
          if (vBlob.y > 0.5) {
            a = 1.0 - smoothstep(1.0 - soft, 1.0, length(vUv));
          } else {
            vec2 d = abs(vUv);
            a = (1.0 - smoothstep(1.0 - soft, 1.0, d.x)) * (1.0 - smoothstep(1.0 - soft, 1.0, d.y));
          }
          gl_FragColor = vec4(0.16, 0.11, 0.06, a * vBlob.x);
        }`
    });
    this.mesh = new InstancedMesh(geometry, material, this.capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.mesh.name = 'blobs';
    this.mesh.count = 0;
    this.piles = new Map();
    stage.beforeFrame.add(() => this.commit());
  }

  commit() {
    // The deck commits first (it was built first) and counts its changes: nothing moved, nothing to do
    if (this.deck.version === this.seen && !this.pillowsDirty) return;
    this.seen = this.deck.version;
    this.pillowsDirty = false;
    let n = 0;
    const put = (x, z, yaw, w, l, strength, round, soft) => {
      if (n >= this.capacity || strength <= 0.01) return;
      q.setFromAxisAngle(UP, yaw);
      m4.compose(p.set(x, FELT_Y + 0.0001, z), q, s.set(w, 1, l));
      this.mesh.setMatrixAt(n, m4);
      this.params.array[n * 3] = strength;
      this.params.array[n * 3 + 1] = round ? 1 : 0;
      this.params.array[n * 3 + 2] = soft;
      return n++;
    };
    for (const it of this.pillows?.footprints() ?? []) {
      const r = it.r * 2.3;
      put(it.x, it.z, it.yaw, r, r, it.kind === 3 ? 0.42 : 0.36, true, 0.7);
    }
    const piles = this.piles;
    piles.clear();
    for (let i = 0; i < this.deck.count; i++) {
      const c = this.deck.pose(i);
      if (!c.visible) continue;
      const height = c.pos.y - FELT_Y;
      // Cards high in the air (your hand, held up near the camera) cast nothing on the carpet
      if (height > 0.7) continue;
      // The card's long axis, seen from above
      axis.set(0, 0, 1).applyQuaternion(c.quat);
      const yaw = Math.atan2(axis.x, axis.z);
      const grow = 1 + Math.min(height, 0.2) * 6 + Math.max(0, height - 0.2) * 2;
      const k = c.scale ?? 1;
      const strength = 0.32 / (1 + Math.min(height, 0.1) * 30 + Math.max(0, height - 0.1) * 12);
      // A card on a pile already blobbed (near the carpet, same spot, same turn either way round) darkens that blob, not another one
      const key = height < 0.08
        ? `${Math.round(c.pos.x / PILE_CELL)},${Math.round(c.pos.z / PILE_CELL)},${Math.round((((yaw % Math.PI) + Math.PI) % Math.PI) * 16) % 50},${k}`
        : null;
      const at = key ? piles.get(key) : undefined;
      if (at !== undefined) {
        this.params.array[at * 3] = Math.max(this.params.array[at * 3], strength);
        continue;
      }
      const slot = put(c.pos.x, c.pos.z, yaw, CARD_W * k * 1.25 * grow, CARD_H * k * 1.18 * grow, strength, false, 0.5);
      if (key && slot !== undefined) piles.set(key, slot);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.params.needsUpdate = true;
  }
}
