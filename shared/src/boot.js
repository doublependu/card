// Boot: probe the device, build the table, deck and pillows behind the loading screen, compile the materials, and hand over to the menu.
// A game's main.js is one call: boot(game). Everything before play is in one script; the robots and the lessons follow lazily.

// The shared styles first, so a game's own stylesheet (imported after boot by its main.js) overrides them without extra specificity
import './ui/style.css';
import fontUrl from './fonts/overpass-700-subset.woff2?inline';
import { detectQuality, setQualityKeys } from './quality.js';
import { configureSave, loadSave, loadSettings } from './save.js';
import { setCardSize } from './table/layout.js';
import { GAME } from './ui/dom.js';

const bar = document.getElementById('load-bar');
const note = document.getElementById('load-note');
const progress = (share, text) => {
  if (bar) bar.style.width = `${Math.round(share * 100)}%`;
  if (text && note) note.textContent = text;
};

const params = new URLSearchParams(location.search);
export const TEST = params.has('test');
export const VERSION = import.meta.env?.VITE_APP_VERSION ?? 'dev';

async function loadFont() {
  try {
    const face = new FontFace('CardFont', `url(${fontUrl}) format("woff2")`, { weight: '700' });
    document.fonts.add(face);
    await face.load();
  } catch { /* Canvas falls back to the system font */ }
}

function fail(message) {
  progress(1, '');
  const card = document.querySelector('#loading .card');
  const p = document.createElement('p');
  p.className = 'fail';
  p.textContent = message;
  card?.insertBefore(p, card.querySelector('.links'));
  window.__game = { state: () => ({ screen: 'failed', message }) };
}

/** Starts a game: `game` is its definition (see shared/API.md) */
export async function boot(game) {
  const started = performance.now();
  try {
    if (__SINGLE__ || location.protocol === 'file:') {
      for (const a of document.querySelectorAll('[data-download]')) a.remove();
    }
    progress(0.12, 'Checking your device…');
    setQualityKeys(GAME.id);
    configureSave({ id: GAME.id, settings: game.settings ?? {}, rules: game.ruleDefaults ?? {}, stats: game.stats ?? {} });
    setCardSize(game.cardSize ?? 'bridge');
    const quality = detectQuality();
    if (!quality.seen.webgl2) {
      fail('This browser can’t draw the table: it needs WebGL 2, which every browser from the last few years has. Try updating it, or turning on hardware acceleration.');
      return;
    }
    const fontReady = loadFont();
    loadSave();
    loadSettings();
    progress(0.25, 'Setting the table…');
    const { startApp } = await import('./app.js');
    await fontReady;
    await startApp(game, { quality, progress, started, test: TEST, version: VERSION });
  } catch (error) {
    console.error(error);
    fail(`Something went wrong while loading: ${error?.message ?? error}`);
  }
}
