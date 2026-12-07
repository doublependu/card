// Graphics levels: each game keeps its own choice under its own keys (setQualityKeys), the module loads in Node without a DOM, and the
// frame watcher steps the resolution down from slow frames, further at once when far over budget, and never up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FrameWatcher, LEVELS, LEVEL_ORDER, pickLevel, setQualityKeys, qualityKeys, saveChoice } from '../src/quality.js';

const memory = (entries = {}) => {
  const m = new Map(Object.entries(entries));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};
const DEVICE = { webgl2: true, cores: 8, memory: 8, coarse: false, saveData: false, pixels: 2e6, renderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620)' };
const watcher = (level, scales, storage = memory()) => new FrameWatcher({ ...LEVELS[level], choice: 'auto', level, guess: level, pixelScale: 1 }, { storage, onPixelScale: (s) => scales.push(s) });
const run = (w, dt, seconds) => { for (let t = 0; t < seconds; t += dt) w.update(dt); };

test('every level keeps a card size and drops the close-ups', () => {
  for (const level of LEVEL_ORDER) {
    assert.ok(LEVELS[level].cardSize >= 128, level);
    assert.equal('closeMax' in LEVELS[level], false, `${level} has no close-up size`);
  }
});

test('the keys are per game: card-* by default, <prefix>-* once set', () => {
  setQualityKeys();
  assert.deepEqual(qualityKeys(), { choice: 'card-quality', auto: 'card-quality-auto', offered: 'card-quality-offered' });
  setQualityKeys('guandan');
  assert.deepEqual(qualityKeys(), { choice: 'guandan-quality', auto: 'guandan-quality-auto', offered: 'guandan-quality-offered' });
  // Another game's choice is not this one's
  const storage = memory({ 'bridge-quality': 'high', 'card-quality': 'high' });
  assert.equal(pickLevel(DEVICE, { storage }).choice, 'auto');
  storage.setItem('guandan-quality', 'low');
  assert.deepEqual(pickLevel(DEVICE, { storage }), { choice: 'low', level: 'low', pixelScale: 1 });
  // A URL choice wins for this load only
  assert.equal(pickLevel(DEVICE, { storage, search: '?quality=high' }).level, 'high');
  // Saving a choice writes this game's key and forgets what Auto learned
  storage.setItem('guandan-quality-auto', '{"guess":"medium","level":"low","pixelScale":1}');
  saveChoice('medium', storage);
  assert.equal(storage.getItem('guandan-quality'), 'medium');
  assert.equal(storage.getItem('guandan-quality-auto'), null);
  assert.equal(storage.getItem('bridge-quality'), 'high');
  setQualityKeys();
});

test('Auto remembers what it learned under the game\'s key', () => {
  setQualityKeys('shengji');
  const storage = memory();
  const scales = [];
  const w = watcher('medium', scales, storage);
  run(w, 1 / 26, 3);
  const learned = JSON.parse(storage.getItem('shengji-quality-auto'));
  assert.equal(learned.level, 'medium');
  assert.ok(Math.abs(learned.pixelScale - 0.85) < 1e-9);
  assert.equal(storage.getItem('card-quality-auto'), null);
  // The next load picks it up, while the device's guess is the same
  const guess = pickLevel(DEVICE, { storage }).guess;
  storage.setItem('shengji-quality-auto', JSON.stringify({ guess, level: 'low', pixelScale: 0.7 }));
  assert.deepEqual(pickLevel(DEVICE, { storage }), { choice: 'auto', level: 'low', guess, pixelScale: 0.7 });
  setQualityKeys();
});

test('the offer to go up is remembered under the game\'s key', () => {
  setQualityKeys('doudizhu');
  const storage = memory();
  const offers = [];
  const w = new FrameWatcher({ ...LEVELS.low, choice: 'auto', level: 'low', guess: 'low', pixelScale: 1 }, { storage, onPixelScale: () => {}, onOffer: (l) => offers.push(l) });
  run(w, 1 / 120, 45);
  assert.deepEqual(offers, ['medium']);
  w.offerSeen();
  assert.equal(storage.getItem('doudizhu-quality-offered'), 'medium');
  setQualityKeys();
});

test('a fast device keeps its resolution', () => {
  const scales = [];
  run(watcher('medium', scales), 1 / 60, 30);
  assert.deepEqual(scales, []);
});

test('a little over budget steps down 15%', () => {
  const scales = [];
  run(watcher('medium', scales), 1 / 26, 3);
  assert.equal(scales.length, 1);
  assert.ok(Math.abs(scales[0] - 0.85) < 1e-9);
});

test('far over budget (10 fps) goes most of the way at once, then settles at the floor', () => {
  const scales = [];
  const w = watcher('low', scales);
  run(w, 0.1, 3);
  assert.equal(scales.length, 1);
  assert.ok(scales[0] < 0.65 && scales[0] >= 0.6, `${scales[0]}`);
  run(w, 0.1, 20);
  assert.ok(scales.at(-1) >= 0.6);
  assert.equal(w.level, 'low');
  assert.ok(w.settled);
});
