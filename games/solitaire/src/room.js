// Solitaire in a room is a race (shared/src/net/race.js): everyone plays the same deal, draw 1 or draw 3, and the room keeps the board.
// What the race needs of Klondike: the modes, a winnable deal for each, the rules to replay a result on, and a short text for the moves
// (about four characters a move: a race's moves go in the room's log).

import { create, apply, onFoundations, timeScore } from './rules/klondike.js';
import { pickDeal, isWinnable } from './bots/deals.js';
import { UNDO } from '@card/shared/patience/history.js';

export const kind = 'race';

const optionsOf = (mode) => ({ draw: mode === '3' ? 3 : 1, passes: 0 });

export const RACE = {
  modes: [{ id: '1', label: 'Draw 1' }, { id: '3', label: 'Draw 3' }],
  total: 52,
  optionsOf,
  seedOk: (mode, seed) => seed >= 1 && seed <= 2 ** 31 - 1,
  /** A winnable deal for the mode, avoiding the room's earlier ones */
  pickSeed(mode, rng, recent = []) {
    return pickDeal({ draw: Number(mode), passes: 0, recent, rng }).seed;
  },
  winnable: (mode, seed) => isWinnable(seed, Number(mode), 0),
  start: (mode, seed) => create(optionsOf(mode), null, { seed }),
  apply: (s, m) => apply(s, m),
  won: (s) => !!s.won,
  home: (s) => onFoundations(s),
  score: (s, seconds, won) => timeScore(s.points, seconds, won).total,
  label: (race) => `Race ${race.no}: draw ${race.mode}, deal ${race.seed}`,
  encode,
  decode
};

/** Moves as text: d (draw), r (turn the waste over), u (undo), or source and place: wt3, t2f0, t5.3t1 (from the fourth card down) */
export function encode(trail) {
  return trail.map((m) => {
    if (m === UNDO) return 'u';
    if (m.type === 'draw') return 'd';
    if (m.type === 'recycle') return 'r';
    return `${m.src}${m.at !== undefined && m.src[0] === 't' ? `.${m.at}` : ''}${m.dst}`;
  }).join(',');
}

const MOVE = /^(w|t\d|f\d)(?:\.(\d+))?([tf]\d)$/;

export function decode(text) {
  if (!text) return [];
  return text.split(',').map((x) => {
    if (x === 'u') return UNDO;
    if (x === 'd') return { type: 'draw' };
    if (x === 'r') return { type: 'recycle' };
    const m = MOVE.exec(x);
    if (!m) throw new Error(`not a move: ${x}`);
    return { type: 'move', src: m[1], ...(m[2] !== undefined ? { at: Number(m[2]) } : {}), dst: m[3] };
  });
}

/** Solitaire's controller, racing (race-page.js runs it) */
export async function controller(app) {
  const { SolitaireGame } = await import('./play.js');
  return new SolitaireGame(app, { mode: 'race' });
}
