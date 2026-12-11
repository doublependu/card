// How each play strategy acts through the interface (shared/tools/play/run.mjs drives them; balance.mjs runs the same choices headless
// from policies.mjs). The page's visible() gives your seat's view when it's your turn; a move is its button (or, now and then, its key,
// or a tap on your cards to hit).
import { POLICIES } from './policies.mjs';

export const SETTINGS = { rules: { robots: Number(process.env.ROBOTS ?? 2) } };

/** The room runs (npm run mp): hands are short, so the defaults do */
export const MP = { rules: {} };

/** A hand is over when Deal is offered (Blackjack has no result card between hands) */
export const handOver = (s) => (s.buttons?.some((b) => b.id === 'deal') ? `points ${s.game?.points ?? '?'} after ${s.game?.hands ?? '?'} hands` : null);
export const nextHand = (game, lib) => lib.press(game, '[data-act="deal"]');

/** For viewports.mjs: the deal is down (no hand of yours to wait for: every card lies on the felt) */
export const dealt = (s) => s.game?.phase === 'play' || s.game?.phase === 'result';

/**
 * Blackjack's own viewport checks: every card on the felt and every chip on screen; no plate, button or Pip's bubble over a card
 * (a plate may touch its own seat's cards' edge: a few px)
 */
export function viewportProblems(game, s) {
  const out = [];
  const g = s.game;
  if (!g?.cards) return out;
  const { w, h } = s.viewport;
  const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const box = (c) => ({ x: c.x - c.w / 2, y: c.y - c.h / 2, w: c.w, h: c.h });
  // A card on its way from the shoe passes the dealer's plate: only cards that have landed count
  for (const c of g.cards) {
    if (c.moving) continue;
    const r = box(c);
    if (r.x < -2 || r.y < -2 || r.x + r.w > w + 2 || r.y + r.h > h + 2) out.push(`card ${c.c} (seat ${c.seat}) off screen`);
    for (const p of s.plates) if (inter(r, p.rect) > 0.08 * r.w * r.h) out.push(`plate ${p.seat} covers card ${c.c} (seat ${c.seat})`);
    for (const b of s.buttons) if (inter(r, b.rect) > 0.02 * r.w * r.h) out.push(`button ${b.id} covers card ${c.c} (seat ${c.seat})`);
    if (s.coach && inter(r, s.coach.rect) > 0.02 * r.w * r.h) out.push(`Pip covers card ${c.c} (seat ${c.seat})`);
  }
  for (const c of g.chips ?? []) if (c.x < -2 || c.y < -2 || c.x + c.w > w + 2 || c.y + c.h > h + 2) out.push(`chip "${c.text}" off screen`);
  return [...new Set(out)];
}

const KEYS = { hit: 'h', stand: 's', double: 'd', split: 'p', surrender: 'r' };
const buttonFor = (m) => (m.type === 'insurance' ? (m.take ? 'insurance' : 'no-insurance') : m.type);

async function perform(game, s, move, lib, rng = null) {
  if (!move) return null;
  const r = rng ? rng() : 1;
  if (r < 0.2 && move.type !== 'insurance') await game.page.keyboard.press(KEYS[move.type]);
  else if (r < 0.3 && move.type === 'hit' && s.game.handRect) await lib.tapAt(game, s.game.handRect.x, s.game.handRect.y);
  else await lib.press(game, `[data-act="${buttonFor(move)}"]`);
  return move;
}

const choose = (policy, s) => policy(s.game.view);

export const STRATEGIES = {
  novice: (game, s, rng, lib) => perform(game, s, choose(POLICIES.novice, s), lib),
  solid: (game, s, rng, lib) => perform(game, s, choose(POLICIES.solid, s), lib, rng),
  /** A random legal move, by button, key or a tap on the cards; taps on the table and the dealer's cards between: nothing may break */
  async clicker(game, s, rng, lib) {
    const g = s.game;
    if (rng() < 0.25) {
      const vp = s.viewport ?? { w: 800, h: 600 };
      await lib.tapAt(game, Math.round(vp.w * (0.1 + 0.8 * rng())), Math.round(vp.h * (0.15 + 0.6 * rng()))).catch(() => {});
      return { tapped: true };
    }
    return perform(game, s, g.legal[Math.floor(rng() * g.legal.length)], lib, rng);
  },
  /** Asks Pip for a hint each turn and plays the chart, as the hint says */
  async learner(game, s, rng, lib) {
    await lib.press(game, '[data-hint]').catch(() => {});
    await game.page.waitForTimeout(150);
    return perform(game, s, choose(POLICIES.learner, s), lib);
  }
};

/** In a lesson: the chart's play (what Pip asks for); if Pip refuses it, the others in turn */
export async function lessonMove(game, s, lib) {
  const legal = s.game.legal;
  if (!legal?.length) return;
  const tried = (lessonMove.tried ??= new Map());
  const key = JSON.stringify([s.game.spots?.[s.game.me]?.hands?.map((h) => h.cards), s.game.rulesPhase, s.game.log?.length]);
  const k = tried.get(key) ?? 0;
  tried.set(key, k + 1);
  const first = choose(POLICIES.learner, s);
  const order = [first, ...legal.filter((m) => !(m.type === first.type && m.take === first.take))];
  await perform(game, s, order[k % order.length], lib);
}
