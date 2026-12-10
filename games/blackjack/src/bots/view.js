// The legal moves from a seat's view (the robots and the play scripts see views, not the full state)
import { valueOf } from '../rules/blackjack.js';

export function legalFromView(v) {
  if (v.over || v.turn !== v.seat) return [];
  const seat = v.seat;
  if (v.phase === 'insurance') return [{ type: 'insurance', seat, take: false }, { type: 'insurance', seat, take: true }];
  if (v.phase !== 'play') return [];
  const o = v.options;
  const spot = v.spots[seat];
  const h = spot.hands[v.hand];
  const two = h.cards.length === 2;
  const aceLocked = h.aces && !o.hitSplitAces;
  const moves = [{ type: 'stand', seat }];
  if (!aceLocked) moves.push({ type: 'hit', seat });
  if (two && !aceLocked && (!h.split || o.das)) moves.push({ type: 'double', seat });
  if (two && valueOf(h.cards[0]) === valueOf(h.cards[1]) && spot.hands.length < o.maxHands && (!h.aces || o.resplitAces)) moves.push({ type: 'split', seat });
  if (o.surrender && two && spot.hands.length === 1) moves.push({ type: 'surrender', seat });
  return moves;
}
