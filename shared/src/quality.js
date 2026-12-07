// Graphics levels, ported from poker's src/quality.js (itself from drone and m-sydney) and retuned for a card table. The level is chosen
// before the scene is built, because anti-aliasing, shadows and the card textures can't change without a rebuild. In Auto, frame times
// measured while something moves then correct the first guess, downwards only: going up is offered, never done. Idle frames aren't drawn
// at all (rendering is on demand), so they don't count. Every level keeps up to 108 cards in one draw call. Nothing here touches the DOM
// when the module loads, so the rules' tests can import it in Node.
//
// The saved choice is per game: setQualityKeys('guandan') at boot gives guandan-quality, guandan-quality-auto and guandan-quality-offered.

// cardSize: card face layer width in px (height × 1.4), for all 56 layers (54 faces, two backs); bend: the vertex bend;
// physical: clearcoat card backs; normalMap: embossed linen and the carpet's pile; sheen: the fabric term on the carpet and pillows;
// shadows: shadow-map size, 0 = soft blob quads instead; pillows: 'low' (fewer, coarser) | 'full'; env: PMREM reflections;
// shuffle: the richest shuffle allowed ('quick' | 'full'); edgeLight: the gold streak on falling edges and the glint on backs;
// trails: points kept per card for the gold trails (0 = none); ripple: the wave through the carpet's pile; sparks: gold motes
export const LEVELS = {
  low: { msaa: true, shadows: 0, cardSize: 128, bend: false, physical: false, normalMap: false, sheen: false, pillows: 'low', env: false, shuffle: 'full', edgeLight: false, trails: 0, ripple: false, sparks: false },
  medium: { msaa: true, shadows: 1024, cardSize: 256, bend: true, physical: false, normalMap: true, sheen: false, pillows: 'full', env: true, shuffle: 'full', edgeLight: true, trails: 5, ripple: true, sparks: false },
  high: { msaa: true, shadows: 2048, cardSize: 256, bend: true, physical: true, normalMap: true, sheen: true, pillows: 'full', env: true, shuffle: 'full', edgeLight: true, trails: 10, ripple: true, sparks: true }
};
export const LEVEL_ORDER = ['low', 'medium', 'high'];
export const CHOICES = ['auto', ...LEVEL_ORDER];

let CHOICE_KEY = 'card-quality';
let AUTO_KEY = 'card-quality-auto';
let OFFER_KEY = 'card-quality-offered';

/** Each game keeps its own graphics choice: `${prefix}-quality`, `${prefix}-quality-auto`, `${prefix}-quality-offered` */
export function setQualityKeys(prefix = 'card') {
  CHOICE_KEY = `${prefix}-quality`;
  AUTO_KEY = `${prefix}-quality-auto`;
  OFFER_KEY = `${prefix}-quality-offered`;
}

/** The keys in use, for tests and the settings screen */
export const qualityKeys = () => ({ choice: CHOICE_KEY, auto: AUTO_KEY, offered: OFFER_KEY });

// Cards sliding at under 30 frames a second look broken
const TARGET_FRAME_SECONDS = 1 / 30;
const WINDOW_SECONDS = 2;
const PIXEL_SCALE_STEP = 0.85;
const WARM_FRAMES = 8;
const MIN_PIXEL_SCALE = 0.6;
// The offer to go up: this many seconds of animation in which at least this share of the frames took under half the target
const OFFER_SECONDS = 40;
const OFFER_SHARE = 0.8;

// A GPU's maker from the WebGL renderer's name. Software first: SwiftShader, Windows' WARP ('Basic Render') and llvmpipe.
const MAKERS = [
  ['software', /swiftshader|llvmpipe|lavapipe|softpipe|basic render|software/i],
  ['nvidia', /nvidia|geforce|quadro/i],
  ['amd', /\bamd\b|radeon/i],
  ['intel', /intel/i],
  ['apple', /apple/i],
  ['qualcomm', /qualcomm|adreno/i],
  ['arm', /\barm\b|mali/i]
];

export function makerOf(name) {
  return MAKERS.find(([, pattern]) => pattern.test(name || ''))?.[0] ?? '';
}

const AMD_CARD = /radeon(\(tm\))?\s+(rx|pro)\b/i;
const INTEL_CARD = /arc(\(tm\))?\s+[ab]\d{3}/i;

