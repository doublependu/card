// Zoom and pan. The camera's pose comes from the layout's view (the home pose), a zoom level z from 1 to a few times closer and a focus
// point on the carpet: the distance is the home distance / z and the angle never changes, so zooming moves the camera straight in and
// never tilts it. The focus stays inside the seats' ring and snaps home below z = 1.03. Wheel and pinch ease in quickly; a tap on part
// of the table can glide to frame it (frame()). Nothing follows the mouse otherwise.
//
// How far in it goes comes from the layout's zoomTarget, { point, scale, share }: at full zoom a card of that scale lying at that point
// fills `share` of the screen's height (40% by default, a card in the middle of the table by default).

import { Vector3, Vector2, Raycaster, Plane, MathUtils } from 'three';
import { FELT_Y, CARD_H, RING } from '../table/layout.js';

const PLANE = new Plane(new Vector3(0, 1, 0), -FELT_Y);
const ray = new Raycaster();
const tmp = new Vector3();
const ndc = new Vector2();
const DEFAULT_ZOOM_TARGET = { point: { x: 0, y: FELT_Y, z: 0 }, scale: 1, share: 0.4 };

/** Clamps a point on the carpet inside a ring ({ a, b, power }: layout.js) */
function clampToRing(p, ring) {
  const k = Math.abs(p.x / ring.a) ** ring.power + Math.abs(p.z / ring.b) ** ring.power;
  if (k > 1) {
    const s = k ** (-1 / ring.power);
    p.x *= s;
    p.z *= s;
  }
  p.y = FELT_Y;
  return p;
}

export class ViewControl {
  constructor(stage) {
    this.stage = stage;
    this.z = 1;
    this.focus = null; // null: the home pose's target
    this.goal = { z: 1, focus: null };
    this.rate = 16;
  }

  get zoomed() { return this.z > 1.03 || this.goal.z > 1.03; }

  /** The most this screen allows: the layout's zoom target card (a card in the middle) at 40% of the screen's height */
  maxZoom() {
    const home = this.stage.home;
    if (!home) return 4;
    const { point, scale = 1, share: wanted = 0.4 } = { ...DEFAULT_ZOOM_TARGET, ...this.stage.layout?.zoomTarget };
    const cam = this.probe(home, 1, home.target);
    const half = (CARD_H * scale) / 2;
    const a = tmp.set(point.x, point.y ?? FELT_Y, point.z - half).project(cam).y;
    const b = tmp.set(point.x, point.y ?? FELT_Y, point.z + half).project(cam).y;
    const share = Math.abs(a - b) / 2;
    return MathUtils.clamp(wanted / Math.max(1e-4, share), 1.5, 8);
  }

  /** The ring the focus stays inside: the layout's, or the seats' ring */
  ring() {
    return this.stage.layout?.ring ?? RING;
  }

  /** The pose for zoom z and a focus, from the home pose */
  pose(home = this.stage.home, z = this.z, focus = this.focus) {
    const target = (focus ?? home.target).clone();
    const dir = tmp.copy(home.position).sub(home.target);
    const dist = dir.length() / z;
    dir.normalize();
    return { position: target.clone().addScaledVector(dir, dist), target, fov: home.fov };
  }

  probe(home, z, focus) {
    const cam = this.stage.probeCamera;
    const p = this.pose(home, z, focus);
    cam.fov = p.fov;
    cam.aspect = this.stage.aspect;
    cam.updateProjectionMatrix();
    cam.position.copy(p.position);
    cam.lookAt(p.target);
    cam.updateMatrixWorld();
    return cam;
  }

  /** The carpet point under screen point (x, y) in CSS px, seen from zoom z and a focus */
  floorAt(x, y, z, focus) {
    const cam = this.probe(this.stage.home, z, focus);
    ndc.set((x / this.stage.width) * 2 - 1, -(y / this.stage.height) * 2 + 1);
    ray.setFromCamera(ndc, cam);
    return ray.ray.intersectPlane(PLANE, new Vector3());
  }

  /** Sets where to go; `rate`: how fast it eases there (per second) */
  setGoal(z, focus, rate = 16) {
    const max = this.maxZoom();
    z = MathUtils.clamp(z, 1, max);
    if (z < 1.03) { z = 1; focus = null; }
    this.goal = { z, focus: focus ? clampToRing(focus.clone(), this.ring()) : null };
    this.rate = rate;
    this.stage.request(1);
  }

  /** At once, no easing (reduced motion, the scripts, a pinch under the fingers) */
  jump(z, focus) {
    this.setGoal(z, focus);
    this.z = this.goal.z;
    this.focus = this.goal.focus?.clone() ?? null;
    this.stage.applyView();
  }

  home({ glide = true } = {}) {
    if (glide && !reduced()) this.setGoal(1, null, 10);
    else this.jump(1, null);
  }

  /** Zooms by `factor` about screen point (x, y), keeping the carpet point under it where it is */
  zoomAt(factor, x, y, rate = 16) {
    const fromZ = this.goal.z, focus = this.goal.focus ?? this.stage.home.target;
    const toZ = MathUtils.clamp(fromZ * factor, 1, this.maxZoom());
    const before = this.floorAt(x, y, fromZ, focus);
    const after = this.floorAt(x, y, toZ, focus);
    if (!before || !after) return this.setGoal(toZ, focus, rate);
    this.setGoal(toZ, focus.clone().add(before.sub(after)), rate);
  }

