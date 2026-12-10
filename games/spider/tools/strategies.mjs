// The browser play strategies for npm run play, the lesson walker for npm run lessons, and the checks viewports runs. Each reads only what
// the hook shows (the face-up cards, how many cards each column hides, how many the stock holds, the legal moves a player could work
// out) and acts through the real interface: taps and drags on the cards (mouse, or touch on a touch profile), the stock and the buttons.
import { POLICIES, GIVE_UP, seenFromHook } from './policies.mjs';

/** The suit mode and deals for a run: SUITS=2 DEALS=winnable npm run play -- solid normal 2 */
export const SETTINGS = { rules: { suits: Number(process.env.SUITS ?? 1), deals: process.env.DEALS ?? 'random' } };

/** Spider's menu has Play first; the deal is down when the game asks for a move */
export const start = (game, lib) => lib.press(game, '[data-go="play"]');
export const myTurn = (s) => !!s.game?.myTurn;
export const dealt = (s) => s.game?.phase === 'play' && !!s.game?.myTurn;

const same = (a, b) => a.type === b.type && (a.src ?? null) === (b.src ?? null) && (a.dst ?? null) === (b.dst ?? null) && (a.at ?? null) === (b.at ?? null);

/** Where to press to take hold of a move's cards: the first card's visible strip */
function sourcePoint(g, m) {
  const col = g.cols[Number(m.src.slice(1))];
  return col.cards[m.at - col.down];
}

/** Where to let go: on the column's last card, or its empty place */
function destPoint(g, m) {
  const col = g.cols[Number(m.dst.slice(1))];
  return col.cards[col.cards.length - 1] ?? col.slot;
}

/** A drag, with the mouse or a finger */
async function drag(game, from, to) {
  const steps = 8;
  if (game.touch) {
    const send = (type, x, y) => game.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    await send('touchStart', from.x, from.y);
    for (let k = 1; k <= steps; k++) await send('touchMove', from.x + ((to.x - from.x) * k) / steps, from.y + ((to.y - from.y) * k) / steps);
    // A finger stops on the place before it lifts: lifted mid-flight, Chrome reads a fling and swallows the next tap (on Hint, say)
    await game.page.waitForTimeout(120);
    await send('touchMove', to.x, to.y);
    await send('touchEnd');
  } else {
    await game.page.mouse.move(from.x, from.y);
    await game.page.mouse.down();
    await game.page.mouse.move(to.x, to.y, { steps });
    await game.page.mouse.up();
  }
}

/** Carries out a move as a player would: the stock tapped (or D) to deal, a card tapped when a tap sends it there, else dragged */
async function perform(game, s, m, lib, rng = Math.random) {
  const g = s.game;
  if (m.type === 'deal') {
    if (rng() < 0.15 && !game.touch) await game.page.keyboard.press('d');
    else await lib.tapAt(game, g.stock.rect.x, g.stock.rect.y);
    return m;
  }
  const from = sourcePoint(g, m);
  const tapGoes = g.taps[`${m.src}:${m.at}`] === m.dst;
  if (tapGoes && rng() < 0.6) await lib.tapAt(game, from.x, from.y);
  else await drag(game, from, destPoint(g, m));
  return m;
}

/** Policies keep a little memory per game */
const memories = new Map();
const memoryFor = (g) => {
  const key = `${g.deal}:${g.games}`;
  if (!memories.has(key)) memories.set(key, {});
  return memories.get(key);
};

/** A policy's move, matched to the hook's legal list; giving up presses New deal */
async function playPolicy(name, game, s, rng, lib) {
  const g = s.game;
  let m;
  try { m = POLICIES[name](seenFromHook(g), memoryFor(g)); } catch (error) { m = null; console.log(`${name}: ${error.message}`); }
  if (!m || m === GIVE_UP || m.type === 'giveup') {
    await lib.act(game, 'new');
    return { giveUp: true };
  }
  const legal = g.legal.find((x) => same(x, m)) ?? g.legal[0];
  return perform(game, s, legal, lib, rng);
}

