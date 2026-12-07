// npm run lessons: every lesson finished through the interface, as a player would: Pip's buttons pressed, quizzes answered (trying each
// answer until the right one), and moves made by the game's lesson walker (tools/strategies.mjs: lessonMove). Fails on a page error or a
// lesson that doesn't finish.
import { join } from 'node:path';
import * as lib from './lib.mjs';

const profile = process.env.PROFILE ?? 'laptop';
const mod = await lib.gameStrategies();
const server = await lib.serveDist();
const browser = await lib.launchBrowser({ headed: !!process.env.HEADED });
const game = await lib.openGame(browser, server.url, { profile, settings: { speed: 'fast', shuffle: 'quick', ...(mod.SETTINGS ?? {}) } });
const dir = join(lib.RECORDINGS, `lessons-${profile}-${lib.stamp()}`);
const results = [];
await lib.press(game, '[data-go="learn"]');
await lib.until(game, (s) => s.screen === 'learn');
const ids = await game.page.$$eval('[data-lesson]', (els) => els.map((e) => e.dataset.lesson));
for (const id of ids) {
  const started = Date.now();
  let ok = false, why = '';
  const tried = new Map();
  try {
    if ((await lib.state(game)).screen !== 'learn') { await lib.press(game, '[data-go="learn"]').catch(() => {}); await lib.until(game, (s) => s.screen === 'learn'); }
    await lib.press(game, `[data-lesson="${id}"]`);
    for (;;) {
      if (Date.now() - started > 180000) throw new Error('took over 3 minutes');
      const s = await lib.state(game);
      if (s.coach && /Lesson done/.test(s.coach.text)) { ok = true; await lib.press(game, '[data-coach-btn="0"]'); break; }
      if (s.screen === 'learn' && Date.now() - started > 3000) throw new Error('back at the lessons without finishing');
      if (s.result) { await lib.press(game, '[data-next]'); continue; }
      if (s.coachMini) { await lib.press(game, '[data-coach-mini]'); continue; }
      if (s.coach?.buttons?.length) {
        const answers = await game.page.$$('[data-answer]');
        if (answers.length) {
          const k = tried.get(s.coach.text) ?? 0;
          tried.set(s.coach.text, k + 1);
          await lib.press(game, `[data-answer="${k % answers.length}"]`);
        } else await lib.press(game, '[data-coach] .row button:last-child');
        await game.page.waitForTimeout(120);
        continue;
      }
      if (s.game?.myTurn || (mod.lessonTurn && mod.lessonTurn(s))) {
        await mod.lessonMove(game, s, lib);
        await game.page.waitForTimeout(150);
        continue;
      }
      await game.page.waitForTimeout(150);
    }
  } catch (error) {
    why = error.message.slice(0, 300);
    await lib.screenshot(game, join(dir, `${id}-failed.png`));
    await game.page.keyboard.press('Escape').catch(() => {});
    await lib.press(game, '[data-go="leave"]').catch(() => {});
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  results.push({ id, ok, seconds, why });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} (${seconds} s)${why ? `: ${why}` : ''}`);
}
await game.context.close();
await browser.close();
await server.close();
lib.writeJson(join(dir, 'lessons.json'), { results, errors: game.errors });
if (game.errors.length) console.log('page errors:', game.errors.slice(0, 5).join('\n'));
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} lessons finished`);
if (failed || game.errors.length) process.exitCode = 1;
