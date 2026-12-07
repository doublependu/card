// The renderer's sandbox: the stage at the probed graphics level (or ?quality=low|medium|high), the carpet, the pillows
// (?places=0..5&palette=poker|brocade|club|knit), the lights, blob shadows on Low, and a deck view of ?count=52|54|108 cards, with
// buttons to play each shuffle show, deal every card face up into a grid (every face, both jokers, both backs, the marks), turn the
// grid over, and switch four colours. ?view=top looks nearly straight down (Solitaire), ?view=ring straight down on every pillow (to
// check an arrangement); ?card=poker uses poker-size cards. For checking the renderer by eye and from scripts (window.__sandbox);
// nothing here ships in a game.

import fontUrl from '../src/fonts/overpass-700-subset.woff2?url';
import { Vector3, MathUtils } from 'three';
import { detectQuality, setQualityKeys } from '../src/quality.js';
import { createStage } from '../src/render/stage.js';
import { ringLayout, DEFAULT_LAYOUT } from '../src/render/camera.js';
import { addLights } from '../src/render/lights.js';
import { attachInput } from '../src/render/view-control.js';
import { finish, resume } from '../src/render/anim.js';
import { CardAtlas } from '../src/cards/atlas.js';
import { DeckView, faceUp, faceDown, MARK } from '../src/cards/deck-view.js';
import { shuffleShow, SHOWS, SHUFFLE_GROUP } from '../src/cards/shuffle.js';
import { stageFrame } from '../src/cards/choreo.js';
import { Trails } from '../src/cards/trails.js';
import { Sparks } from '../src/cards/sparks.js';
import { drawFace, drawBack } from '../src/cards/faces.js';
import { buildCarpet } from '../src/table/carpet.js';
import { Pillows, PALETTES } from '../src/table/pillows.js';
import { Blobs } from '../src/table/blobs.js';
import { FELT_Y, CARD_W, CARD_H, ATLAS_LAYERS, setCardSize, pileY, faceOf, deckOf } from '../src/table/layout.js';

const params = new URLSearchParams(location.search);
const COUNT = [52, 54, 108].includes(Number(params.get('count'))) ? Number(params.get('count')) : 54;
const PLACES = MathUtils.clamp(Number(params.get('places') ?? 4) | 0, 0, 5);
const PALETTE = PALETTES[params.get('palette')] ? params.get('palette') : 'poker';
const TOP = params.get('view') === 'top' || PLACES === 0;
const RING_VIEW = params.get('view') === 'ring';
if (params.get('card') === 'poker') setCardSize('poker');
if (params.has('clean')) document.body.classList.add('clean');
setQualityKeys('sandbox');

const SPOT = { x: 0, z: 0 };
const info = document.getElementById('info');
const panel = document.getElementById('panel');

async function loadFont() {
  try {
    const face = new FontFace('CardFont', `url(${fontUrl}) format("woff2")`, { weight: '700' });
    document.fonts.add(face);
    await face.load();
  } catch { /* Canvas falls back to the system font */ }
}

/** Straight down on the whole ring of pillows */
function ringView(pillows) {
  const pts = [];
  for (const it of pillows.footprints()) for (const [x, z] of [[-1, -1], [1, 1]]) pts.push(new Vector3(it.x + x * it.r, FELT_Y, it.z + z * it.r));
  return { points: () => pts, pitch: () => MathUtils.degToRad(88), fov: () => 40, band: () => ({ xMax: 0.96, yMin: -0.94, yMax: 0.94 }), target: { x: 0, y: FELT_Y, z: 0 } };
}

/** The table's camera: seats round the ring, or nearly straight down over a tableau when there are none */
let ringPillows = null;
function tableLayout() {
  if (RING_VIEW && ringPillows) return ringView(ringPillows);
  if (!TOP) return PLACES === 4 ? DEFAULT_LAYOUT : ringLayout({ places: Math.max(1, PLACES) });
  const pts = [];
  for (const x of [-0.36, 0.36]) for (const z of [-0.3, 0.3]) pts.push(new Vector3(x, FELT_Y, z));
  return {
    points: () => pts,
    pitch: (aspect) => MathUtils.degToRad(aspect < 0.9 ? 86 : 82),
    fov: (aspect) => (aspect < 0.9 ? 50 : 40),
    band: () => ({ xMax: 0.94, yMin: -0.9, yMax: 0.86 }),
    target: { x: 0, y: FELT_Y, z: 0 }
  };
}