export const STRATEGIES = {
  novice: (game, s, rng, lib) => playPolicy('novice', game, s, rng, lib),
  solid: (game, s, rng, lib) => playPolicy('solid', game, s, rng, lib),
  /** Taps and drags at random, legal or not (mixed runs too), presses Undo and Hint now and then, and gives up after a while */
  async clicker(game, s, rng, lib) {
    const g = s.game;
    const mem = memoryFor(g);
    mem.actions = (mem.actions ?? 0) + 1;
    if (mem.actions > 45) { await lib.act(game, 'new'); return { giveUp: true }; }
    const cards = g.cols.flatMap((col) => col.cards);
    const r = rng();
    if (r < 0.08 && s.buttons.some((b) => b.id === 'undo' && !b.disabled)) { await lib.act(game, 'undo'); return { undo: true }; }
    if (r < 0.12) { await lib.act(game, 'hint'); return { hint: true }; }
    if (r < 0.16) { await lib.tapAt(game, g.stock.rect.x, g.stock.rect.y); return { stock: true }; }
    if (r < 0.45 && cards.length) {
      const c = cards[Math.floor(rng() * cards.length)];
      await lib.tapAt(game, c.x, c.y);
      return { tapped: c.c };
    }
    if (r < 0.6 && cards.length) {
      // A drag to somewhere at random: usually nowhere legal (or a mixed run that can't lift), so the cards go back
      const c = cards[Math.floor(rng() * cards.length)];
      const to = g.cols[Math.floor(rng() * 10)].slot;
      await drag(game, c, { x: to.x, y: to.y + rng() * 120 });
      return { dragged: c.c };
    }
    const legal = g.legal;
    if (!legal.length) { await lib.act(game, 'new'); return { giveUp: true }; }
    return perform(game, s, legal[Math.floor(rng() * legal.length)], lib, rng);
  },
  /** Asks for a hint each move and does what it says */
  async learner(game, s, rng, lib) {
    await lib.act(game, 'hint');
    const after = await lib.until(game, (x) => !x.game?.myTurn || x.game?.hint || x.coach?.text?.includes('Nothing helps'), { timeout: 20000 }).catch(() => null);
    const hint = after?.game?.hint;
    if (!hint) { await lib.act(game, 'new'); return { giveUp: true }; }
    const fresh = await lib.state(game);
    if (!fresh.game?.myTurn) return { waited: true };
    const m = fresh.game.legal.find((x) => same(x, hint)) ?? hint;
    return perform(game, fresh, m, lib, rng);
  }
};

/** In a lesson: the move Pip is asking for (the hook lists which moves would do), or else each legal move in turn */
export async function lessonMove(game, s, lib) {
  const g = s.game;
  if (g.want?.length) return perform(game, s, g.want[0], lib);
  const legal = g.legal;
  if (!legal?.length) return;
  const tried = (lessonMove.tried ??= new Map());
  const key = JSON.stringify([g.cols.map((c) => c.cards.length), g.stock.count]);
  const k = tried.get(key) ?? 0;
  tried.set(key, k + 1);
  await perform(game, s, legal[k % legal.length], lib);
}

const inside = (r, w, h) => r.x - r.w / 2 >= -1 && r.y - r.h / 2 >= -1 && r.x + r.w / 2 <= w + 1 && r.y + r.h / 2 <= h + 1;
const overlaps = (a, b) => a.x - a.w / 2 < b.x + b.w && b.x < a.x + a.w / 2 && a.y - a.h / 2 < b.y + b.h && b.y < a.y + a.h / 2;

/**
 * Spider's own viewport checks: every column (each face-up card, and each empty place) and the stock on screen; the cards' index at
 * least 12 px tall (the jumbo index, or on a screen too small for it the big index); and no card under a button, the score line or the
 * version tag.
 */
export function viewportProblems(game, s) {
  const g = s.game;
  if (!g?.cols) return [];
  const { w, h } = s.viewport;
  const out = [];
  const cards = [];
  g.cols.forEach((col, i) => {
    if (!inside(col.slot, w, h)) out.push(`column ${i + 1}'s place is off screen`);
    col.cards.forEach((c, k) => {
      // The hook's rectangle is the visible strip for a covered card, the whole card for the last
      const r = k < col.cards.length - 1 ? { ...c, y: c.y, h: c.strip } : c;
      if (!inside(r, w, h)) out.push(`column ${i + 1}: a card is off screen (${Math.round(c.x)}, ${Math.round(c.y)})`);
      cards.push(r);
    });
  });
  if (!inside(g.stock.rect, w, h)) out.push('the stock is off screen');
  cards.push(g.stock.rect);
  // The index's height: the size the faces draw it at for a card this tall on screen
  const index = g.cols[0].slot.h * (g.layout.bigIndex ? 0.3 : 0.21);
  if (index < 12) out.push(`card index ${index.toFixed(1)} px (< 12)${g.layout.bigIndex ? ' with the big index' : ''}`);
  // A covered face-up card must show its index: the strip at least 60% of the index's height
  const strips = g.cols.flatMap((col) => col.cards.slice(0, -1).map((c) => c.strip));
  const least = Math.min(...strips, Infinity);
  if (least < index * 0.6) out.push(`a covered card shows ${least} px of itself, less than its index`);
  const covers = [
    ...s.buttons.map((b) => [`button ${b.id}`, b.rect]),
    ...s.cornerRects.map((r) => ['a corner button', r]),
    ...(g.hud ? [['the score line', { x: g.hud.x - g.hud.w / 2, y: g.hud.y - g.hud.h / 2, w: g.hud.w, h: g.hud.h }]] : []),
    ['the version tag', s.versionRect]
  ];
  for (const [what, r] of covers) {
    const hit = cards.find((c) => overlaps(c, r));
    if (hit) out.push(`${what} covers a card at (${Math.round(hit.x)}, ${Math.round(hit.y)})`);
  }
  return out;
}
