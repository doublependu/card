// Why? after a game: how the score came out, and what stood in the way when it was lost.
import { POINTS, facedown, runsOff, score } from './rules/spider.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/**
 * Lines for the result card: { state, seconds, actions (every move and undo made), undos, won, winnable (the deal was checked), random,
 * timed (false in a lesson) }
 */
export function explainGame({ state, seconds = 0, actions = state.moves, undos = 0, won, winnable = false, random = false, timed = true }) {
  const lines = [];
  const runs = runsOff(state);
  const moves = actions - undos;
  lines.push(`The score: ${POINTS.start} to start, ${runs ? `+${runs * POINTS.run} for ${plural(runs, 'run')} off, ` : ''}−${actions} for ${plural(moves, 'move')}${undos ? ` and ${plural(undos, 'undo')} (a move undone stays paid for)` : ''}: ${score(state, actions)}.`);
  if (timed) lines.push(`The clock: ${clock(seconds)}. In a race the time decides; here it’s just for you.`);
  if (won) return lines;
  const down = facedown(state);
  lines.push(`${plural(runs, 'run')} of 8 went off, and ${plural(down, 'card')} ${down === 1 ? 'was' : 'were'} still face down${state.stock.length ? `, with ${plural(state.stock.length / 10, 'deal')} left in the stock` : ''}.`);
  lines.push('What usually decides a game: build in suit whenever you can (only a run in one suit moves together), keep a column empty as long as you can, and deal only when nothing else helps.');
  if (winnable) lines.push('This deal could be won: the solver checked it before you played. Undo can take you back to try another way.');
  else if (random) lines.push(`This was a random deal, which may have no way to win at all${state.options.suits === 4 ? ' (many four-suit deals don’t)' : ''}.`);
  return lines;
}
