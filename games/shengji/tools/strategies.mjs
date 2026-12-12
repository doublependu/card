// The browser play strategies for npm run play, and the lesson walker for npm run lessons. Each reads only what the hook shows (your
// hand, the declarations, the cards played, the legal moves on your turn) and acts through the real interface: the Declare buttons in
// the deal, taps on your cards (and double taps), Group, Bury, Hint, Sort and Play.
import { POLICIES } from './policies.mjs';

export const SETTINGS = {};

/**
 * npm run mp: a room's hand is a paced deal and about a hundred plays (three minutes); "skip no levels" keeps a match from ending
 * inside the run (a side rises at most one level a hand)
 */
export const MP = { rules: { levels: 'every' }, minutesPerHand: 3, hands: { A: 12, B: 8 } };

/** A view like the rules' view(state, seat), built from what the hook shows (your seat: 0 offline, the room's in a room) */
export const viewOf = (s) => {
  const g = s.game;
  return {
    seat: g.me ?? 0, options: g.options, level: g.level, trump: g.trump, starter: g.starter, firstHand: g.firstHand, phase: g.phase, dealt: g.dealt,
    turn: g.turn, leader: g.trick[0]?.seat ?? g.turn, hand: g.hand, counts: g.counts, declarations: g.declarations, flipped: null,
    kitty: null, buried: g.buried, trick: g.trick, points: g.points, penalties: [], over: false,
    tricks: g.played.map((t) => ({ winner: t.winner, points: t.points, defenders: (t.winner & 1) !== (g.starter & 1), plays: t.plays }))
  };
};

const sameCards = (a, b) => a && b && a.length === b.length && a.every((c) => b.includes(c));
const same = (a, b) => a && b && a.type === b.type && sameCards(a.cards, b.cards);

/** Whose move it is for a strategy: your turn to bury or play, or a declaration you could make in the deal */
export const myTurn = (s) => !!(s.game?.myTurn || (s.game?.phase === 'deal' && s.game.declare?.length));
export const lessonTurn = (s) => !!(s.game?.phase === 'deal' && s.game.declare?.length && s.game.want);
/** The deal is down and the play (or the burial) has begun */
export const dealt = (s) => (s.game?.phase === 'play' || s.game?.phase === 'bury') && (s.hand?.cards?.length ?? 0) > 0;

