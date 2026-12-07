// Scoring: a contract's result (Pagat's rubber bridge values), Chicago (four deals with set vulnerability), rubber bridge, and
// MiniBridge. Pure: runs in Node, the worker and the page. Every result carries `lines`, the sum spelled out for Why? and the sheet.
//
// Values (pagat.com/auctionwhist/bridge.html):
//   Contract tricks (below the line): ♣♦ 20 each, ♥♠ 30, notrumps 40 for the first and 30 after; doubled ×2, redoubled ×4.
//   Overtricks: undoubled at trick value (♣♦ 20, else 30); doubled 100 (vulnerable 200); redoubled 200 (400).
//   Insult: 50 for making a doubled contract, 100 redoubled. Slams: small 500 (750), grand 1000 (1500).
//   Undertricks: undoubled 50 (100) each; doubled 100, 200, 200, then 300 each (vulnerable 200, then 300 each); redoubled twice that.
//   Honours (a setting): one hand with four of the top five trumps 100, all five 150; four aces in one hand at notrumps 150.
//   Game: 100 below the line. Chicago: 300 (vulnerable 500) for a game; a part score carries forward until a side makes game; a part
//   score on deal 4 that doesn't make game earns 100. Vulnerability: deal 1 none, 2 North-South, 3 East-West, 4 both; the deal passes
//   North, East, South, West. Rubber: two games win it, 700 for 2-0 and 500 for 2-1; vulnerable once you have a game.
//   MiniBridge: trick values as above for every trick over six; a part score (seven tricks or more) adds 50, a game (100 trick points:
//   five of a minor, four of a major, three notrumps) adds 300; each trick short scores 50 to the defenders.

import { rankOf, suitOf } from '@card/shared/cards/ids.js';
import { NT, sideOf, STRAIN_SYMBOLS, SIDE_NAMES, SEAT_NAMES, contractText } from './auction.js';

const per = (strain) => (strain <= 1 ? 20 : 30);

/** Contract points for `level` tricks (below the line) */
export function trickScore(level, strain, doubled = 0) {
  if (level <= 0) return 0;
  const base = strain === NT ? 40 + 30 * (level - 1) : per(strain) * level;
  return base * (doubled === 2 ? 4 : doubled === 1 ? 2 : 1);
}

/** Points for `under` tricks short */
export function undertrickPenalty(under, vul, doubled = 0) {
  if (under <= 0) return 0;
  if (!doubled) return under * (vul ? 100 : 50);
  let p = 0;
  for (let k = 1; k <= under; k++) p += vul ? (k === 1 ? 200 : 300) : (k === 1 ? 100 : k <= 3 ? 200 : 300);
  return doubled === 2 ? p * 2 : p;
}

/** Honours held: [{ seat, points, what }] (at most one hand qualifies) */
export function honours(deal, strain) {
  const out = [];
  for (let seat = 0; seat < 4; seat++) {
    const hand = deal[seat];
    if (strain === NT) {
      const aces = hand.filter((c) => rankOf(c) === 12).length;
      if (aces === 4) out.push({ seat, points: 150, what: 'four aces' });
    } else {
      const top = hand.filter((c) => suitOf(c) === strain && rankOf(c) >= 8).length;
      if (top === 5) out.push({ seat, points: 150, what: `all five top ${STRAIN_SYMBOLS[strain]} honours` });
      else if (top === 4) out.push({ seat, points: 100, what: `four top ${STRAIN_SYMBOLS[strain]} honours` });
    }
  }
  return out;
}

/**
 * A contract's result, before any game or part-score bonus (those depend on the match):
 * { made, over, under, below (contract points, to the declaring side), above: [[label, points, side]], penalty }
 */
