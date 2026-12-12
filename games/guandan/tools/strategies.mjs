// The browser play strategies for npm run play, and the lesson walker for npm run lessons. Each reads only what the hook shows (your hand,
// the play to beat, the legal moves a player could work out, the tribute) and acts through the real interface: taps (and double taps and
// swipes) on your cards, and the Play, Pass, Hint, Group and Give buttons, and the chooser when your wilds make more than one play.
import { POLICIES } from './policies.mjs';
import { interpret } from '../src/rules/guandan.js';

const sameCards = (a, b) => a.length === b.length && a.every((c) => b.includes(c));
const same = (a, b) => a.type === b.type && (a.type === 'pass' || (a.type === 'play' ? sameCards(a.cards, b.cards) && (!a.as || !b.as || a.as === b.as) : a.card === b.card));

/** The view a policy needs, built from what the hook shows */
const viewOf = (s) => {
  const g = s.game;
  const top = g.top ? { seat: g.top.seat, cards: g.top.cards, combo: interpret(g.top.cards, g.level).find((c) => c.id === g.top.as) ?? interpret(g.top.cards, g.level)[0] } : null;
  return {
    seat: g.me ?? 0, n: 4, options: g.options, level: g.level, phase: g.phase === 'tribute' ? 'tribute' : 'play', hand: g.hand, counts: g.counts, turn: g.me ?? 0,
    leads: g.leads, passed: g.passed, top, last: [], out: g.out, over: false, played: [], log: [], tribute: g.tribute
  };
};

/** Picks the policy's move out of the legal ones (the policy sees a view; the hook's legal list keeps it honest) */
function choose(policy, s) {
  const legal = s.game.legal;
  let move;
  try { move = policy(viewOf(s)); } catch { move = null; }
  return legal.find((m) => move && same(m, move)) ?? legal.find((m) => m.type === 'play') ?? legal[0];
}

// Two taps on one card closer than this are a double tap (which plays): taps on the same card are kept further apart
const DOUBLE_TAP_GAP = 420;

/** Selects exactly `cards` by tapping each card whose state differs; false if it couldn't (or the turn ended) */
async function select(game, cards, lib) {
  for (let tries = 0; tries < 3; tries++) {
    const s = await lib.state(game);
    if (!s.game?.myTurn) return false;
    const selected = s.game.selected ?? [];
    const flip = [...selected.filter((c) => !cards.includes(c)), ...cards.filter((c) => !selected.includes(c))];
    if (!flip.length) return true;
    for (const c of flip) {
      await lib.tapCard(game, c);
      await game.page.waitForTimeout(60);
    }
    await game.page.waitForTimeout(DOUBLE_TAP_GAP);
  }
  return false;
}

/** Presses a button if it's there and enabled */
async function pressIf(game, lib, id) {
  const s = await lib.state(game);
  const b = s.buttons?.find((x) => x.id === id);
  if (!b || b.disabled) return false;
  await lib.act(game, id);
  return true;
}

/** The chooser is up: picks the reading `as` (or the first) */
async function answerChooser(game, s, lib, as) {
  const list = s.game.choosing ?? [];
  const i = Math.max(0, list.findIndex((x) => x.as === as));
  await lib.act(game, `as-${i}`).catch(() => {});
  return { chose: list[i]?.as };
}

/** Carries out a move as a player would: Give for tribute, Pass, a double tap for the smallest play holding a card, or select and Play */
async function perform(game, s, move, lib, rng = Math.random) {
  if (s.game.choosing) return answerChooser(game, s, lib, move?.as);
  if (move.type === 'tribute' || move.type === 'return') {
    if (!(await select(game, [move.card], lib))) return { ...move, how: 'selection didn’t take' };
    await pressIf(game, lib, 'give');
    return move;
  }
  if (move.type === 'pass') { await pressIf(game, lib, 'pass'); return move; }
  // A double tap plays the smallest legal play holding the card
  if (rng() < 0.3) {
    const c = move.cards[0];
    const smallest = s.game.legal.find((m) => m.type === 'play' && m.cards.includes(c));
    if (smallest && same(smallest, move) && smallest.as === move.as) {
      if (s.game.selected?.length) await select(game, [], lib);
      const p = await game.page.evaluate((card) => window.__game.handPoint(card), c);
      if (p) {
        await lib.tapAt(game, p.x, p.y);
        await game.page.waitForTimeout(90);
        await lib.tapAt(game, p.x, p.y);
        return { ...move, how: 'double tap' };
      }
    }
  }
  if (!(await select(game, move.cards, lib))) return { ...move, how: 'selection didn’t take' };
  await pressIf(game, lib, 'play');
  await game.page.waitForTimeout(150);
  const after = await lib.state(game);
  if (after.game?.choosing) return { ...move, ...(await answerChooser(game, after, lib, move.as)) };
  return move;
}

/** A swipe across part of the hand (mouse only: the harness has no touch drags) */
async function swipe(game, s, rng) {
  if (game.touch || !s.hand?.cards?.length) return;
  const cards = s.hand.cards;
  const a = Math.floor(rng() * cards.length), b = Math.min(cards.length - 1, a + 1 + Math.floor(rng() * 4));
  const pa = await game.page.evaluate((c) => window.__game.handPoint(c), cards[a].card);
  const pb = await game.page.evaluate((c) => window.__game.handPoint(c), cards[b].card);
  if (!pa || !pb) return;
  await game.page.mouse.move(pa.x, pa.y);
  await game.page.mouse.down();
  for (let k = 1; k <= 6; k++) await game.page.mouse.move(pa.x + ((pb.x - pa.x) * k) / 6, pa.y + ((pb.y - pa.y) * k) / 6);
  await game.page.mouse.up();
}

