// npm run lessons: every lesson finished through the interface, as a player would: Pip's buttons pressed, quizzes answered (trying each
// answer until the right one), and moves made by the game's lesson walker (tools/strategies.mjs: lessonMove). PROFILE=phone etc. for
// another screen (laptop, phone, small-phone, phone-landscape, tablet). Along the way:
//   - Pip never covers a card: each thing he says is measured once the bubble has been placed (he's placed again within 0.7 s as cards
//     move), against your hand, the table's cards face up or glowing, and the game's own areas (coach.js's seenCards). It may cover none
//     of any card, or 10% of one where the bubble is compact. A covered card is saved as a screenshot, with its kind and its box.
//   - Only a step that's been measured is pressed: his words and buttons are read together, and a bubble that changed meanwhile waits
//     for the next time round.
//   - Previous, in the first lesson: once Pip has said three things, ‹ back to the first (its words again, headed Earlier, nothing to
//     press), › as many times to now (as it was, its buttons back), and on a keyboard ← and → once each.
// Fails on a page error, a lesson that doesn't finish, a covered card or a Previous that doesn't come back.
import { join } from 'node:path';
import * as lib from './lib.mjs';

const profile = process.env.PROFILE ?? 'laptop';
const only = process.argv.slice(2);
const mod = await lib.gameStrategies();
const server = await lib.serveDist();
const browser = await lib.launchBrowser({ headed: !!process.env.HEADED });
const game = await lib.openGame(browser, server.url, { profile, settings: { speed: 'fast', shuffle: 'quick', ...(mod.SETTINGS ?? {}) } });
const dir = join(lib.RECORDINGS, `lessons-${profile}-${lib.stamp()}`);
const results = [];
// Cards: your hand, and the table's face up or glowing (the game's own areas count in Pip's choice, but they're padded boxes round cards
// already here)
const CARD_KINDS = new Set(['mine', 'shown', 'lit']);

/** The card Pip covers most: { share, kind, card, pip } (share 0 when none) */
function covering(pip) {
  const b = pip?.coachRect;
  let worst = { share: 0 };
  if (!b) return worst;
  const round = (r) => [r.x, r.y, r.w, r.h].map(Math.round);
  for (const t of pip.cardsOnScreen) {
    if (!CARD_KINDS.has(t.kind)) continue;
    const r = t.rect;
    const w = Math.min(b.x + b.w, r.x + r.w) - Math.max(b.x, r.x), h = Math.min(b.y + b.h, r.y + r.h) - Math.max(b.y, r.y);
    const share = w > 0 && h > 0 ? (w * h) / Math.max(1, r.w * r.h) : 0;
    if (share > worst.share) worst = { share: +share.toFixed(3), kind: t.kind, card: round(r), pip: round(b) };
  }
  return worst;
}

/** Pip's words alone (no header, no buttons) */
const words = () => game.page.evaluate(() => [...document.querySelectorAll('[data-coach]:not([hidden]) p')].map((p) => p.textContent).join(' '));

/** ‹ back to Pip's first words and › forward to now, then ← → once each on a keyboard: { ok, why } */
async function previous(first) {
  const before = await lib.state(game);
  const now = await words();
  const n = before.coach.page;
  const press = async (sel) => {
    // A compact bubble with nothing to press but ‹ folds its row away: More opens it
    if (!(await game.page.locator(sel).first().isVisible())) await lib.press(game, '[data-coach]:not([hidden]) [data-coach-more]').catch(() => {});
    await lib.press(game, sel);
    await game.page.waitForTimeout(120);
  };
  for (let k = 0; k < n; k++) await press('[data-coach]:not([hidden]) [data-coach-prev]');
  const back = await lib.state(game);
  const backWords = await words();
  await lib.screenshot(game, join(dir, 'previous.png'));
  if (!back.coach?.earlier || back.coach.buttons.length || backWords !== first) return { ok: false, why: `back to the first: ${JSON.stringify({ earlier: back.coach?.earlier, buttons: back.coach?.buttons, words: backWords.slice(0, 60), first: first.slice(0, 60) })}` };
  for (let k = 0; k < n; k++) await press('[data-coach]:not([hidden]) [data-coach-next]');
  const fwd = await lib.state(game);
  if (fwd.coach?.earlier || !fwd.coach?.buttons.length || (await words()) !== now) return { ok: false, why: 'forward again: not as it was' };
  if (!game.touch) {
    await game.page.keyboard.press('ArrowLeft');
    await game.page.waitForTimeout(120);
    const left = await lib.state(game);
    await game.page.keyboard.press('ArrowRight');
    await game.page.waitForTimeout(120);
    const right = await lib.state(game);
    if (!left.coach?.earlier || left.coach.page !== n - 1) return { ok: false, why: '← didn’t page back' };
    if (right.coach?.earlier || !right.coach?.buttons.length) return { ok: false, why: '→ didn’t come back' };
  }
  return { ok: true, pages: n };
}

