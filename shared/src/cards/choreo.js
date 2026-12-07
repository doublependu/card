// The choreography toolkit for the shuffle shows: paths (Bézier, arcs), damped springs that overshoot, stagger and time-warp helpers,
// a stage frame (where a show plays, tilted towards the camera) and drive(), which poses every card from one tween. deck.move() stays for
// single cards; a show that moves every card at once (up to 108) on paths of its own uses drive(), which costs one tween instead of 108.

import { Vector3, Quaternion, Matrix4, MathUtils } from 'three';
import { tween, ease } from '../render/anim.js';
import { FELT_Y, CARD_T } from '../table/layout.js';

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** t mapped from [a, b] to [0, 1], clamped (an empty window is a step at a) */
export const span = (t, a, b) => (b > a ? clamp01((t - a) / (b - a)) : t >= a ? 1 : 0);
export const smooth = (t) => t * t * (3 - 2 * t);
export const easeOut = (t) => 1 - (1 - t) ** 3;
export const easeIn = (t) => t * t * t;

/** A damped spring from 0 to 1 that overshoots and settles: exactly 1 at t = 1 */
export function spring(t, { freq = 3.2, damp = 5 } = {}) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const raw = 1 - Math.exp(-damp * t) * Math.cos(freq * Math.PI * t);
  const end = 1 - Math.exp(-damp) * Math.cos(freq * Math.PI);
  return raw + (1 - end) * t;
}

/** Item i of n starts `spread` of the way through later than item 0; returns its own 0-1 */
export const stagger = (t, i, n, spread = 0.5) => clamp01((t - (n > 1 ? (i / (n - 1)) * spread : 0)) / (1 - spread));

/** A time warp whose speed dips to `slow` (0.6: 60%) in the middle and catches up after: warp(0) = 0, warp(1) = 1 */
export const midSlow = (u, slow = 0.6) => u - ((1 - slow) * Math.sin(2 * Math.PI * u)) / (2 * Math.PI);

/** The cubic Bézier point at t */
export function bezier(p0, p1, p2, p3, t, out = new Vector3()) {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return out.set(
    a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    a * p0.z + b * p1.z + c * p2.z + d * p3.z
  );
}

/** A straight line from a to b lifted by `height` along `up` (default world up) in a sine arc */
export function arc(a, b, height, t, out = new Vector3(), up = null) {
  out.lerpVectors(a, b, t);
  const h = Math.sin(Math.PI * t) * height;
  if (up) out.addScaledVector(up, h);
  else out.y += h;
  return out;
}

/** 32-bit generator → float in [0, 1) */
export const unit = (rng) => () => (rng() >>> 0) / 4294967296;

/**
 * Poses every card from one tween: `fn(t)` gets raw 0-1 time (shape it with the helpers above). Skipping the group ends it at t = 1.
 * Resolves when done.
 */
export function drive(duration, fn, { group = 'shuffle', delay = 0 } = {}) {
  return tween(duration, (k, t) => fn(t), { easing: ease.linear, group, delay });
}

/**
 * A frame: where a pile lives. Local axes: x across the screen, y out of the pile's top (face-down backs), z down the screen. The
 * carpet frame is the deck spot on the carpet; the stage frame floats towards the camera, tilted to face it.
 */
export class Frame {
  constructor(pos = new Vector3(), quat = new Quaternion()) {
    this.pos = pos;
    this.quat = quat;
  }

  /** A local position and rotation to world ones */
  toWorld(lp, lq, outPos, outQuat) {
    outPos.copy(lp).applyQuaternion(this.quat).add(this.pos);
    if (outQuat) outQuat.copy(this.quat).multiply(lq);
  }

  /** The frame between this one (u = 0) and `b` (u = 1) */
  lerp(b, u, out = new Frame()) {
    out.pos.lerpVectors(this.pos, b.pos, u);
    out.quat.slerpQuaternions(this.quat, b.quat, u);
    return out;
  }
}

/** The deck spot ({ x, z }) on the carpet: a pile there in local coordinates sits exactly where pileY() puts it */
export const carpetFrame = (spot = { x: 0, z: 0 }) => new Frame(new Vector3(spot.x, FELT_Y + 0.0002, spot.z), new Quaternion());

/** Height of the n-th card from the bottom of a pile, in a frame */
export const stackY = (n) => CARD_T * (n + 0.5);

const basis = new Matrix4();
const X = new Vector3(), Y = new Vector3(), Z = new Vector3();

/**
 * The stage: a third of the way from the play area's centre ({ x, z }) towards the camera of `home` (the layout's home pose, so zoom never
 * moves it), tilted `tilt` (0-1) of the way from flat to facing the camera. Works for any pose, a straight-down one included.
 */
export function stageFrame(home, { share = 0.38, tilt = 0.62, centre: at = { x: 0, z: 0.02 } } = {}) {
  const centre = new Vector3(at.x, FELT_Y, at.z);
  const pos = centre.clone().lerp(home.position, share);
  const toCam = home.position.clone().sub(pos).normalize();
  Y.set(0, 1, 0).lerp(toCam, tilt).normalize();
  // Across the screen: the camera's right, kept level
  const fwd = home.target.clone().sub(home.position);
  X.set(-fwd.z, 0, fwd.x);
  if (X.lengthSq() < 1e-8) X.set(1, 0, 0);
  X.normalize();
  Z.crossVectors(X, Y).normalize();
  X.crossVectors(Y, Z).normalize();
  basis.makeBasis(X, Y, Z);
  return new Frame(pos, new Quaternion().setFromRotationMatrix(basis));
}

/** Rotation about local y (yaw), then any extra: reused quaternions for poses built every frame */
export const qYaw = (yaw, out = new Quaternion()) => out.setFromAxisAngle(AXIS_Y, yaw);
export const AXIS_X = new Vector3(1, 0, 0);
export const AXIS_Y = new Vector3(0, 1, 0);
export const AXIS_Z = new Vector3(0, 0, 1);
export const lerp = MathUtils.lerp;
