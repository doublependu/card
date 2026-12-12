// The browser play strategies for npm run play, and the lesson walker for npm run lessons. Each reads only what the hook shows (your hand,
// the play to beat, the auction, the cards played, the legal moves a player could work out) and acts through the real interface: the
// bid buttons, taps (and double taps and swipes) on your cards, and the Play, Pass, Hint and Group buttons.
import { POLICIES } from './policies.mjs';
import { classify } from '../src/rules/doudizhu.js';

const same = (a, b) => a.type === b.type && (a.type === 'play' ? a.cards.length === b.cards.length && a.cards.every((c) => b.cards.includes(c)) : a.type !== 'bid' || a.bid === b.bid);

/** The view a policy needs, built from what the hook shows */
const viewOf = (s) => {
  const g = s.game;
  // Your seat: 0 offline, any in a room (npm run mp)
  const me = g.me ?? 0;
  return {
    seat: me, n: 3, options: g.options, phase: g.rulesPhase, hand: g.hand, counts: g.counts, first: g.first, bids: g.bids, high: g.high,
    highSeat: g.bids.filter((b) => b.bid).pop()?.seat ?? -1, landlord: g.landlord, bid: g.bid, kitty: g.landlordCards,
    top: g.top ? { seat: g.top.seat, cards: g.top.cards, combo: classify(g.top.cards) } : null, turn: me, leads: g.leads, passes: g.passes,
    last: [null, null, null], out: [], over: false, played: g.played, playCount: g.playCount, bombs: g.bombs, log: g.played.map(() => ({}))
  };
};

/** Picks the policy's move out of the legal ones (the policy sees a view; the hook's legal list keeps it honest) */
function choose(policy, s) {
  const legal = s.game.legal;
  let move;
  try { move = policy(viewOf(s)); } catch { move = null; }
  if (move?.type === 'play' && classify(move.cards)) {
    // Suits don't matter: the hook lists one play per shape, so match the policy's cards to it by ranks
    const found = legal.find((m) => same(m, move)) ?? legal.find((m) => m.type === 'play' && m.cards.length === move.cards.length && sameShape(m.cards, move.cards));
    if (found) return { ...found, cards: move.cards };
  }
  return legal.find((m) => move && same(m, move)) ?? legal.find((m) => m.type === 'play') ?? legal[0];
}
const sameShape = (a, b) => { const x = classify(a), y = classify(b); return x && y && x.type === y.type && x.rank === y.rank && x.size === y.size; };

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

async function pressIf(game, lib, id) {
  const s = await lib.state(game);
  const b = s.buttons?.find((x) => x.id === id);
  if (!s.game?.myTurn || !b || b.disabled) return false;
  await lib.act(game, id);
  return true;
}

