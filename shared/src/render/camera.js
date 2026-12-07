// The camera's home pose, fitted to the screen. A layout says what must be seen (world points: the seats' cards, the play area), from
// how steep an angle, with what field of view, and inside which box of the screen (in clip space, -1 to 1), each as a function of the
// screen's aspect, so a phone held upright can look steeper and leave a band at the bottom for your hand, which is drawn separately in
// screen space. The fit moves the camera back along that angle until every point is inside the box, sliding the look-at point towards
// or away from you to get as close as it can.
//
// ringLayout() builds a layout for seats round the ring (the default is four, at about 60°); a near-straight-down layout (Solitaire) is
// the same fit at 80-88°.

import { Vector3, PerspectiveCamera, MathUtils } from 'three';
import { FELT_Y, RING, placeSpot } from '../table/layout.js';

const probe = new PerspectiveCamera();
const v = new Vector3();

/** A layout's value for this aspect: layouts may give a function of the aspect or the value itself */
export const layoutValue = (layout, key, aspect) => (typeof layout[key] === 'function' ? layout[key](aspect) : layout[key]);

/** 0 on a wide screen (aspect 1.25 and up), 1 on a phone held upright (0.5 and below) */
export const uprightness = (aspect) => MathUtils.clamp((1.25 - aspect) / (1.25 - 0.5), 0, 1);

/**
 * A layout for `places` seats round `ring`: each other seat's cards (`inset` metres in from the ring), the play area in the middle and
 * where your own plays land must show, between `band` (the bottom ~30% left for your hand). Steeper and wider-angled on a phone held
 * upright. Options override any part: points, pitch (radians), fov (degrees), band, target.
 */
export function ringLayout({ places = 4, ring = RING, inset = 0.1, middle = 0.12, pitch = [58, 66], fov = [40, 50], band = null, ...rest } = {}) {
  const points = [];
  for (let p = 1; p < places; p++) {
    const s = placeSpot(p, places, inset, 0, ring);
    points.push(new Vector3(s.x, FELT_Y + 0.02, s.z));
  }
  // The play area: a square `middle` metres each way from the centre, and in front of you
  const mine = placeSpot(0, Math.max(1, places), 0.24, 0, ring);
  points.push(new Vector3(-middle, FELT_Y, -middle), new Vector3(middle, FELT_Y, -middle), new Vector3(-middle, FELT_Y, middle),
    new Vector3(middle, FELT_Y, middle), new Vector3(mine.x, FELT_Y, mine.z));
  return {
    places,
    ring,
    points: () => points,
    pitch: (aspect) => MathUtils.degToRad(MathUtils.lerp(pitch[0], pitch[1], uprightness(aspect))),
    fov: (aspect) => MathUtils.lerp(fov[0], fov[1], uprightness(aspect)),
    band: band ?? ((aspect) => ({ xMax: aspect < 0.9 ? 0.9 : 0.92, yMin: -0.4, yMax: 0.78 })),
    target: { x: 0, y: FELT_Y, z: 0 },
    ...rest
  };
}

/** Four seats at the compass points, about 60° down, the bottom 30% of the screen left for your hand */
export const DEFAULT_LAYOUT = ringLayout({ places: 4 });

/**
 * The pose that fits `points` inside `band` (NDC { xMax, yMin, yMax }) at `pitch` (radians from horizontal) with a vertical field of
 * view `fov` (degrees), looking at `target` or a point near it (slid along z). Missing options come from the stage's layout. Returns
 * { position, target, fov, pitch }; with a camera, the pose is applied to it too (the stage passes none: it glides there itself).
 */
export function fitCamera(camera, stage, options = {}) {
  const aspect = stage.aspect;
  const layout = stage.layout ?? DEFAULT_LAYOUT;
  const pitch = options.pitch ?? layoutValue(layout, 'pitch', aspect);
  const fov = options.fov ?? layoutValue(layout, 'fov', aspect);
  const band = options.band ?? layoutValue(layout, 'band', aspect);
  const points = options.points ?? layoutValue(layout, 'points', aspect);
  const aim = options.target ?? layoutValue(layout, 'target', aspect) ?? { x: 0, y: FELT_Y, z: 0 };
  probe.fov = fov;
  probe.aspect = aspect;
  probe.near = 0.05;
  probe.far = 40;
  probe.updateProjectionMatrix();
  const dir = new Vector3(0, Math.sin(pitch), Math.cos(pitch));
  // The closest fit for each slide of the target along z
  const fitsAt = [];
  for (let dz = -0.3; dz <= 0.301; dz += 0.025) {
    const target = new Vector3(aim.x, aim.y ?? FELT_Y, aim.z + dz);
    let lo = 0.3, hi = 12;
    if (!fits(target, dir, hi, band, points)) continue;
    for (let k = 0; k < 28; k++) {
      const mid = (lo + hi) / 2;
      if (fits(target, dir, mid, band, points)) hi = mid; else lo = mid;
    }
    fitsAt.push({ distance: hi, target });
  }
  let best = null;
  for (const f of fitsAt) if (!best || f.distance < best.distance) best = f;
  if (!best) best = { distance: 3, target: new Vector3(aim.x, aim.y ?? FELT_Y, aim.z) };
  else {
    // When the width is what limits (an upright phone), the points needn't hug one edge of the band: trade a little distance (up to
    // 25%) for centring them in the band's height. Cost: how far off centre (as a share of the band) plus how much further away.
    const mid = (band.yMin + band.yMax) / 2;
    const height = band.yMax - band.yMin;
    let bestCost = Infinity, chosen = best;
    for (const f of fitsAt) {
      if (f.distance > best.distance * 1.25) continue;
      fits(f.target, dir, f.distance, band, points);
      const cost = Math.abs(spanMid(points) - mid) / height + 1.2 * (f.distance / best.distance - 1);
      if (cost < bestCost) { bestCost = cost; chosen = f; }
    }
    best = chosen;
  }
  const pose = { position: best.target.clone().addScaledVector(dir, best.distance), target: best.target, fov, pitch };
  if (camera) {
    camera.fov = fov;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    camera.position.copy(pose.position);
    camera.lookAt(pose.target);
    camera.updateMatrixWorld();
  }
  return pose;
}

/** The middle of the points' height on screen, for the probe fits() last placed */
function spanMid(points) {
  let lo = Infinity, hi = -Infinity;
  for (const p of points) {
    v.copy(p).project(probe);
    lo = Math.min(lo, v.y);
    hi = Math.max(hi, v.y);
  }
  return (lo + hi) / 2;
}

function fits(target, dir, distance, band, points) {
  probe.position.copy(target).addScaledVector(dir, distance);
  probe.lookAt(target);
  probe.updateMatrixWorld();
  for (const p of points) {
    v.copy(p).project(probe);
    if (v.z > 1 || Math.abs(v.x) > band.xMax || v.y < band.yMin || v.y > band.yMax) return false;
  }
  return true;
}
