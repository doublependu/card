// The browser play strategies for npm run play, and the lesson walker for npm run lessons. Each reads only what the hook shows (your hand,
// the play to beat, the legal moves a player could work out) and acts through the real interface: taps (and double taps and swipes) on
// your cards, and the Play, Pass and Hint buttons.
import { POLICIES } from './policies.mjs';
import { classify, THREE_D } from '../src/rules/bigtwo.js';

const same = (a, b) => a.type === b.type && (a.type === 'pass' || (a.cards.length === b.cards.length && a.cards.every((c) => b.cards.includes(c))));

/** The view a policy needs, built from what the hook shows */
const viewOf = (s) => {
  const g = s.game;
  // Your seat: 0 offline, any in a room (npm run mp)
  const me = g.me ?? 0;
  return {
    seat: me, n: g.players, options: g.options, hand: g.hand, counts: g.counts, turn: me, leads: g.leads, passed: g.passed, out: [], over: false,
    top: g.top ? { seat: g.top.seat, cards: g.top.cards, combo: classify(g.top.cards) } : null, last: [], played: [], spare: null, log: [],
    must: g.opening && g.hand.includes(THREE_D) ? [THREE_D] : null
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

/** Presses a button if it's there and enabled on your turn */
async function pressIf(game, lib, id) {
  const s = await lib.state(game);
  const b = s.buttons?.find((x) => x.id === id);
  if (!s.game?.myTurn || !b || b.disabled) return false;
  await lib.act(game, id);
  return true;
}

/** Carries out a move as a player would: Pass, a double tap for a single, or select and Play */
async function perform(game, s, move, lib, rng = Math.random) {
  if (move.type === 'pass') { await pressIf(game, lib, 'pass'); return move; }
  const leading = !s.game.top;
  // A double tap plays the smallest legal play holding the card: for a single that's the card itself when singles are being played
  if (move.cards.length === 1 && (leading || s.game.top.size === 1) && rng() < 0.35) {
    const c = move.cards[0];
    const smallest = s.game.legal.find((m) => m.type === 'play' && m.cards.includes(c));
    if (smallest && same(smallest, move)) {
      const p = await game.page.evaluate((card) => window.__game.handPoint(card), c);
      await lib.tapAt(game, p.x, p.y);
      await game.page.waitForTimeout(90);
      await lib.tapAt(game, p.x, p.y);
      return { ...move, how: 'double tap' };
    }
  }
  if (!(await select(game, move.cards, lib))) return { ...move, how: 'selection didn’t take' };
  await pressIf(game, lib, 'play');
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

/** npm run mp: a hand is one deal (about a minute in a room); 13 hands in room A cover its scripted events, 8 in room B */
export const MP = { minutesPerHand: 1.5, hands: { A: 14, B: 8 } };

export const STRATEGIES = {
  novice: (game, s, rng, lib) => perform(game, s, choose(POLICIES.novice, s), lib, rng),
  solid: (game, s, rng, lib) => perform(game, s, choose(POLICIES.solid, s), lib, rng),
  /** Taps and swipes at random, legal or not, presses Hint and Sort, and plays whatever ends up selected if it's legal */
  async clicker(game, s, rng, lib) {
    const hand = s.game.hand;
    const did = [];
    for (let k = Math.floor(rng() * 4); k > 0; k--) {
      const r = rng();
      if (r < 0.55 && hand.length) { const c = hand[Math.floor(rng() * hand.length)]; await lib.tapCard(game, c).catch(() => {}); did.push(`tap ${c}`); }
      else if (r < 0.7) { await swipe(game, s, rng).catch(() => {}); did.push('swipe'); }
      else if (r < 0.85) { await lib.act(game, 'hint').catch(() => {}); did.push('hint'); }
      else { await lib.act(game, 'sort').catch(() => {}); did.push('sort'); }
      await game.page.waitForTimeout(90);
    }
    // Let the last tap settle, so the next tap on the same card isn't a double tap
    await game.page.waitForTimeout(DOUBLE_TAP_GAP);
    const now = await lib.state(game);
    if (!now.game?.myTurn) return { did };
    const play = now.buttons.find((b) => b.id === 'play');
    if (play && !play.disabled && rng() < 0.7 && (await pressIf(game, lib, 'play'))) return { did, played: now.game.selected };
    const legal = now.game.legal;
    const move = legal[Math.floor(rng() * legal.length)];
    return { did, move: await perform(game, now, move, lib, rng) };
  },
  /** Asks Pip for a hint each turn and does what it says (here: the coach's own choice, which the hint shows) */
  async learner(game, s, rng, lib) {
    await lib.press(game, '[data-hint]').catch(() => {});
    await game.page.waitForTimeout(150);
    const after = await lib.state(game);
    if (after.coach?.buttons?.length) await lib.press(game, '[data-coach] .row button:last-child').catch(() => {});
    return perform(game, await lib.state(game), choose(POLICIES.learner, s), lib, rng);
  }
};

/** In a lesson: try the coach's choice, and if Pip refuses it, the next legal move */
export async function lessonMove(game, s, lib) {
  const legal = s.game.legal;
  if (!legal?.length) return;
  const tried = (lessonMove.tried ??= new Map());
  const key = JSON.stringify([s.lesson?.id, s.game.hand, s.game.top?.cards]);
  const k = tried.get(key) ?? 0;
  tried.set(key, k + 1);
  const first = choose(POLICIES.learner, s);
  const order = [first, ...legal.filter((m) => !same(m, first))];
  await perform(game, s, order[k % order.length], lib, () => 1);
}

/** The game's own layout checks: every card face up on the table is on screen and clear of your hand */
export async function viewportProblems(game, s) {
  const out = [];
  const cards = Object.values(s.game?.table ?? {}).flat();
  for (const c of cards) {
    const r = await game.page.evaluate((card) => window.__game.tableRect(card), c);
    if (r.x - r.w / 2 < -2 || r.x + r.w / 2 > s.viewport.w + 2 || r.y - r.h / 2 < -2) out.push(`table card ${c} off screen`);
    else if (s.hand?.top && r.y > s.hand.top + 4) out.push(`table card ${c} under your hand`);
  }
  return out;
}
