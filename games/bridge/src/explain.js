// Why? after a deal: what the bidding said, how the contract went, how the score came out, the double-dummy result, and all four hands.
import { rankOf, suitOf, RANKS } from '@card/shared/cards/ids.js';
import { SEAT_NAMES, callText, contractText, sideOf, SIDE_NAMES, NT } from './rules/auction.js';
import { declarerTricks } from './rules/bridge.js';
import { hcp } from './rules/points.js';
import { explain } from './bots/system.js';

const SUIT_ORDER = [3, 2, 1, 0];

/** A hand as text, suit by suit: ♠ A K 5 ♥ Q J 9 3 … */
export function handText(cards) {
  return SUIT_ORDER.map((s) => {
    const r = cards.filter((c) => suitOf(c) === s).map(rankOf).sort((a, b) => b - a).map((x) => RANKS[x]);
    return `${'♣♦♥♠'[s]} ${r.length ? r.join(' ') : '–'}`;
  }).join('  ');
}

/**
 * Lines for Why?: names[seat] are the players' names; row is the score sheet's row for the deal (lines: [label, points, side]);
 * par: { tricks, from } (double dummy) or null.
 */
export function explainDeal(state, { names, row = null, par = null }) {
  const lines = [];
  const who = (seat) => `${names[seat]} (${SEAT_NAMES[seat]})`;
  if (state.redeal) return ['Both sides had 20 points, so the cards were dealt again.'];
  if (state.passedOut) return ['Nobody had enough to open the bidding, so the deal was passed out and dealt again.'];
  const c = state.contract;
  const decl = state.declarer;
  if (state.mode === 'mini') {
    const ns = state.announced[0] + state.announced[2], ew = state.announced[1] + state.announced[3];
    lines.push(`Points announced: North-South ${ns}, East-West ${ew}. ${SIDE_NAMES[sideOf(decl)]} had more, and ${who(decl)} had more of the two, so declared.`);
    lines.push(`${who(decl)} chose ${c.game ? 'game' : 'a part score'} in ${c.strain === NT ? 'notrumps' : ['clubs', 'diamonds', 'hearts', 'spades'][c.strain]}: ${c.level + 6} tricks needed.`);
  } else {
    // The bidding that led to the contract: each side's bids, with their meaning
    const said = state.auction.map((a, i) => ({ ...a, i })).filter((a) => a.call !== 'P');
    for (const a of said.slice(0, 8)) {
      const e = explain(state.auction, a.i);
      lines.push(`${names[a.seat]}: ${callText(a.call)}. ${e.text}`);
    }
    if (said.length > 8) lines.push('…');
  }
  const tricks = declarerTricks(state);
  const need = c.level + 6;
  lines.push(`${contractText(c)} needed ${need} tricks; the declaring side took ${tricks}${state.claimed ? ` (${state.claimed.tricks} of the last ${state.claimed.left} by claim)` : ''}: ${tricks >= need ? (tricks > need ? `made with ${tricks - need} over` : 'made exactly') : `${need - tricks} down`}.`);
  if (row?.lines?.length) {
    lines.push(`The score: ${row.lines.map(([label, pts, side]) => `${label} ${pts ? `${pts} to ${side === 0 ? 'N-S' : 'E-W'}` : ''}`.trim()).join('; ')}.`);
  }
  if (par) {
    const diff = tricks - par.tricks;
    lines.push(`Double dummy (every card seen, best play all round${par.from > 1 ? ` from trick ${par.from}` : ''}): ${par.tricks} tricks. ${diff === 0 ? 'The play matched it.' : diff > 0 ? `The declaring side took ${diff} more: the defence slipped somewhere.` : `The declaring side took ${-diff} fewer: there was a better line.`}`);
  }
  lines.push(`The hands: ${[2, 1, 3, 0].map((s) => `${SEAT_NAMES[s]} (${hcp(state.deal[s])}) ${handText(state.deal[s])}`).join(' · ')}`);
  return lines;
}