/** 'own' (a GPU of its own), 'apple' (Apple silicon) or 'shared' (on the CPU's chip, or not known) */
export function gpuKind({ renderer }) {
  const maker = makerOf(renderer);
  if (maker === 'software' || maker === '') return 'shared';
  if (maker === 'nvidia') return /tegra/i.test(renderer) ? 'shared' : 'own';
  if (maker === 'amd' && AMD_CARD.test(renderer) && !/vega/i.test(renderer)) return 'own';
  if (maker === 'intel' && INTEL_CARD.test(renderer)) return 'own';
  if (maker === 'apple') return 'apple';
  return 'shared';
}

/**
 * The first guess. A card table is light work next to a race, and it's drawn only while something moves, so an ordinary laptop's
 * integrated graphics starts at medium; a phone starts low unless it's Apple's or a well-equipped Android; software rendering is low.
 */
export function guessLevel(device) {
  const { webgl2, cores, memory, coarse, saveData, pixels, renderer } = device;
  if (!webgl2 || saveData || makerOf(renderer) === 'software') return 'low';
  const kind = gpuKind(device);
  if (coarse) {
    if (kind === 'apple') return memory >= 4 ? 'medium' : 'low';
    return memory >= 6 && cores >= 8 ? 'medium' : 'low';
  }
  if (cores <= 2 || memory <= 2) return 'low';
  if (kind === 'own') return pixels > 8e6 ? 'medium' : 'high';
  if (kind === 'apple') return 'high';
  return cores >= 4 && memory >= 4 ? 'medium' : 'low';
}

export function pixelRatioFor(level, { devicePixelRatio }) {
  if (level === 'low') return Math.min(devicePixelRatio, 1);
  if (level === 'medium') return Math.min(devicePixelRatio, 1.5);
  return Math.min(devicePixelRatio, 2);
}

function readStored(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(storage, key, value) {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch { /* Storage may be disabled or full. */ }
}

/** A URL choice (?quality=low) wins for this load only, so scripts can compare levels without touching saved settings */
export function pickLevel(device, { search = '', storage } = {}) {
  const fromUrl = new URLSearchParams(search).get('quality');
  const stored = readStored(storage, CHOICE_KEY);
  const choice = CHOICES.includes(fromUrl) ? fromUrl : CHOICES.includes(stored) ? stored : 'auto';
  if (choice !== 'auto') return { choice, level: choice, pixelScale: 1 };
  const guess = guessLevel(device);
  let learned = null;
  try {
    learned = JSON.parse(readStored(storage, AUTO_KEY));
  } catch { /* Ignore a damaged value. */ }
  if (learned?.guess !== guess || !LEVEL_ORDER.includes(learned.level)) return { choice, level: guess, guess, pixelScale: 1 };
  return { choice, level: learned.level, guess, pixelScale: Number(learned.pixelScale) || 1 };
}

/** The GPU's name as WebGL gives it, from a context made for the asking and let go at once */
function readRenderer() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2', { antialias: false, depth: false });
    if (!gl) return { webgl2: false, renderer: '' };
    let name = gl.getParameter(gl.RENDERER) || '';
    if (!makerOf(name)) {
      const names = gl.getExtension('WEBGL_debug_renderer_info');
      if (names) name = gl.getParameter(names.UNMASKED_RENDERER_WEBGL) || name;
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { webgl2: true, renderer: String(name) };
  } catch {
    return { webgl2: false, renderer: '' };
  }
}

export function readDevice() {
  const dpr = window.devicePixelRatio || 1;
  const device = {
    ...readRenderer(),
    cores: navigator.hardwareConcurrency || 4,
    memory: navigator.deviceMemory || 8,
    coarse: matchMedia('(pointer: coarse)').matches,
    saveData: navigator.connection?.saveData === true,
    devicePixelRatio: dpr,
    pixels: screen.width * screen.height * Math.min(dpr, 1.5) ** 2
  };
  device.gpu = gpuKind(device);
  return device;
}