/** The policy's move, kept honest by the hook's legal list (in the deal: one of the declarations offered, or none) */
function choose(policy, s) {
  let move = null;
  try { move = policy(viewOf(s)); } catch { move = null; }
  if (s.game.phase === 'deal') return move && s.game.declare.some((d) => sameCards(d, move.cards)) ? move : null;
  const legal = s.game.legal;
  return legal.find((m) => same(m, move)) ?? (move && move.type === 'play' ? move : null) ?? legal[0];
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

async function pressIf(game, lib, id) {
  const s = await lib.state(game);
  const b = s.buttons?.find((x) => x.id === id);
  if (!b || b.disabled) return false;
  await lib.act(game, id);
  return true;
}

/** Carries out a move as a player would */
export async function perform(game, s, move, lib, rng = Math.random) {
  if (!move) return null;
  if (move.type === 'declare') {
    const i = s.game.declare.findIndex((d) => sameCards(d, move.cards));
    if (i < 0 || !(await pressIf(game, lib, `declare-${i}`))) return { ...move, how: 'declare button gone' };
    return move;
  }
  if (move.type === 'bury') {
    if (rng() < 0.3) { await pressIf(game, lib, 'group'); await game.page.waitForTimeout(150); if (await pressIf(game, lib, 'bury')) return { ...move, how: 'group' }; }
    if (!(await select(game, move.cards, lib))) return { ...move, how: 'selection didn’t take' };
    await pressIf(game, lib, 'bury');
    return move;
  }
  // A double tap plays a single when you lead, or when one card is led
  const leading = !s.game.trick.length;
  if (move.cards.length === 1 && (leading || s.game.lead?.length === 1) && rng() < 0.35) {
    const p = await game.page.evaluate((card) => window.__game.handPoint(card), move.cards[0]);
    if (p) {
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

export const STRATEGIES = {
  novice: (game, s, rng, lib) => perform(game, s, choose(POLICIES.novice, s), lib, rng),
  solid: (game, s, rng, lib) => perform(game, s, choose(POLICIES.solid, s), lib, rng),
  /** Taps at random, legal or not, presses Hint, Sort and Group, and plays whatever ends up selected if it's legal */
  async clicker(game, s, rng, lib) {
    const g = s.game;
    if (g.phase === 'deal') {
      if (rng() < 0.3) return perform(game, s, { type: 'declare', cards: g.declare[Math.floor(rng() * g.declare.length)] }, lib, rng);
      return null;
    }
    const did = [];
    for (let k = Math.floor(rng() * 5); k > 0; k--) {
      const r = rng();
      if (r < 0.6 && g.hand.length) { const c = g.hand[Math.floor(rng() * g.hand.length)]; await lib.tapCard(game, c).catch(() => {}); did.push(`tap ${c}`); }
      else if (r < 0.75) { await lib.act(game, g.phase === 'bury' ? 'group' : 'hint').catch(() => {}); did.push('hint'); }
      else { await lib.act(game, 'sort').catch(() => {}); did.push('sort'); }
      await game.page.waitForTimeout(90);
    }
    await game.page.waitForTimeout(DOUBLE_TAP_GAP);
    const now = await lib.state(game);
    if (!now.game?.myTurn) return { did };
    const id = now.game.phase === 'bury' ? 'bury' : 'play';
    const b = now.buttons.find((x) => x.id === id);
    if (b && !b.disabled && rng() < 0.7 && (await pressIf(game, lib, id))) return { did, played: now.game.selected };
    const legal = now.game.legal;
    return { did, move: await perform(game, now, legal[Math.floor(rng() * legal.length)], lib, rng) };
  },
  /** Asks Pip for a hint each turn and does what it says */
  async learner(game, s, rng, lib) {
    if (s.game.phase !== 'deal') {
      await lib.press(game, '[data-hint]').catch(() => {});
      await game.page.waitForTimeout(150);
      const after = await lib.state(game);
      if (after.coach?.buttons?.length) await lib.press(game, '[data-coach] .row button:last-child').catch(() => {});
    }
    return perform(game, await lib.state(game), choose(POLICIES.learner, s), lib, rng);
  }
};

/** In a lesson: the move Pip asks for (want) if it's there, else the coach's choice; if Pip refuses, the next legal move */
export async function lessonMove(game, s, lib) {
  const g = s.game;
  if (g.phase === 'deal') {
    if (g.want) await perform(game, s, g.want, lib, () => 1);
    return;
  }
  const legal = g.legal;
  if (!legal?.length) return;
  const tried = (lessonMove.tried ??= new Map());
  const key = JSON.stringify([s.lesson?.id, g.hand, g.trick, g.played.length]);
  const k = tried.get(key) ?? 0;
  tried.set(key, k + 1);
  const want = g.want && (g.want.type === 'bury' ? g.want : legal.find((m) => same(m, g.want)) ?? g.want);
  const first = want ?? choose(POLICIES.learner, s);
  const order = [first, ...legal.filter((m) => !same(m, first))];
  await perform(game, s, order[k % order.length], lib, () => 1);
}

/** Every card face up on the table (the trick, declarations) is on screen and clear of your hand */
export async function viewportProblems(game, s) {
  const out = [];
  for (const c of s.game?.tableCards ?? []) {
    const r = await game.page.evaluate((card) => window.__game.tableRect(card), c);
    if (!r) continue;
    if (r.x - r.w / 2 < -2 || r.x + r.w / 2 > s.viewport.w + 2 || r.y - r.h / 2 < -2) out.push(`table card ${c} off screen`);
    else if (s.hand?.top && r.y > s.hand.top + 4) out.push(`table card ${c} under your hand`);
  }
  return out;
}