export const STRATEGIES = {
  novice: (game, s, rng, lib) => perform(game, s, choose(POLICIES.novice, s), lib, rng),
  solid: (game, s, rng, lib) => perform(game, s, choose(POLICIES.solid, s), lib, rng),
  /** Taps and swipes at random, legal or not, presses Hint and Group, and plays whatever ends up selected if it's legal */
  async clicker(game, s, rng, lib) {
    if (s.game.choosing) return answerChooser(game, s, lib, s.game.choosing[Math.floor(rng() * s.game.choosing.length)].as);
    const hand = s.game.hand;
    const did = [];
    for (let k = Math.floor(rng() * 4); k > 0; k--) {
      const r = rng();
      if (r < 0.55 && hand.length) { const c = hand[Math.floor(rng() * hand.length)]; await lib.tapCard(game, c).catch(() => {}); did.push(`tap ${c}`); }
      else if (r < 0.7) { await swipe(game, s, rng).catch(() => {}); did.push('swipe'); }
      else if (r < 0.85) { await lib.act(game, 'hint').catch(() => {}); did.push('hint'); }
      else { await lib.act(game, 'group').catch(() => {}); did.push('group'); }
      await game.page.waitForTimeout(90);
    }
    // Let the last tap settle, so the next tap on the same card isn't a double tap
    await game.page.waitForTimeout(DOUBLE_TAP_GAP);
    const now = await lib.state(game);
    if (!now.game?.myTurn) return { did };
    if (now.game.choosing) return { did, ...(await answerChooser(game, now, lib, null)) };
    for (const id of ['play', 'give']) {
      const b = now.buttons.find((x) => x.id === id);
      if (b && !b.disabled && rng() < 0.7 && (await pressIf(game, lib, id))) {
        await game.page.waitForTimeout(150);
        const after = await lib.state(game);
        if (after.game?.choosing) return { did, ...(await answerChooser(game, after, lib, null)) };
        return { did, pressed: id, selected: now.game.selected };
      }
    }
    const legal = now.game.legal;
    const move = legal[Math.floor(rng() * legal.length)];
    return { did, move: await perform(game, now, move, lib, rng) };
  },
  /** Asks Pip for a hint each turn and does what it says (here: the coach's own choice, which the hint shows) */
  async learner(game, s, rng, lib) {
    if (s.game.choosing) return perform(game, s, null, lib, rng);
    await lib.press(game, '[data-hint]').catch(() => {});
    await game.page.waitForTimeout(150);
    const after = await lib.state(game);
    if (after.coach?.buttons?.length) await lib.press(game, '[data-coach] .row button:last-child').catch(() => {});
    return perform(game, await lib.state(game), choose(POLICIES.learner, s), lib, rng);
  }
};

/** Your turn, or the chooser asking which play your wilds make */
export const myTurn = (s) => !!(s.game?.myTurn || s.game?.choosing);

/** In a lesson: try the coach's choice, and if Pip refuses it, the next legal move */
export async function lessonMove(game, s, lib) {
  if (s.game.choosing) { await answerChooser(game, s, lib, null); return; }
  const legal = s.game.legal;
  if (!legal?.length) return;
  const tried = (lessonMove.tried ??= new Map());
  const key = JSON.stringify([s.lesson?.id, s.game.hand, s.game.top?.cards, s.game.phase]);
  const k = tried.get(key) ?? 0;
  tried.set(key, k + 1);
  const first = choose(POLICIES.learner, s);
  const order = [first, ...legal.filter((m) => !same(m, first))];
  await perform(game, s, order[k % order.length], lib, () => 1);
}

/** The game's own layout checks: every card face up on the table on screen and clear of your hand; the score badge on screen, clear of the seats' plates and your hand */
export async function viewportProblems(game, s) {
  const out = [];
  const cards = Object.values(s.game?.table ?? {}).flat();
  for (const c of cards) {
    const r = await game.page.evaluate((card) => window.__game.tableRect(card), c);
    if (r.x - r.w / 2 < -2 || r.x + r.w / 2 > s.viewport.w + 2 || r.y - r.h / 2 < -2) out.push(`table card ${c} off screen`);
    else if (s.hand?.top && r.y > s.hand.top + 4) out.push(`table card ${c} under your hand`);
  }
  const badge = await game.page.evaluate(() => {
    const el = document.querySelector('.gd-badge');
    if (!el || el.hidden) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  if (badge) {
    if (badge.x < 0 || badge.y < 0 || badge.x + badge.w > s.viewport.w + 1) out.push('score badge off screen');
    if (s.hand?.top && badge.y + badge.h > s.hand.top) out.push('score badge over your hand');
    const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    for (const p of s.plates ?? []) if (p.seat !== 0 && hit(badge, p.rect)) out.push(`score badge over seat ${p.seat}’s plate`);
    if (s.versionRect && hit(badge, s.versionRect)) out.push('score badge over the version');
    for (const r of s.cornerRects ?? []) if (hit(badge, r)) out.push('score badge under a corner button');
  }
  return out;
}

/** In a lesson, the chooser counts as your turn too */
export const lessonTurn = (s) => !!s.game?.choosing;

/** Extra settings for the scripts: HAND_LAYOUT=columns npm run viewports checks the columns layout */
export const SETTINGS = process.env.HAND_LAYOUT ? { handLayout: process.env.HAND_LAYOUT } : {};

/** The room check (shared/tools/play/mp.mjs): a hand of 108 cards takes about two and a half minutes with robots in; the levels go up by
 * at most three a hand from 2, so no team reaches A and wins in the hands the check plays */
export const MP = { minutesPerHand: 2.5, hands: { A: 12, B: 8 } };