export function detectQuality(device = readDevice()) {
  const picked = pickLevel(device, { search: location.search, storage: localStorage });
  const base = pixelRatioFor(picked.level, device);
  const software = makerOf(device.renderer) === 'software';
  return {
    ...LEVELS[picked.level],
    // MSAA is nearly free on phone GPUs (tilers) but not on a software renderer
    msaa: LEVELS[picked.level].msaa && !software,
    // Four reads a pixel for the card faces (material.js) doubled a software renderer's frame times (Low's shuffle 18 → 11 fps): one there
    sharpReads: software ? 1 : 4,
    ...picked,
    pixelRatio: base * picked.pixelScale,
    basePixelRatio: base,
    seen: device
  };
}

export function saveChoice(choice, storage = globalThis.localStorage) {
  writeStored(storage, CHOICE_KEY, choice);
  writeStored(storage, AUTO_KEY, null);
}

/**
 * Steps the picture down while Auto is in charge, from frames drawn while something animates. The pixel ratio changes at once; past
 * that, the lower level is remembered for the next load. On low with frames to spare it offers the level above, once per browser.
 */
export class FrameWatcher {
  constructor(quality, { storage, onPixelScale, onOffer = null }) {
    this.quality = quality;
    this.storage = storage;
    this.onPixelScale = onPixelScale;
    this.onOffer = onOffer;
    this.pixelScale = quality.pixelScale;
    this.level = quality.level;
    this.settled = false;
    this.seconds = 0;
    this.frames = 0;
    this.warm = 0;
    this.spare = quality.choice === 'auto' && quality.level !== 'high' && quality.pixelScale >= 1 && readStored(storage, OFFER_KEY) === null
      ? { seconds: 0, frames: 0, fast: 0 } : null;
    this.offer = null;
  }

  /** dt: wall seconds since the previous frame, only for frames drawn back to back during animation */
  update(dt) {
    if (this.quality.choice !== 'auto' || dt <= 0 || dt > 0.5) return;
    // The first frames after a pause include shader warm-up and texture uploads
    if (this.warm < WARM_FRAMES) { this.warm++; return; }
    if (this.spare) this.watchSpare(dt);
    this.seconds += dt;
    this.frames++;
    if (this.seconds < WINDOW_SECONDS) return;
    const average = this.seconds / this.frames;
    this.seconds = 0;
    this.frames = 0;
    if (average > TARGET_FRAME_SECONDS) this.stepDown(average);
  }

  watchSpare(dt) {
    const spare = this.spare;
    spare.seconds += dt;
    spare.frames++;
    if (dt < TARGET_FRAME_SECONDS / 2) spare.fast++;
    if (spare.seconds < OFFER_SECONDS) return;
    if (spare.fast >= spare.frames * OFFER_SHARE) {
      this.spare = null;
      this.offer = LEVEL_ORDER[LEVEL_ORDER.indexOf(this.level) + 1];
      this.onOffer?.(this.offer);
    } else {
      Object.assign(spare, { seconds: 0, frames: 0, fast: 0 });
    }
  }

  offerSeen() {
    if (this.offer) writeStored(this.storage, OFFER_KEY, this.offer);
  }

  takeOffer() {
    if (!this.offer) return;
    this.offerSeen();
    writeStored(this.storage, AUTO_KEY, JSON.stringify({ guess: this.quality.guess, level: this.offer, pixelScale: 1 }));
  }

  /** average: seconds per frame over the window. Far over budget, it steps further at once: the cost goes with the pixels, scale². */
  stepDown(average = TARGET_FRAME_SECONDS / PIXEL_SCALE_STEP ** 2) {
    this.spare = null;
    if (this.settled) return;
    const step = Math.min(PIXEL_SCALE_STEP, Math.max(MIN_PIXEL_SCALE, Math.sqrt(TARGET_FRAME_SECONDS / average)));
    let next = this.pixelScale * step;
    if (next < MIN_PIXEL_SCALE && this.pixelScale > MIN_PIXEL_SCALE + 0.01) next = MIN_PIXEL_SCALE;
    if (next >= MIN_PIXEL_SCALE) {
      this.pixelScale = next;
      this.onPixelScale(next);
    } else {
      this.settled = true;
      if (this.level === 'low') return;
      this.level = LEVEL_ORDER[Math.max(0, LEVEL_ORDER.indexOf(this.level) - 1)];
      this.pixelScale = 1;
    }
    this.warm = 0;
    writeStored(this.storage, AUTO_KEY, JSON.stringify({ guess: this.quality.guess, level: this.level, pixelScale: this.pixelScale }));
  }
}
