// Why? after a game: how the score came out, and what stood in the way when it was lost.
import { POINTS, timeScore, facedown, onFoundations } from './rules/klondike.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** Lines for the result card: { state, seconds, won, winnable (the deal was checked), random, timed (false in a lesson: no clock) } */
export function explainGame({ state, seconds, won, winnable = false, random = false, timed = true }) {
  const t = state.tally;
  const lines = [];
  const parts = [];
  if (t.wasteToFound) parts.push(`${plural(t.wasteToFound, 'card')} from the waste to the foundations (+${t.wasteToFound * POINTS.wasteToFound})`);
  if (t.tabToFound) parts.push(`${plural(t.tabToFound, 'card')} from the columns to the foundations (+${t.tabToFound * POINTS.tabToFound})`);
  if (t.wasteToTab) parts.push(`${plural(t.wasteToTab, 'card')} from the waste to the columns (+${t.wasteToTab * POINTS.wasteToTab})`);
  if (t.turn) parts.push(`${plural(t.turn, 'face-down card')} turned (+${t.turn * POINTS.turn})`);
  if (t.foundToTab) parts.push(`${plural(t.foundToTab, 'card')} back down from the foundations (${t.foundToTab * POINTS.foundToTab})`);
  if (t.recycle) {
    const each = state.options.draw === 1 ? POINTS.recycleOne : POINTS.recycleThree;
    parts.push(`${plural(t.recycle, 'turn')} of the waste${state.options.draw === 3 ? ' (the first two are free in draw 3)' : ''} (${each} each)`);
  }
  if (parts.length) lines.push(`Points: ${parts.join('; ')}. The score never goes below 0.`);
  const ts = timed ? timeScore(state.points, seconds, won) : { penalty: 0, bonus: 0, total: state.points };
  if (timed) lines.push(`The clock: ${clock(seconds)}, 2 points off every 10 seconds (−${ts.penalty}).${won ? (ts.bonus ? ` A win over 30 seconds earns 700,000 ÷ seconds: +${ts.bonus}.` : ' A win in 30 seconds or less earns no time bonus.') : ''}`);
  if (won) {
    lines.push(`Score: ${Math.max(0, state.points - ts.penalty)}${ts.bonus ? ` + ${ts.bonus} = ${ts.total}` : ''}.`);
    return lines;
  }
  const down = facedown(state), up = onFoundations(state);
  lines.push(`${plural(up, 'card')} of 52 reached the foundations, and ${plural(down, 'card')} ${down === 1 ? 'was' : 'were'} still face down.`);
  if (down > 0) lines.push('Face-down cards are what usually block a game: turn them over early, starting with the columns that hide the most.');
  if (winnable) lines.push('This deal could be won: the solver checked it before you played. Undo can take you back to try another way.');
  else if (random) lines.push('This was a random deal, which may not have a way to win at all (about 1 in 6 doesn’t).');
  return lines;
}

export { clock };
