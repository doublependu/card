// npm run viewports: small phone to ultrawide, both orientations, turning the phone mid-hand. At each: the canvas fills the screen; every
// button is on screen; your hand's corner indices are at least 12 px tall and each card shows a strip at least 28 px wide on touch
// (18 with a mouse); Pip's bubble covers no card; nothing covers the version tag. Screenshots go to recordings/<game>/viewports-<date>/.
import { join } from 'node:path';
import * as lib from './lib.mjs';

const PROFILES = (process.env.PROFILES ?? 'small-phone,phone,phone-landscape,small-landscape,tablet,tablet-landscape,laptop,desktop,ultrawide').split(',');
const mod = await lib.gameStrategies();
const server = await lib.serveDist();
const browser = await lib.launchBrowser();
const dir = join(lib.RECORDINGS, `viewports-${lib.stamp()}`);
const problems = [];
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

async function check(game, label) {
  const s = await lib.state(game);
  const { w, h } = s.viewport;
  const vp = game.page.viewportSize();
  const bad = (m) => problems.push(`${label}: ${m}`);
  if (Math.abs(w - vp.width) > 2 || Math.abs(h - vp.height) > 2) bad(`canvas ${w}×${h} for a ${vp.width}×${vp.height} screen`);
  for (const b of s.buttons) if (b.rect.x < -1 || b.rect.y < -1 || b.rect.x + b.rect.w > w + 1 || b.rect.y + b.rect.h > h + 1) bad(`button ${b.id} off screen`);
  if (s.hand?.cards?.length) {
    if (s.hand.indexPx < 12) bad(`index ${s.hand.indexPx} px (< 12) with ${s.hand.cards.length} cards (${s.hand.mode})`);
    if (s.hand.cards.length > 1 && s.hand.strip < s.hand.minStrip - 0.5) bad(`strip ${s.hand.strip} px (< ${s.hand.minStrip}) with ${s.hand.cards.length} cards (${s.hand.mode})`);
  }
  const v = s.versionRect;
  for (const p of s.plates) if (overlap(v, p.rect)) bad(`plate ${p.seat} covers the version`);
  for (const r of s.cornerRects) if (overlap(v, r)) bad('a corner button covers the version');
  if (s.coach && s.hand?.cards) {
    for (const c of s.hand.cards) {
      const r = { x: c.x - c.w / 2, y: c.y - c.h / 2, w: c.w, h: c.h };
      if (overlap(s.coach.rect, r)) { bad('Pip covers a card in your hand'); break; }
    }
  }
  // The game's own checks (Solitaire: every column on screen), as a list of problems
  for (const m of (mod.viewportProblems ? await mod.viewportProblems(game, s, lib) : [])) bad(m);
  await lib.screenshot(game, join(dir, `${label}.png`));
  return s;
}

for (const profile of PROFILES) {
  const game = await lib.openGame(browser, server.url, { profile, settings: { speed: 'fast', shuffle: 'off', hints: true, ...(mod.SETTINGS ?? {}) } });
  try {
    await check(game, `${profile}-menu`);
    await (mod.start ?? ((g) => lib.press(g, '[data-go="play"]')))(game, lib);
    // A game without a hand in play (Solitaire) says when its deal is down with dealt(s)
    await lib.until(game, (s) => (mod.dealt ? mod.dealt(s) : (s.hand?.cards?.length ?? 0) > 0), { timeout: 60000 });
    await game.page.waitForTimeout(900);
    await check(game, `${profile}-hand`);
    // Turn the phone (or the window) mid-hand
    const vp = game.page.viewportSize();
    await game.page.setViewportSize({ width: vp.height, height: vp.width });
    await game.page.waitForTimeout(900);
    await check(game, `${profile}-turned`);
    await game.page.setViewportSize(vp);
    await game.page.waitForTimeout(700);
    await check(game, `${profile}-back`);
  } catch (error) {
    problems.push(`${profile}: ${error.message.slice(0, 300)}`);
  }
  if (game.errors.length) problems.push(`${profile}: page errors: ${game.errors.slice(0, 3).join(' | ')}`);
  await game.context.close();
}
await browser.close();
await server.close();
lib.writeJson(join(dir, 'viewports.json'), { problems });
for (const p of problems) console.log(`problem: ${p}`);
console.log(`${PROFILES.length} profiles, ${problems.length} problems. Screenshots: ${dir}`);
if (problems.length) process.exitCode = 1;
