// The browser play strategies for npm run play, and the lesson walker for npm run lessons. Each reads only what the hook shows (your hand,
// the top card, the legal moves a player could work out) and acts through the real interface: taps on cards, the stock and the buttons.
import { POLICIES } from './policies.mjs';

/** Carries out a move as a player would */
async function perform(game, s, move, lib) {
  if (move.type === 'draw') {
    // Half the time tap the stock itself, as players do
    if (s.game.stockRect && Math.random() < 0.5) await lib.tapAt(game, s.game.stockRect.x, s.game.stockRect.y);
    else await lib.act(game, 'draw');
  } else if (move.type === 'pass') {
    await lib.act(game, 'pass');
  } else if (s.game.drawn !== null && move.card === s.game.drawn && Math.random() < 0.5) {
    await lib.act(game, 'play-drawn');
  } else {
    await lib.tapCard(game, move.card);
  }
  if (move.type === 'play' && move.suit !== undefined && move.suit !== null) await lib.act(game, `suit-${move.suit}`);
  return move;
}

/** The view a policy needs, built from what the hook shows */
const viewOf = (s) => ({
  seat: 0, n: s.game.players, hand: s.game.hand, top: s.game.top, suit: s.game.suit, drawn: s.game.drawn, pending: s.game.pending,
  counts: s.game.counts, stockCount: s.game.stockCount, log: [], options: s.game.options, turn: 0, legal: s.game.legal
});

/** Picks the policy's move out of the legal ones (the policy sees a view; the hook's legal list keeps it honest) */
function choose(policy, s) {
  const legal = s.game.legal;
  let move;
  try { move = policy(viewOf(s)); } catch { move = null; }
  const same = (a, b) => a.type === b.type && (a.card ?? null) === (b.card ?? null) && (a.suit ?? null) === (b.suit ?? null);
  return legal.find((m) => move && same(m, move)) ?? legal.find((m) => m.type === 'play') ?? legal[0];
}

export const STRATEGIES = {
  novice: (game, s, rng, lib) => perform(game, s, choose(POLICIES.novice, s), lib),
  solid: (game, s, rng, lib) => perform(game, s, choose(POLICIES.solid, s), lib),
  /** Taps cards at random, legal or not, sometimes presses Draw: the toasts and refusals must hold up */
  async clicker(game, s, rng, lib) {
    if (rng() < 0.4 && s.game.hand.length) {
      const c = s.game.hand[Math.floor(rng() * s.game.hand.length)];
      await lib.tapCard(game, c).catch(() => {});
      await game.page.waitForTimeout(120);
      const after = await lib.state(game);
      if (after.buttons.some((b) => b.id.startsWith('suit-'))) await lib.act(game, `suit-${Math.floor(rng() * 4)}`);
      return { tapped: c };
    }
    const legal = s.game.legal;
    return perform(game, s, legal[Math.floor(rng() * legal.length)], lib);
  },
  /** Asks Pip for a hint each turn and does what it says (here: the coach's own choice, which the hint shows) */
  async learner(game, s, rng, lib) {
    await lib.press(game, '[data-hint]').catch(() => {});
    await game.page.waitForTimeout(150);
    return perform(game, s, choose(POLICIES.learner, s), lib);
  }
};

/** In a lesson: the move Pip is asking for is always among the legal ones; try the solid choice, and if Pip refuses, the next one */
export async function lessonMove(game, s, lib) {
  const legal = s.game.legal;
  if (!legal?.length) return;
  const tried = (lessonMove.tried ??= new Map());
  const key = JSON.stringify([s.game.hand, s.game.top, s.game.drawn]);
  const k = tried.get(key) ?? 0;
  tried.set(key, k + 1);
  const first = choose(POLICIES.learner, s);
  const order = [first, ...legal.filter((m) => m !== first)];
  await perform(game, s, order[k % order.length], lib);
}