export function contractResult(contract, tricks, vul, { deal = null, useHonours = false } = {}) {
  const { level, strain, declarer, doubled } = contract;
  const side = sideOf(declarer), other = 1 - side;
  const need = level + 6;
  const v = !!vul[side];
  const lines = [];
  const r = { made: tricks >= need, over: Math.max(0, tricks - need), under: Math.max(0, need - tricks), below: 0, side, lines, scores: [0, 0] };
  if (r.made) {
    r.below = trickScore(level, strain, doubled);
    lines.push([`${contractText(contract, { by: false })} made: contract tricks`, r.below, side, 'below']);
    if (r.over) {
      const each = doubled ? (v ? 200 : 100) * (doubled === 2 ? 2 : 1) : per(strain === NT ? 3 : strain);
      lines.push([`${r.over} overtrick${r.over === 1 ? '' : 's'} at ${each}`, r.over * each, side, 'above']);
    }
    if (doubled) lines.push([doubled === 2 ? 'Making a redoubled contract' : 'Making a doubled contract', doubled === 2 ? 100 : 50, side, 'above']);
    if (level === 6) lines.push([`Small slam${v ? ' (vulnerable)' : ''}`, v ? 750 : 500, side, 'above']);
    if (level === 7) lines.push([`Grand slam${v ? ' (vulnerable)' : ''}`, v ? 1500 : 1000, side, 'above']);
  } else {
    const p = undertrickPenalty(r.under, v, doubled);
    lines.push([`Down ${r.under}${doubled ? (doubled === 2 ? ', redoubled' : ', doubled') : ''}${v ? ', vulnerable' : ''}`, p, other, 'above']);
  }
  if (useHonours && deal) {
    for (const hn of honours(deal, strain)) lines.push([`Honours: ${SEAT_NAMES[hn.seat]} held ${hn.what}`, hn.points, sideOf(hn.seat), 'above']);
  }
  for (const [, pts, s] of lines) r.scores[s] += pts;
  return r;
}

// --- Chicago ---

/** Deal 1 nobody is vulnerable, deals 2 and 3 the dealer's side (East-West, then North-South), deal 4 both: [N-S, E-W] */
export const CHICAGO_VUL = [[false, false], [false, true], [true, false], [true, true]];
/** Deal k (0-3) of a Chicago is dealt by North, East, South, West in turn (seats 2, 3, 0, 1) */
export const chicagoDealer = (k) => (2 + k) % 4;
export const vulText = (vul) => (vul[0] && vul[1] ? 'Both vulnerable' : vul[0] ? 'North-South vulnerable' : vul[1] ? 'East-West vulnerable' : 'Neither side vulnerable');

/** A Chicago's running state: deals played, the part scores carried forward, the totals */
export const newChicago = () => ({ kind: 'chicago', played: 0, partial: [0, 0], totals: [0, 0], rows: [], over: false });

/** Scores a deal of a Chicago (not a passed-out one: that's dealt again) and moves on. Returns the row. */
export function scoreChicago(m, contract, tricks, { deal = null, useHonours = true } = {}) {
  const k = m.played;
  const vul = CHICAGO_VUL[k];
  const r = contractResult(contract, tricks, vul, { deal, useHonours });
  const side = r.side;
  if (r.made) {
    m.partial[side] += r.below;
    if (m.partial[side] >= 100) {
      const bonus = vul[side] ? 500 : 300;
      r.lines.push([`Game${vul[side] ? ' (vulnerable)' : ''}${m.partial[side] > r.below ? ', with the part score carried forward' : ''}`, bonus, side, 'bonus']);
      r.scores[side] += bonus;
      m.partial = [0, 0];
      r.game = true;
    } else if (k === 3) {
      r.lines.push(['A part score on the fourth deal', 100, side, 'bonus']);
      r.scores[side] += 100;
    }
  }
  const row = { deal: k + 1, vul, contract, tricks, scores: r.scores.slice(), lines: r.lines, made: r.made, partial: m.partial.slice() };
  m.rows.push(row);
  m.totals[0] += r.scores[0];
  m.totals[1] += r.scores[1];
  m.played++;
  if (m.played >= 4) m.over = true;
  return row;
}

// --- Rubber ---

