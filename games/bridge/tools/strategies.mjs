// The browser play strategies for npm run play, and the lesson walker for npm run lessons. Each reads only what the hook shows (your
// hand, dummy once it's face up, the auction, the cards played, the legal moves) and acts through the real interface: the bidding box,
// taps on your cards and on dummy's cards on the table, Claim.
import { POLICIES } from './policies.mjs';

export const SETTINGS = {};

/** npm run mp: a deal (the auction and thirteen tricks) takes two or three minutes; ten Chicagos in a row, so the match runs on */
export const MP = { rules: { deals: 40 }, minutesPerHand: 3, hands: { A: 14, B: 8 } };

/** A view like the rules' view(state, 0), built from what the hook shows */
export const viewOf = (s) => {
  const g = s.game;
  return {
    seat: g.me ?? 0, mode: g.mode, phase: g.phase, turn: g.turn, dealer: g.dealer, vul: g.vul, auction: g.auction, announced: g.announced,
    contract: g.contract, declarer: g.declarer, dummy: g.dummySeat, hand: g.hand, dummyHand: g.dummy,
    trick: g.trick.map((p) => ({ seat: p.seat, cards: [p.card] })),
    tricks: (g.played ?? []).map((t) => ({ winner: t.winner, plays: t.plays.map((p) => ({ seat: p.seat, cards: [p.card] })) })),
    won: g.won, counts: g.counts, over: false, options: { mode: g.mode }
  };
};

const same = (a, b) => a && b && a.type === b.type && (a.call ?? null) === (b.call ?? null) && (a.cards?.[0] ?? null) === (b.cards?.[0] ?? null)
  && (a.strain ?? null) === (b.strain ?? null) && (a.game ?? null) === (b.game ?? null);

/** The policy's move, kept honest by the hook's legal list */
function choose(policy, s) {
  const legal = s.game.legal;
  let move = null;
  try { move = policy(viewOf(s)); } catch (e) { move = null; }
  return legal.find((m) => same(m, move)) ?? legal[0];
}

/** Carries out a move as a player would */
export async function perform(game, s, move, lib) {
  if (!move) return null;
  if (move.type === 'call') {
    if (/^[1-7]/.test(move.call)) {
      await lib.act(game, `level-${move.call[0]}`);
      await lib.act(game, `strain-${move.call[1]}`);
    } else await lib.act(game, move.call);
  } else if (move.type === 'announce') {
    await lib.act(game, 'announce');
  } else if (move.type === 'contract') {
    await lib.act(game, `trumps-${move.strain}`);
    await lib.act(game, move.game ? 'game' : 'part');
  } else if (move.type === 'claim') {
    await lib.act(game, 'claim');
  } else if (s.game.hand.includes(move.cards[0])) {
    await lib.tapCard(game, move.cards[0]);
  } else {
    // Dummy's cards overlap in their columns: tap the strip of the card that shows
    const p = s.game.dummyRects?.find((r) => r.card === move.cards[0]);
    if (p) await lib.tapAt(game, p.x, p.y);
    else await lib.tapTableCard(game, move.cards[0]);
  }
  return move;
}

export const STRATEGIES = {
  novice: (game, s, rng, lib) => perform(game, s, choose(POLICIES.novice, s), lib),
  solid: (game, s, rng, lib) => perform(game, s, choose(POLICIES.solid, s), lib),
  /** Taps at random, legal or not: random levels and strains, cards in the hand and in dummy, Claim; the refusals must hold up */
  async clicker(game, s, rng, lib) {
    const g = s.game;
    if (g.phase === 'play' && rng() < 0.4) {
      const pool = [...g.hand, ...(g.dummy ?? [])];
      const c = pool[Math.floor(rng() * pool.length)];
      const p = g.dummyRects?.find((r) => r.card === c);
      if (g.hand.includes(c)) await lib.tapCard(game, c).catch(() => {});
      else if (p) await lib.tapAt(game, p.x, p.y);
      else await lib.tapTableCard(game, c).catch(() => {});
      return { tapped: c };
    }
    if (g.phase === 'play' && rng() < 0.08 && s.buttons.some((b) => b.id === 'claim')) { await lib.act(game, 'claim').catch(() => {}); return { claim: true }; }
    const legal = g.legal;
    return perform(game, s, legal[Math.floor(rng() * legal.length)], lib);
  },
  /** Asks Pip for a hint each turn and does what it says */
  async learner(game, s, rng, lib) {
    await lib.press(game, '[data-hint]').catch(() => {});
    await game.page.waitForTimeout(150);
    return perform(game, s, choose(POLICIES.learner, s), lib);
  }
};

/** In a lesson: the move Pip is asking for is among the legal ones; try the coach's choice, and if Pip refuses, the next one */
export async function lessonMove(game, s, lib) {
  const legal = s.game.legal;
  if (!legal?.length) return;
  const tried = (lessonMove.tried ??= new Map());
  const key = JSON.stringify([s.game.hand, s.game.phase, s.game.auction.length, s.game.trick, s.game.tricks]);
  const k = tried.get(key) ?? 0;
  tried.set(key, k + 1);
  const w = s.game.want;
  const want = !w ? null : w.type === 'claim' ? w : legal.find((m) => same(m, w)) ?? null;
  const first = want ?? choose(POLICIES.learner, s);
  const order = [first, ...legal.filter((m) => !same(m, first))];
  await perform(game, s, order[k % order.length], lib);
}

/** Dummy's cards must be on screen when you play them */
export async function viewportProblems(game, s) {
  const out = [];
  const g = s.game;
  if (!g?.dummyRects) return out;
  const { w, h } = s.viewport;
  for (const r of g.dummyRects) if (r.x < 0 || r.y < 0 || r.x > w || r.y > h) out.push(`dummy card ${r.card} off screen`);
  return out;
}
