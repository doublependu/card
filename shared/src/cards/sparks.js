// Sparks at the shows' snaps (High only): up to 120 gold motes in one Points mesh, thrown up and out, falling and fading over about half
// a second. Ordinary blending, so they read on cream. Hidden when none are alive.

import { BufferGeometry, BufferAttribute, Points, ShaderMaterial, Color, DynamicDrawUsage } from 'three';

const MAX = 120;
const LIFE = 0.6;
const GOLD = new Color('#e0a800');

export class Sparks {
  constructor(stage) {
    this.stage = stage;
    this.pos = new Float32Array(MAX * 3);
    this.vel = new Float32Array(MAX * 3);
    this.age = new Float32Array(MAX).fill(LIFE);
    this.alpha = new BufferAttribute(new Float32Array(MAX), 1);
    this.position = new BufferAttribute(this.pos, 3);
    this.position.setUsage(DynamicDrawUsage);
    this.alpha.setUsage(DynamicDrawUsage);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('alpha', this.alpha);
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: GOLD }, uSize: { value: 0.012 }, uScale: { value: 600 } },
      vertexShader: /* glsl */ `
        attribute float alpha;
        uniform float uSize, uScale;
        varying float vAlpha;
        void main() {
          vAlpha = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = uSize * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.2, d) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.97, 0.85), smoothstep(0.5, 0.0, d)), a);
        }`
    });
    this.material = material;
    this.mesh = new Points(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = 'sparks';
    this.next = 0;
    this.last = 0;
    stage.beforeFrame.add((dt) => this.update(dt));
  }

  /** Throws `count` motes from a world point */
  burst(at, count = 40, rng = Math.random) {
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % MAX;
      const a = rng() * Math.PI * 2, out = 0.25 + rng() * 0.45;
      this.pos[i * 3] = at.x; this.pos[i * 3 + 1] = at.y; this.pos[i * 3 + 2] = at.z;
      this.vel[i * 3] = Math.cos(a) * out; this.vel[i * 3 + 1] = 0.35 + rng() * 0.6; this.vel[i * 3 + 2] = Math.sin(a) * out;
      this.age[i] = rng() * 0.1;
    }
    this.material.uniforms.uScale.value = this.stage.height / (2 * Math.tan((this.stage.camera.fov * Math.PI) / 360));
    this.mesh.visible = true;
    this.stage.request(1);
  }

  update(dt = 1 / 60) {
    if (!this.mesh.visible) return;
    dt = Math.min(0.05, dt || 1 / 60);
    let alive = 0;
    for (let i = 0; i < MAX; i++) {
      if (this.age[i] >= LIFE) { this.alpha.array[i] = 0; continue; }
      this.age[i] += dt;
      this.vel[i * 3 + 1] -= 2.2 * dt;
      for (let c = 0; c < 3; c++) { this.vel[i * 3 + c] *= 1 - 2.5 * dt; this.pos[i * 3 + c] += this.vel[i * 3 + c] * dt; }
      const t = this.age[i] / LIFE;
      this.alpha.array[i] = t >= 1 ? 0 : (1 - t) * Math.min(1, t * 12);
      alive++;
    }
    this.position.needsUpdate = true;
    this.alpha.needsUpdate = true;
    this.mesh.visible = alive > 0;
    if (alive) this.stage.request(1);
  }
}