export const newRubber = () => ({ kind: 'rubber', played: 0, below: [0, 0], games: [0, 0], totals: [0, 0], rows: [], over: false });
export const rubberVul = (m) => [m.games[0] > 0, m.games[1] > 0];

/** Scores a deal of a rubber. Returns the row. */
export function scoreRubber(m, contract, tricks, { deal = null, useHonours = true } = {}) {
  const vul = rubberVul(m);
  const r = contractResult(contract, tricks, vul, { deal, useHonours });
  const side = r.side;
  if (r.made) {
    m.below[side] += r.below;
    if (m.below[side] >= 100) {
      m.games[side]++;
      r.game = true;
      r.lines.push([`Game for ${SIDE_NAMES[side]}: the line is ruled`, 0, side, 'note']);
      m.below = [0, 0];
      if (m.games[side] === 2) {
        const bonus = m.games[1 - side] ? 500 : 700;
        r.lines.push([`The rubber, ${m.games[side]}-${m.games[1 - side]}`, bonus, side, 'bonus']);
        r.scores[side] += bonus;
        m.over = true;
      }
    }
  }
  const row = { deal: m.played + 1, vul, contract, tricks, scores: r.scores.slice(), lines: r.lines, made: r.made, games: m.games.slice(), below: m.below.slice() };
  m.rows.push(row);
  m.totals[0] += r.scores[0];
  m.totals[1] += r.scores[1];
  m.played++;
  return row;
}

/** A rubber left unfinished: 300 to a side with a game, 100 to a side with a part score in the unfinished game */
export function finishRubber(m) {
  const lines = [];
  for (const side of [0, 1]) {
    if (m.games[side] && !m.over) lines.push([`Unfinished rubber: a game for ${SIDE_NAMES[side]}`, 300, side]);
    if (m.below[side] && !m.over) lines.push([`Unfinished rubber: a part score for ${SIDE_NAMES[side]}`, 100, side]);
  }
  for (const [, p, s] of lines) m.totals[s] += p;
  m.over = true;
  return lines;
}

// --- MiniBridge ---

export const MINI_GAME_TRICKS = [11, 11, 10, 10, 9];
/** MiniBridge's level for a contract: game is 5 of a minor, 4 of a major or 3NT; a part score is the one level */
export const miniLevel = (game, strain) => (game ? MINI_GAME_TRICKS[strain] - 6 : 1);

/** A MiniBridge deal's score: { made, scores: [ns, ew], lines } */
export function miniScore({ game, strain, declarer }, tricks) {
  const side = sideOf(declarer), other = 1 - side;
  const need = game ? MINI_GAME_TRICKS[strain] : 7;
  const lines = [];
  const scores = [0, 0];
  if (tricks >= need) {
    const tp = trickScore(tricks - 6, strain, 0);
    lines.push([`${tricks - 6} trick${tricks - 6 === 1 ? '' : 's'} over six in ${strain === NT ? 'notrumps' : STRAIN_SYMBOLS[strain]}`, tp, side]);
    lines.push([game ? 'Game bonus' : 'Part-score bonus', game ? 300 : 50, side]);
  } else {
    lines.push([`${need - tricks} trick${need - tricks === 1 ? '' : 's'} short, 50 each`, 50 * (need - tricks), other]);
  }
  for (const [, p, s] of lines) scores[s] += p;
  return { made: tricks >= need, need, scores, lines };
}

export const newMiniMatch = (deals = 4) => ({ kind: 'mini', played: 0, deals, totals: [0, 0], rows: [], over: false });

export function scoreMini(m, contract, tricks) {
  const r = miniScore(contract, tricks);
  const row = { deal: m.played + 1, contract, tricks, scores: r.scores.slice(), lines: r.lines, made: r.made };
  m.rows.push(row);
  m.totals[0] += r.scores[0];
  m.totals[1] += r.scores[1];
  m.played++;
  if (m.played >= m.deals) m.over = true;
  return row;
}