// Where the grid puts card i: rows by suit, columns by rank, the jokers in a row of their own; deck 1 below deck 0. Two packs are laid
// at 70% size, so the grid stays inside the pillows.
const GRID_SCALE = COUNT > 54 ? 0.7 : 1;
function gridSpot(i) {
  const f = faceOf(i), d = deckOf(i);
  const dx = (CARD_W + 0.007) * GRID_SCALE, dz = (CARD_H + 0.009) * GRID_SCALE;
  const col = f >= 52 ? 5.5 + (f - 52) : f >> 2;
  const row = (f >= 52 ? 4 : f & 3) + d * 5;
  const rows = COUNT > 54 ? 10 : COUNT > 52 ? 5 : 4;
  return new Vector3((col - 6) * dx, pileY(0), (row - (rows - 1) / 2) * dz);
}

function gridLayout() {
  const pts = [];
  for (let i = 0; i < COUNT; i++) {
    const s = gridSpot(i);
    for (const [x, z] of [[-1, -1], [1, 1]]) pts.push(new Vector3(s.x + (x * CARD_W * GRID_SCALE) / 2, FELT_Y, s.z + (z * CARD_H * GRID_SCALE) / 2));
  }
  return { points: () => pts, pitch: () => MathUtils.degToRad(84), fov: () => 36, band: () => ({ xMax: 0.95, yMin: -0.93, yMax: 0.86 }), target: { x: 0, y: FELT_Y, z: 0 } };
}

/** Marks on a few cards, to see them: wild hearts (Guandan's level), trump tint (spades and jokers), both on one, and a dim pair */
const MARKS = new Map([[2, MARK.wild], [42, MARK.wild], [34, MARK.wild | MARK.trump], [51, MARK.trump], [47, MARK.trump], [15, MARK.trump], [52, MARK.trump], [53, MARK.trump]]);
const DIM = new Set([4, 9]);
// With two packs, a few cards lie face down so both backs show, each with its twin face up in the other pack
const DOWN = new Set([0, 1, 2, 54 + 3, 54 + 4, 54 + 5]);

