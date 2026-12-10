// node shared/tools/crossings.mjs <show> <count> <start: squared | tricks | climbing> [mode]: one shuffle show on a stand-in deck, checked
// every frame for cards passing through each other (tests/crossings.mjs), with the first few examples. For working on a show.
let fakeMs = 1000;
performance.now = () => fakeMs;
const { tick, finish, resume } = await import('../src/render/anim.js');
const { shuffleShow, SHOWS, SHUFFLE_GROUP } = await import('../src/cards/shuffle.js');
const { stageFrame } = await import('../src/cards/choreo.js');
const { FELT_Y } = await import('../src/table/layout.js');
const { CrossingWatch, squaredPoses, endOfHandPoses, StandInDeck } = await import('../tests/crossings.mjs');
const { Vector3 } = await import('three');
function seededRng(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) { h = Math.imul(h ^ text.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (t ^ (t >>> 14)) >>> 0; };
}
const stage = stageFrame({ position: new Vector3(0, FELT_Y + 1.2, 1.1), target: new Vector3(0, FELT_Y, 0) });
const SPOT = { x: 0.14, z: -0.06 };
async function crossings(options, { count = 52, start = 'squared', skipAt = Infinity } = {}) {
  const { poses, order } = start === 'squared' ? squaredPoses(count, SPOT) : endOfHandPoses(count, { kind: start, spot: SPOT });
  const deck = new StandInDeck(poses);
  const watch = new CrossingWatch({ bendOn: !!options.quality?.bend });
  let done = false;
  const show = shuffleShow(deck, order, { ...options, spot: SPOT, rng: seededRng(options.seed ?? 'show') }).then(() => { done = true; });
  let seconds = 0;
  watch.look(poses, 0);
  while (!done && seconds < 30) {
    await new Promise((r) => setImmediate(r));
    fakeMs += 1000 / 60; seconds += 1 / 60;
    if (seconds >= skipAt) { finish(SHUFFLE_GROUP); skipAt = -1; }
    tick(fakeMs / 1000);
    if (skipAt < 0) watch.prev = new Map();
    watch.look(poses, seconds);
  }
  await show; resume(SHUFFLE_GROUP);
  return { ...watch.report(), seconds };
}
const QUALITY = { bend: true, edgeLight: true };
const [show, count, start, mode, seed = "show"] = process.argv.slice(2);
const t0 = Date.now();
const r = await crossings({ show, mode: mode ?? "full", quality: QUALITY, stage, seed }, { count: +count, start });
console.log(show, count, start, `${r.cuts} cuts, ${r.close} close, ${r.passes} passes; ${r.seconds.toFixed(2)} s show; ${r.frames} frames; ${Date.now()-t0} ms`, r.examples.slice(0,6).join('; '));
