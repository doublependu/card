// The renderer, the scene, the camera and the loop. A frame is drawn only when something asks for one: a tween running, a resize, a
// texture arriving. An idle table costs nothing, which matters on phone batteries and weak GPUs. Shadows are re-rendered only on frames
// where something moved (cards, never the camera: the key light's shadows don't depend on it).
//
// The camera's home pose comes from the stage's layout (camera.js): what must be seen, from what angle, inside which part of the screen.
// A game sets its own with stage.setLayout(layout); the stage refits on every resize and on setLayout, gliding there once it has drawn.

import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, SRGBColorSpace, ACESFilmicToneMapping, PCFShadowMap,
  Vector3, MathUtils
} from 'three';
import { tick, onWake, running } from './anim.js';
import { FrameWatcher } from '../quality.js';
import { fitCamera, DEFAULT_LAYOUT } from './camera.js';
import { ViewControl } from './view-control.js';

export function createStage(canvas, quality) {
  const renderer = new WebGLRenderer({
    canvas, antialias: quality.msaa, alpha: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false
  });
  renderer.setPixelRatio(quality.pixelRatio);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = quality.shadows > 0;
  // Filtered shadows at every level; the key light's shadow.radius softens them (three no longer has PCFSoftShadowMap)
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  scene.background = new Color('#cfc2a6');
  const camera = new PerspectiveCamera(42, 1, 0.05, 40);
  const rig = { target: new Vector3(), from: null, to: null, t: 1 };

  const stage = {
    renderer, scene, camera, quality, canvas,
    width: 1, height: 1, aspect: 1, portrait: false,
    /** Things to run before each drawn frame: (dt, seconds) => void */
    beforeFrame: new Set(),
    /** Called after a resize, once the camera is fitted: labels reproject, the hand's anchor moves */
    onResize: new Set(),
    /** Called after the camera moves for any reason */
    onCamera: new Set(),
    frames: 0,
    lastFrameMs: 0,
    shadowsDirty: true,
    contextLost: false,
    request,
    watcher: null,
    hold: 0,
    /** What the camera frames: { points(aspect), pitch(aspect), fov(aspect), band(aspect), target, zoomTarget?, ring? } (camera.js) */
    layout: DEFAULT_LAYOUT,
    /** The layout's home pose, refitted on every resize; zoom works from it */
    home: null,
    probeCamera: new PerspectiveCamera(42, 1, 0.05, 40)
  };
  const vc = new ViewControl(stage);
  stage.viewControl = vc;
  const homeFor = () => fitCamera(null, stage);
  const poseFor = () => vc.pose(stage.home);

  let scheduled = false;
  let lastTime = 0;
  let lastWasAnimating = false;
  // Keeps drawing for a short while after a request, so a one-off change (a hover) settles
  let extra = 0;

  function request(frames = 1) {
    extra = Math.max(extra, frames);
    if (!scheduled && !stage.contextLost) {
      scheduled = true;
      requestAnimationFrame(frame);
    }
  }
  onWake(() => request(1));

  function frame(ms) {
    scheduled = false;
    const seconds = ms / 1000;
    const dt = lastTime ? Math.min(0.1, seconds - lastTime) : 0;
    lastTime = seconds;
    const animating = tick(seconds);
    for (const fn of stage.beforeFrame) fn(dt, seconds);
    updateCameraTween(dt);
    const viewMoving = rig.t >= 1 && vc.update(dt);
    if (viewMoving) applyPose(poseFor());
    // The frame a tween ends draws its final poses with nothing left animating: shadows follow them once more
    if (renderer.shadowMap.enabled && (animating || lastWasAnimating || stage.shadowsDirty)) {
      renderer.shadowMap.needsUpdate = true;
      stage.shadowsDirty = false;
    }
    const t0 = performance.now();
    renderer.render(scene, camera);
    stage.lastFrameMs = performance.now() - t0;
    stage.frames++;
    if (animating && lastWasAnimating) stage.watcher?.update(dt);
    lastWasAnimating = animating;
    if (extra > 0) extra--;
    if (animating || viewMoving || extra > 0 || stage.hold > 0 || running()) request(0);
    else lastTime = 0;
  }

  // --- size and camera ---
  let resizeQueued = false;
  function queueResize() {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => {
      resizeQueued = false;
      resize();
    });
  }

  function resize(animate = true) {
    const vv = window.visualViewport;
    const w = Math.max(1, Math.round(document.documentElement.clientWidth || vv?.width || window.innerWidth));
    const h = Math.max(1, Math.round(document.documentElement.clientHeight || vv?.height || window.innerHeight));
    const changedShape = stage.portrait !== h > w;
    stage.width = w;
    stage.height = h;
    stage.aspect = w / h;
    stage.portrait = h > w;
    renderer.setSize(w, h, false);
    camera.aspect = stage.aspect;
    camera.updateProjectionMatrix();
    stage.home = homeFor();
    // Zoom and focus survive a resize, clamped to the new shape
    const max = vc.maxZoom();
    vc.z = Math.min(vc.z, max);
    vc.goal.z = Math.min(vc.goal.z, max);
    const pose = poseFor();
    // A rotation glides to the new view; a window drag snaps, so the table never sits wrongly scaled
    if (animate && changedShape && stage.frames > 0) startCameraTween(pose, 0.45);
    else setCameraPose(pose);
    for (const fn of stage.onResize) fn();
    request(2);
  }

  function setCameraPose(pose) {
    rig.to = pose;
    rig.t = 1;
    applyPose(pose);
  }

  function startCameraTween(pose, seconds) {
    // A glide that starts from inside another takes over from where the camera is; the loop is held once for both
    if (!(rig.from && rig.t < 1)) stage.hold++;
    rig.from = { position: camera.position.clone(), target: rig.target.clone(), fov: camera.fov };
    rig.to = pose;
    rig.t = 0;
    rig.duration = seconds;
    request(1);
  }

  function updateCameraTween(dt) {
    if (rig.t >= 1 || !rig.from) return;
    rig.t = Math.min(1, rig.t + dt / rig.duration);
    const k = rig.t < 0.5 ? 2 * rig.t * rig.t : 1 - (-2 * rig.t + 2) ** 2 / 2;
    const pos = rig.from.position.clone().lerp(rig.to.position, k);
    const target = rig.from.target.clone().lerp(rig.to.target, k);
    applyPose({ position: pos, target, fov: MathUtils.lerp(rig.from.fov, rig.to.fov, k) });
    if (rig.t >= 1) { rig.from = null; stage.hold = Math.max(0, stage.hold - 1); }
  }

  function applyPose(pose) {
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
    camera.position.copy(pose.position);
    rig.target.copy(pose.target);
    camera.lookAt(rig.target);
    camera.updateMatrixWorld();
    for (const fn of stage.onCamera) fn();
  }

  /** Moves the camera to another pose (showdown dolly) and back; resolves when it arrives */
  stage.moveCamera = (pose, seconds = 0.8) => new Promise((resolve) => {
    startCameraTween(pose, seconds);
    const check = () => (rig.t >= 1 ? resolve() : requestAnimationFrame(check));
    check();
  });
  stage.homePose = () => stage.home;
  /** Draws the zoom's pose now (after a jump) */
  stage.applyView = () => {
    if (rig.t >= 1) applyPose(poseFor());
    request(1);
  };
  /**
   * A new layout (camera.js): refits the home pose and goes there unzoomed, gliding if the stage has drawn already (at once before the
   * first frame or with reduced motion). Resolves when the camera arrives.
   */
  stage.setLayout = (layout, seconds = 0.9) => {
    stage.layout = layout ?? DEFAULT_LAYOUT;
    stage.home = homeFor();
    vc.z = 1; vc.focus = null; vc.goal = { z: 1, focus: null };
    if (stage.frames === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) { setCameraPose(poseFor()); request(2); return Promise.resolve(); }
    return stage.moveCamera(poseFor(), seconds);
  };
  stage.resize = resize;

  window.addEventListener('resize', queueResize);
  window.visualViewport?.addEventListener('resize', queueResize);
  window.addEventListener('orientationchange', queueResize);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    stage.contextLost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    stage.contextLost = false;
    stage.shadowsDirty = true;
    request(2);
  });

  if (quality.choice === 'auto') {
    stage.watcher = new FrameWatcher(quality, {
      storage: localStorage,
      onPixelScale: (scale) => {
        renderer.setPixelRatio(quality.basePixelRatio * scale);
        resize(false);
      },
      onOffer: (level) => stage.onOffer?.(level)
    });
  }

  resize(false);
  return stage;
}
