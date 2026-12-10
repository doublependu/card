// The browser play strategies for npm run play, and the lesson walker for npm run lessons. Each reads only what the hook shows (your hand,
// the counts, the books, every ask so far: what a player at the table sees and hears) and acts through the real interface: a tap on a
// card for its rank, then a tap on a player's plate or an Ask button; a tap on the pond or Draw.
import { rankOf } from '@card/shared/cards/ids.js';
import { POLICIES } from './policies.mjs';

/** PLAYERS=6 npm run play …: the table size (the rule setting) */
export const SETTINGS = process.env.PLAYERS ? { rules: { players: Number(process.env.PLAYERS) } } : {};

/**
 * The room runs (npm run mp): the quick ending, so a hand (a whole game) is shorter (about five minutes with the rooms' disruptions,
 * hence six a hand and only as many hands as the scripted events need), and often ends with the stock
 * still face down (the privacy check's control: cards no page may ever see).
 */
export const MP = { rules: { ending: 'quick' }, minutesPerHand: 6, hands: { A: 11, B: 8 } };

/** Chooses the rank (a tap on one of its cards, unless it's chosen already), then the player (their plate, or the button) */
async function perform(game, s, move, lib) {
  const g = s.game;
  if (move.type === 'draw') {
    if (g.pond && Math.random() < 0.5) await lib.tapAt(game, g.pond.x, g.pond.y);
    else await lib.act(game, 'draw');
    return move;
  }
  if (g.picked !== move.rank) {
    const card = g.hand.find((c) => rankOf(c) === move.rank);
    await lib.tapCard(game, card);
    await lib.until(game, (x) => x.game?.picked === move.rank && x.buttons.some((b) => b.id === `ask-${move.target}`), { timeout: 8000 });
  }
  const plate = (await lib.state(game)).game.plates?.[move.target];
  if (plate?.askable && Math.random() < 0.5) await lib.tapAt(game, plate.x, plate.y);
  else await lib.act(game, `ask-${move.target}`);
  return move;
}

/** The view a policy needs, built from what the hook shows */
const viewOf = (s) => {
  const g = s.game;
  return { seat: g.me, n: g.players, hand: g.hand, counts: g.counts, books: g.books, stockCount: g.stockCount, log: g.log, options: g.options, turn: g.me, over: false, winners: [], names: g.names };
};

const same = (a, b) => a.type === b.type && (a.target ?? null) === (b.target ?? null) && (a.rank ?? null) === (b.rank ?? null);

/** Picks the policy's move out of the legal ones (the policy sees a view; the hook's legal list keeps it honest) */
function choose(policy, s) {
  const legal = s.game.legal;
  let move;
  try { move = policy(viewOf(s)); } catch { move = null; }
  return legal.find((m) => move && same(m, move)) ?? legal[0];
}

export const STRATEGIES = {
  novice: (game, s, rng, lib) => perform(game, s, choose(POLICIES.novice, s), lib),
  solid: (game, s, rng, lib) => perform(game, s, choose(POLICIES.solid, s), lib),
  /** Taps cards, plates with no cards and the pond out of turn, at random, then a random legal move: the toasts and refusals must hold */
  async clicker(game, s, rng, lib) {
    const g = s.game;
    if (rng() < 0.35 && g.hand.length) {
      const c = g.hand[Math.floor(rng() * g.hand.length)];
      await lib.tapCard(game, c).catch(() => {});
      await game.page.waitForTimeout(120);
      const plates = (await lib.state(game)).game?.plates?.filter(Boolean) ?? [];
      const p = plates[Math.floor(rng() * plates.length)];
      if (p) await lib.tapAt(game, p.x, p.y);
      return { tapped: c };
    }
    if (rng() < 0.15 && g.pond) { await lib.tapAt(game, g.pond.x, g.pond.y); return { pond: true }; }
    return perform(game, s, g.legal[Math.floor(rng() * g.legal.length)], lib);
  },
  /** Asks Pip for a hint each turn and does what it says (the coach's own choice, which the hint shows) */
  async learner(game, s, rng, lib) {
    await lib.press(game, '[data-hint]').catch(() => {});
    await game.page.waitForTimeout(150);
    return perform(game, s, choose(POLICIES.learner, s), lib);
  }
};

/** In a lesson: the move Pip asks for is always among the legal ones; try the learner's choice, and if Pip refuses, the next one */
export async function lessonMove(game, s, lib) {
  const legal = s.game.legal;
  if (!legal?.length) return;
  const tried = (lessonMove.tried ??= new Map());
  const key = JSON.stringify([s.game.hand, s.game.log.length]);
  const k = tried.get(key) ?? 0;
  tried.set(key, k + 1);
  const first = choose(POLICIES.learner, s);
  const order = [first, ...legal.filter((m) => m !== first)];
  await perform(game, s, order[k % order.length], lib);
}