await lib.press(game, '[data-go="learn"]');
await lib.until(game, (s) => s.screen === 'learn');
let ids = await game.page.$$eval('[data-lesson]', (els) => els.map((e) => e.dataset.lesson));
const firstId = ids[0];
if (only.length) ids = ids.filter((id) => only.includes(id));
for (const id of ids) {
  const started = Date.now();
  const errors = game.errors.length;
  let ok = false, why = '';
  const tried = new Map();
  const covers = [];
  const foldWhy = [];
  let measured = null, steps = 0, folds = 0, opened = false, worst = 0, first = null, prev = id === firstId ? null : { skipped: true };
  try {
    if ((await lib.state(game)).screen !== 'learn') { await lib.press(game, '[data-go="learn"]').catch(() => {}); await lib.until(game, (s) => s.screen === 'learn'); }
    await lib.press(game, `[data-lesson="${id}"]`);
    for (;;) {
      if (Date.now() - started > 240000) throw new Error('took over 4 minutes');
      const s = await lib.state(game);
      if (game.errors.length > errors) throw new Error(`page error: ${game.errors[errors]}`);
      if (s.coach && /Lesson done/.test(s.coach.text)) { ok = true; await lib.press(game, '[data-coach-btn="0"]'); break; }
      if (s.screen === 'learn' && Date.now() - started > 3000) throw new Error('back at the lessons without finishing');
      if (s.result) { await lib.press(game, '[data-next]'); continue; }
      // Folded by Pip (even compact would cover a card): counted, then opened as you would, and that step isn't measured
      if (s.coachTab && !s.coach) {
        folds++;
        if (folds <= 2) {
          await lib.screenshot(game, join(dir, `${id}-folded-${folds}.png`));
          foldWhy.push({ text: (await game.page.evaluate(() => window.__game.state().coach)) ?? null, spots: await game.page.evaluate(() => window.__game.pipSpots()) });
        }
        opened = true;
        await lib.press(game, '[data-coach-tab]');
        await game.page.waitForTimeout(150);
        continue;
      }
      // Each thing Pip says is measured once he's had time to find his spot
      if (s.coach && s.coach.text !== measured) {
        await game.page.waitForTimeout(800);
        const [again, pip] = await Promise.all([lib.state(game), game.page.evaluate(() => window.__game.pip())]);
        if (again.coach?.text !== s.coach.text) continue;
        measured = s.coach.text;
        if (!opened && pip?.coachRect) {
          steps++;
          const limit = (p) => (p.compact ? 0.1 : 0.005);
          let c = covering(pip);
          // The table moved under him (a deal starting): he has his 0.7 s to move off, then it counts
          if (c.share > limit(pip)) {
            await game.page.waitForTimeout(800);
            const [later, pip2] = await Promise.all([lib.state(game), game.page.evaluate(() => window.__game.pip())]);
            if (later.coach?.text === s.coach.text && pip2?.coachRect) { c = covering(pip2); if (c.share > limit(pip2)) { c.compact = pip2.compact; await lib.screenshot(game, join(dir, `${id}-covered-${covers.length + 1}.png`)); } }
            else c = { share: 0 };
            if (c.share > limit(pip2 ?? pip)) covers.push({ text: (await words()).slice(0, 70), ...c });
          }
          worst = Math.max(worst, c.share);
        }
        opened = false;
        if (!first && again.coach.history === 1) first = await words();
        continue;
      }
      if (s.coach?.buttons?.length) {
        if (!prev && first && s.coach.history >= 3 && !s.coach.earlier && !(await game.page.$('[data-answer]'))) {
          prev = await previous(first);
          measured = (await lib.state(game)).coach?.text ?? measured;
          continue;
        }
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
  if (ok && covers.length) { ok = false; why = `Pip covers a card at ${covers.length} step(s): ${JSON.stringify(covers[0])}`; }
  if (ok && id === firstId && !prev?.ok) { ok = false; why = `Previous: ${prev?.why ?? 'never checked (fewer than three bubbles?)'}`; }
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  results.push({ id, ok, seconds, why, steps, folds, foldWhy, worstCover: +worst.toFixed(3), covers: covers.slice(0, 5), previous: prev });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} (${seconds} s, ${steps} steps measured${folds ? `, folded ${folds}` : ''}${id === firstId && prev?.ok ? ', Previous ok' : ''})${why ? `: ${why}` : ''}`);
}
await game.context.close();
await browser.close();
await server.close();
lib.writeJson(join(dir, 'lessons.json'), { profile, results, errors: game.errors });
if (game.errors.length) console.log('page errors:', game.errors.slice(0, 5).join('\n'));
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} lessons finished on ${profile}. ${dir}`);
if (failed || game.errors.length) process.exitCode = 1;
