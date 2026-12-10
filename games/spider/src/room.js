// Spider in a room is a race (shared/src/net/race.js): everyone plays the same deal, in one suit, two or four, and the room keeps the
// board. What the race needs of Spider: the modes, a deal for each (winnable for one suit and two, from the baked lists; four-suit deals
// aren't checked), the rules to replay a result on, and a short text for the moves (about four characters a move: a race's moves go in
// the room's log). The game's definition names the suits setting as the race's mode (raceKey).

import { create, apply, home, score, suitsLabel } from './rules/spider.js';
import { pickDeal, isWinnable } from './bots/deals.js';
import { UNDO } from '@card/shared/patience/history.js';

export const kind = 'race';

const optionsOf = (mode) => ({ suits: Number(mode) === 4 ? 4 : Number(mode) === 2 ? 2 : 1 });

export const RACE = {
  modes: [{ id: '1', label: 'One suit' }, { id: '2', label: 'Two suits' }, { id: '4', label: 'Four suits' }],
  total: 104,
  optionsOf,
  seedOk: (mode, seed) => seed >= 1 && seed <= 2 ** 31 - 1,
  /** A winnable deal for one suit or two, avoiding the room's earlier ones; a random deal for four */
  pickSeed(mode, rng, recent = []) {
    return pickDeal({ suits: Number(mode), recent, rng }).seed;
  },
  winnable: (mode, seed) => isWinnable(seed, Number(mode)),
  start: (mode, seed) => create(optionsOf(mode), null, { seed }),
  apply: (s, m) => apply(s, m),
  won: (s) => !!s.won,
  home: (s) => home(s),
  /** Spider's own score (the clock doesn't change it): every move and undo in the trail costs a point */
  score: (s, seconds, won, trail = null) => score(s, trail ? trail.length : s.moves),
  label: (race) => `Race ${race.no}: ${suitsLabel(race.mode)}, deal ${race.seed}`,
  encode,
  decode
};

/** Moves as text: d (a deal from the stock), u (undo), or the column taken from, the index of the first card taken, the column it goes to: 3127 (column 3, from its 13th card, to column 7) */
export function encode(trail) {
  return trail.map((m) => {
    if (m === UNDO) return 'u';
    if (m.type === 'deal') return 'd';
    return `${m.src.slice(1)}${m.at}${m.dst.slice(1)}`;
  }).join(',');
}

const MOVE = /^(\d)(\d{1,3})(\d)$/;

export function decode(text) {
  if (!text) return [];
  return text.split(',').map((x) => {
    if (x === 'u') return UNDO;
    if (x === 'd') return { type: 'deal' };
    const m = MOVE.exec(x);
    if (!m) throw new Error(`not a move: ${x}`);
    return { type: 'move', src: `t${m[1]}`, at: Number(m[2]), dst: `t${m[3]}` };
  });
}

/** Spider's controller, racing (race-page.js runs it) */
export async function controller(app) {
  const { SpiderGame } = await import('./play.js');
  return new SpiderGame(app, { mode: 'race' });
}