async function boot() {
  await loadFont();
  const quality = detectQuality();
  const canvas = document.getElementById('scene');
  const stage = createStage(canvas, quality);
  stage.setLayout(tableLayout());
  const maxAniso = stage.renderer.capabilities.getMaxAnisotropy?.() ?? 4;
  const atlas = new CardAtlas({ size: quality.cardSize, anisotropy: Math.min(8, maxAniso), request: () => stage.request(1) });
  const deck = new DeckView(stage, atlas, quality, COUNT);
  const carpet = buildCarpet(quality);
  const pillows = new Pillows(stage, quality, { places: PLACES, palette: PALETTE, closed: TOP });
  const seatColors = ['#d9a441', '#3f7fbf', '#c0504d', '#5b9a5b', '#8e6bb5'];
  pillows.colour(Object.fromEntries(seatColors.slice(0, PLACES).map((c, k) => [k, c])));
  if (RING_VIEW) {
    ringPillows = pillows;
    stage.setLayout(tableLayout(), 0);
  }
  addLights(stage, quality);
  stage.scene.add(carpet.mesh, pillows.group, deck.mesh);
  let blobs = null, trails = null, sparks = null;
  if (quality.shadows === 0) {
    blobs = new Blobs(stage, { deck, pillows });
    stage.scene.add(blobs.mesh);
  }
  if (quality.trails > 0) {
    trails = new Trails(stage, deck, quality.trails);
    stage.scene.add(trails.mesh);
  }
  if (quality.sparks) {
    sparks = new Sparks(stage);
    stage.scene.add(sparks.mesh);
  }
  const ids = [...Array(COUNT).keys()];
  let order = ids.slice();
  const square = () => {
    order.forEach((i, idx) => deck.set(i, { pos: new Vector3(SPOT.x, pileY(COUNT - 1 - idx), SPOT.z), quat: faceDown(0), layer: deck.backLayer(i), bend: 0, peel: 0, scale: 1, glow: 0, edge: 0, dim: 0, mark: 0, visible: true }));
  };
  square();
  try { await stage.renderer.compileAsync(stage.scene, stage.camera); } catch { /* compiles on first draw */ }
  stage.request(2);
  atlas.fillIdle();

  // Frame times while something moves: dt of frames drawn back to back
  let frames = [];
  let recording = false;
  stage.beforeFrame.add((dt) => { if (recording && dt > 0) frames.push(dt * 1000); });
  const stats = () => {
    const s = frames.slice().sort((a, b) => a - b);
    if (!s.length) return null;
    const avg = s.reduce((a, b) => a + b, 0) / s.length;
    return { frames: s.length, avgMs: +avg.toFixed(2), p95Ms: +s[Math.floor(s.length * 0.95)].toFixed(2), maxMs: +s.at(-1).toFixed(2), fps: +(1000 / avg).toFixed(1) };
  };

  let busy = false, laid = false, flipped = false;
  const rng = () => (Math.random() * 4294967296) >>> 0;
  const fx = {
    trails: (on) => trails?.set(on),
    snap: (at, strength = 1) => { carpet.ripple(at.x, at.z, strength); sparks?.burst(at, Math.round(40 * strength)); },
    sound: () => {},
    glint: (x, strength) => deck.uniforms.uGlint.value.set(x, strength)
  };

  async function toTable() {
    if (!laid) return;
    laid = false;
    await stage.setLayout(tableLayout(), 0.6);
  }

  async function play(show = 'riffle', mode = 'full') {
    if (busy) return null;
    busy = true;
    refresh();
    await toTable();
    frames = [];
    recording = true;
    const t0 = performance.now();
    try {
      order = await shuffleShow(deck, order, { mode, show, rng, quality, stage: stageFrame(stage.home), fx, spot: SPOT });
    } finally {
      recording = false;
      resume(SHUFFLE_GROUP);
      busy = false;
      refresh();
    }
    return { seconds: +((performance.now() - t0) / 1000).toFixed(2), ...stats() };
  }

  async function grid() {
    if (busy) return null;
    busy = true;
    refresh();
    laid = true;
    flipped = false;
    stage.setLayout(gridLayout(), 0.8);
    const moves = order.slice().reverse().map((i, k) => {
      const down = COUNT > 54 && DOWN.has(i);
      deck.set(i, { layer: down ? deck.backLayer(i) : faceOf(i), mark: down ? 0 : MARKS.get(faceOf(i)) ?? 0, dim: DIM.has(faceOf(i)) && !down ? 1 : 0 });
      return deck.move(i, { pos: gridSpot(i), quat: down ? faceDown(0) : faceUp(0), scale: GRID_SCALE }, { duration: 0.45, delay: k * 0.01, lift: 0.05, group: 'grid' });
    });
    await Promise.all(moves);
    busy = false;
    refresh();
  }

  /** Turns the grid over: both backs show (with one pack, every other column takes the red back for the look) */
  async function backs() {
    if (busy || !laid) return;
    busy = true;
    flipped = !flipped;
    await Promise.all(ids.map((i, k) => {
      if (COUNT <= 54) deck.set(i, { back: flipped && (faceOf(i) >> 2) % 2 ? 1 : 0 });
      const showFace = !flipped && !(COUNT > 54 && DOWN.has(i));
      return deck.move(i, { pos: gridSpot(i), quat: showFace ? faceUp(0) : faceDown(0), scale: GRID_SCALE }, { duration: 0.4, delay: (k % 13) * 0.015, lift: 0.03, bendPeak: 0.1, group: 'grid' });
    }));
    busy = false;
    refresh();
  }

  async function gather() {
    if (busy) return;
    await play('riffle', 'off');
  }

  let fourColor = false;
  const setFourColor = (on) => { fourColor = !!on; atlas.setFourColor(fourColor, deck.facesShown()); refresh(); };

  /** Every layer of the atlas drawn large on a 2D canvas, to look at the faces themselves */
  const facesBox = document.getElementById('faces');
  function showFaces(width = 220, layers = [...Array(ATLAS_LAYERS).keys()]) {
    facesBox.textContent = '';
    const h = Math.round(width * 1.4);
    for (const layer of layers) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = h;
      const ctx = c.getContext('2d');
      if (layer >= 54) drawBack(ctx, width, h, layer - 54);
      else drawFace(ctx, layer, width, h, { fourColor });
      facesBox.append(c);
    }
    facesBox.classList.add('shown');
  }

  // --- the panel ---
  const buttons = [];
  const button = (label, onclick, { pressed = null, always = false } = {}) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = onclick;
    b.dataset.always = always ? '1' : '';
    if (pressed) b.dataset.pressed = '1';
    b.pressed = pressed;
    panel.append(b);
    buttons.push(b);
    return b;
  };
  for (const show of SHOWS) button(show, () => play(show));
  button('quick', () => play('riffle', 'quick'));
  button('gather', gather);
  button('grid', grid);
  button('backs', backs);
  button('4-colour', () => setFourColor(!fourColor), { pressed: () => fourColor, always: true });
  button('faces', () => (facesBox.classList.contains('shown') ? facesBox.classList.remove('shown') : showFaces()), { always: true });
  button('skip', () => finish(SHUFFLE_GROUP), { always: true });
  const select = (name, values, current) => {
    const s = document.createElement('select');
    for (const v of values) s.append(new Option(`${name} ${v}`, v, false, String(v) === String(current)));
    s.onchange = () => { params.set(name, s.value); location.search = params.toString(); };
    panel.append(s);
  };
  select('count', [52, 54, 108], COUNT);
  select('places', [0, 1, 2, 3, 4, 5], PLACES);
  select('palette', Object.keys(PALETTES), PALETTE);
  select('quality', ['auto', 'low', 'medium', 'high'], params.get('quality') ?? 'auto');
  facesBox.onclick = () => facesBox.classList.remove('shown');

  function refresh() {
    for (const b of buttons) {
      b.disabled = busy && !b.dataset.always;
      if (b.pressed) b.setAttribute('aria-pressed', String(b.pressed()));
    }
    const r = stage.renderer.info;
    const texMB = (quality.cardSize * Math.round(quality.cardSize * 1.4) * 4 * ATLAS_LAYERS * 4 / 3) / 1048576;
    info.textContent = `${quality.level} (${quality.choice}) · ${quality.seen.renderer || '?'} · ${COUNT} cards · places ${PLACES} · ${PALETTE}`
      + ` · ${r.render.calls} draw calls · card atlas ${quality.cardSize}px ≈ ${texMB.toFixed(1)} MB · pixel ratio ${stage.renderer.getPixelRatio().toFixed(2)}`
      + (frames.length ? ` · last show ${stats().fps} fps (p95 ${stats().p95Ms} ms)` : '');
  }
  stage.onResize.add(refresh);
  setInterval(refresh, 1000);
  refresh();

  attachInput(stage, stage.viewControl, { active: () => !busy, onPress: () => { if (!busy) return false; finish(SHUFFLE_GROUP); return true; }, onTap: () => { if (stage.viewControl.zoomed) stage.viewControl.home(); } });

  window.__sandbox = {
    stage, deck, atlas, quality, pillows, carpet, blobs, trails, sparks, play, grid, backs, gather, showFaces, setFourColor,
    stats, ready: true,
    busy: () => busy,
    state: () => ({ level: quality.level, renderer: quality.seen.renderer, count: COUNT, places: PLACES, palette: PALETTE, calls: stage.renderer.info.render.calls, drawn: [...atlas.drawn].filter(Boolean).length, frames: stage.frames, home: stage.home && { position: stage.home.position.toArray().map((v) => +v.toFixed(3)), pitch: +MathUtils.radToDeg(stage.home.pitch).toFixed(1) } })
  };
}

boot().catch((error) => {
  console.error(error);
  info.textContent = `Failed: ${error?.message ?? error}`;
});