  /** Pans so the carpet point under screen point (x0, y0) comes under (x1, y1) */
  panBy(x0, y0, x1, y1) {
    if (this.goal.z <= 1.03) return;
    const focus = this.goal.focus ?? this.stage.home.target;
    const a = this.floorAt(x0, y0, this.goal.z, focus), b = this.floorAt(x1, y1, this.goal.z, focus);
    if (!a || !b) return;
    this.jump(this.goal.z, focus.clone().add(a.sub(b)));
  }

  /**
   * Glides to frame these carpet points with a margin (at your seat's angle). `floor`: the lowest the points may sit on screen, in
   * clip space (-1 the bottom edge), to keep them clear of something drawn over the bottom, such as your hand held up.
   */
  frame(points, { margin = 0.18, glide = true, maxZ = Infinity, floor = -1 } = {}) {
    const home = this.stage.home;
    if (!points.length || !home) return;
    const centre = new Vector3();
    for (const p of points) centre.add(p);
    centre.divideScalar(points.length);
    centre.y = FELT_Y;
    // The largest zoom at which every point fits the screen, less a margin
    let lo = 1, hi = Math.min(this.maxZoom(), maxZ);
    const bottom = Math.max(-1 + margin * 1.4, floor);
    const fits = (z) => {
      const cam = this.probe(home, z, centre);
      return points.every((p) => { tmp.copy(p).project(cam); return Math.abs(tmp.x) < 1 - margin && tmp.y < 1 - margin * 1.4 && tmp.y > bottom; });
    };
    if (!fits(lo)) hi = lo;
    for (let k = 0; k < 16; k++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    if (glide && !reduced()) this.setGoal(lo, centre, 9);
    else this.jump(lo, centre);
  }

  /** Eases towards the goal; true while still moving */
  update(dt) {
    const g = this.goal;
    const home = this.stage.home;
    if (!home) return false;
    const target = g.focus ?? home.target;
    const cur = this.focus ?? home.target;
    const dz = g.z - this.z, dist = cur.distanceTo(target);
    if (Math.abs(dz) < 1e-4 && dist < 1e-5) {
      if (this.z !== g.z || (this.focus === null) !== (g.focus === null)) {
        this.z = g.z;
        this.focus = g.focus?.clone() ?? null;
        return true;
      }
      return false;
    }
    const k = 1 - Math.exp(-dt * this.rate);
    this.z += dz * k;
    this.focus = cur.clone().lerp(target, k);
    if (Math.abs(g.z - this.z) < 1e-4 && this.focus.distanceTo(target) < 1e-5) {
      this.z = g.z;
      this.focus = g.focus?.clone() ?? null;
    }
    return true;
  }

  visible() {
    const f = this.focus ?? this.stage.home?.target;
    return { z: +this.z.toFixed(3), focus: f ? [+f.x.toFixed(3), +f.z.toFixed(3)] : null };
  }
}

export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Pointer input on the canvas: wheel and pinch zoom, drag pans when zoomed, and taps. A press that moves more than 6 px is a drag; one
 * that doesn't is a tap, passed to `onTap(x, y)`. `active()` says whether zooming is allowed now (in play, no panel open);
 * `onPress(x, y, event)` runs on every first press and returns true to swallow it (a tap that skips the shuffle), or a handler
 * { move(x, y), up(x, y), cancel() } to own the whole gesture (a card dragged on the table): the camera then neither pans nor taps.
 */
export function attachInput(stage, vc, { active, onTap, onPress }) {
  const canvas = stage.canvas;
  const pointers = new Map();
  let pinch = null, swallowed = false, gesture = false;
  // A gesture a game has taken (a drag): { id, handler }
  let owner = null;
  const mid = () => { const [a, b] = [...pointers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }; };
  canvas.addEventListener('pointerdown', (e) => {
    if (owner) return;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* not every pointer can be captured */ }
    if (pointers.size === 0) {
      gesture = false;
      const r = onPress?.(e.clientX, e.clientY, e);
      if (r && typeof r === 'object') {
        owner = { id: e.pointerId, handler: r };
        e.preventDefault();
        return;
      }
      swallowed = !!r;
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    if (pointers.size === 2 && active()) {
      const m = mid();
      pinch = { ...m, z: vc.goal.z, focus: (vc.goal.focus ?? stage.home.target).clone() };
      gesture = true;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (owner) {
      if (e.pointerId === owner.id) owner.handler.move?.(e.clientX, e.clientY);
      return;
    }
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const px = p.x, py = p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pinch && pointers.size >= 2) {
      const m = mid();
      const z = MathUtils.clamp(pinch.z * (m.d / Math.max(10, pinch.d)), 1, vc.maxZoom());
      const before = vc.floorAt(pinch.x, pinch.y, pinch.z, pinch.focus);
      const after = vc.floorAt(m.x, m.y, z, pinch.focus);
      if (before && after) vc.jump(z, pinch.focus.clone().add(before.sub(after)));
      return;
    }
    if (pointers.size !== 1) return;
    if (!gesture && Math.hypot(p.x - p.x0, p.y - p.y0) > 6) gesture = true;
    if (gesture && active() && vc.goal.z > 1.03) vc.panBy(px, py, p.x, p.y);
  });
  const end = (e) => {
    if (owner) {
      if (e.pointerId !== owner.id) return;
      const { handler } = owner;
      owner = null;
      if (e.type === 'pointerup') handler.up?.(e.clientX, e.clientY);
      else handler.cancel?.();
      return;
    }
    const p = pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0 && e.type === 'pointerup' && !gesture && !swallowed) onTap?.(p.x, p.y);
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!active()) return;
    const lines = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const dy = MathUtils.clamp(e.deltaY * lines, -240, 240);
    vc.zoomAt(Math.exp(-dy * 0.0016), e.clientX, e.clientY);
  }, { passive: false });
}