/** Carries out a move as a player would: a bid button, Pass, a double tap for a single, or select and Play */
async function perform(game, s, move, lib, rng = Math.random) {
  if (move.type === 'bid') { await pressIf(game, lib, `bid-${move.bid}`); return move; }
  if (move.type === 'pass') { await pressIf(game, lib, 'pass'); return move; }
  const leading = !s.game.top;
  // A double tap plays the smallest legal play holding the card: for a single, the card itself when singles are being played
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

/** npm run mp: three seats, so no robot in room A; a long match (a hand everyone passes doesn't count), 14 hands in A, 8 in B */
export const MP = { rules: { hands: 40 }, minutesPerHand: 1.5, hands: { A: 14, B: 8 } };

export const STRATEGIES = {
  novice: (game, s, rng, lib) => perform(game, s, choose(POLICIES.novice, s), lib, rng),
  solid: (game, s, rng, lib) => perform(game, s, choose(POLICIES.solid, s), lib, rng),
  /** Taps and swipes at random, legal or not, presses Hint, Group and the counter, and plays whatever ends up selected if it's legal */
  async clicker(game, s, rng, lib) {
    if (s.game.rulesPhase === 'bid') {
      const bids = s.game.legal;
      return perform(game, s, bids[Math.floor(rng() * bids.length)], lib, rng);
    }
    const hand = s.game.hand;
    const did = [];
    for (let k = Math.floor(rng() * 4); k > 0; k--) {
      const r = rng();
      if (r < 0.5 && hand.length) { const c = hand[Math.floor(rng() * hand.length)]; await lib.tapCard(game, c).catch(() => {}); did.push(`tap ${c}`); }
      else if (r < 0.62) { await swipe(game, s, rng).catch(() => {}); did.push('swipe'); }
      else if (r < 0.8) { await lib.act(game, 'hint').catch(() => {}); did.push('hint'); }
      else if (r < 0.92) { await lib.act(game, 'group').catch(() => {}); did.push('group'); }
      else { await lib.press(game, '[data-counter]').catch(() => {}); did.push('counter'); }
      await game.page.waitForTimeout(90);
    }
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
  const key = JSON.stringify([s.lesson?.id, s.game.rulesPhase, s.game.hand, s.game.top?.cards]);
  const k = tried.get(key) ?? 0;
  tried.set(key, k + 1);
  const first = choose(POLICIES.learner, s);
  const order = [first, ...legal.filter((m) => !same(m, first))];
  await perform(game, s, order[k % order.length], lib, () => 1);
}

// The layout scripts (viewports, look) never act for you: after the deal they pass in the auction for you (it's dealt again if all pass),
// and wait for the first play on the table, so their screenshots show a hand in play rather than the deal
const LAYOUT = /viewports|look/.test(process.argv[1] ?? '');

export async function start(game, lib) {
  await lib.press(game, '[data-go="play"]');
  if (!LAYOUT) return;
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    const s = await lib.state(game);
    const g = s.game ?? {};
    if (g.rulesPhase === 'play' && (Object.keys(g.table ?? {}).length || g.myTurn)) return;
    if (g.rulesPhase === 'bid' && g.myTurn) await lib.act(game, 'bid-0').catch(() => {});
    await game.page.waitForTimeout(150);
  }
}

/** The deal is down and the hand under way (see start) */
export const dealt = (s) => s.game?.rulesPhase === 'play' && (s.hand?.cards?.length ?? 0) > 0;

/** The game's own layout checks: every card face up on the table is on screen and clear of your hand; the HUD clear of the plates */
export async function viewportProblems(game, s) {
  const out = [];
  const cards = [...Object.values(s.game?.table ?? {}).flat(), ...(s.game?.kitty ?? [])];
  const covered = (r, b) => Math.max(0, Math.min(r.x + r.w / 2, b.x + b.w) - Math.max(r.x - r.w / 2, b.x)) * Math.max(0, Math.min(r.y + r.h / 2, b.y + b.h) - Math.max(r.y - r.h / 2, b.y)) / (r.w * r.h);
  for (const c of cards) {
    const r = await game.page.evaluate((card) => window.__game.tableRect(card), c);
    if (r.x - r.w / 2 < -2 || r.x + r.w / 2 > s.viewport.w + 2 || r.y - r.h / 2 < -2) out.push(`table card ${c} off screen`);
    else if (s.hand?.top && r.y > s.hand.top + 4) out.push(`table card ${c} under your hand`);
    // A card in a play shows only a strip: a plate over a quarter of it hides its index
    for (const p of s.plates ?? []) if (covered(r, p.rect) > 0.25) out.push(`plate ${p.seat} covers table card ${c}`);
  }
  const hud = await game.page.evaluate(() => {
    const el = document.querySelector('[data-hud]');
    if (!el || el.hidden) return null;
    const r = el.getBoundingClientRect();
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const plates = [...document.querySelectorAll('.plate:not([hidden])')].filter((p) => hit(r, p.getBoundingClientRect())).map((p) => p.dataset.seat);
    const corners = [...document.querySelectorAll('.corner-btn:not([hidden])')].filter((b) => hit(r, b.getBoundingClientRect())).length;
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, plates, corners, w: innerWidth };
  });
  if (hud) {
    if (hud.left < -1 || hud.right > hud.w + 1 || hud.top < -1) out.push('the HUD runs off screen');
    if (hud.plates.length) out.push(`the HUD covers plate ${hud.plates.join(', ')}`);
    if (hud.corners) out.push('the HUD covers a corner button');
  }
  return out;
}
