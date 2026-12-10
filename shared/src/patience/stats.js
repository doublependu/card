// Stats per mode for a patience game (Klondike: draw 1 and draw 3; Spider: one, two or four suits), in the shared save: games, wins,
// wins in a row and the best run, the best score, the fastest win and its moves, each key ending in the mode (games1, wins3, fastTimeS2),
// and a list of the last games for the score sheet.

import { loadSave, bumpStats, storeSave } from '../save.js';

export const RECENT = 30;

/** The last games, newest first: [{ d (mode), n (deal), r (random), w (won), s (score), t (seconds), m (moves), up (cards home), at }] */
export function recentGames() {
  const stats = loadSave().stats;
  if (!Array.isArray(stats.recent)) stats.recent = [];
  return stats.recent;
}

/** A finished game: its mode, and { won, score, seconds, moves, deal, random, home } */
export function recordGame(mode, { won, score, seconds, moves, deal = 0, random = false, home = 0 }) {
  const stats = loadSave().stats;
  const patch = { played: 1, won: won ? 1 : 0, [`games${mode}`]: 1, [`wins${mode}`]: won ? 1 : 0 };
  if (won) Object.assign(patch, { [`bestScore${mode}`]: score, [`fastTime${mode}`]: Math.max(1, Math.floor(seconds)), [`fastMoves${mode}`]: moves });
  bumpStats(patch);
  stats[`streak${mode}`] = won ? (stats[`streak${mode}`] ?? 0) + 1 : 0;
  stats[`bestStreak${mode}`] = Math.max(stats[`bestStreak${mode}`] ?? 0, stats[`streak${mode}`]);
  const recent = recentGames();
  recent.unshift({ d: mode, n: deal, r: random ? 1 : 0, w: won ? 1 : 0, s: score, t: Math.round(seconds), m: moves, up: home, at: Date.now() });
  recent.length = Math.min(recent.length, RECENT);
  storeSave();
}

/** The stats' starting values for a game's modes */
export const modeStats = (modes) => Object.fromEntries(modes.flatMap((m) => [[`games${m}`, 0], [`wins${m}`, 0], [`streak${m}`, 0], [`bestStreak${m}`, 0]]));

/** The Stats page's rows for each mode: [[mode, label]], clock(seconds) → text */
export function modeRows(s, modes, clock) {
  const pct = (won, games) => (games ? ` (${Math.round((100 * won) / games)}%)` : '');
  return modes.flatMap(([m, label]) => [
    [`${label}: games`, s[`games${m}`] ?? 0],
    [`${label}: wins`, `${s[`wins${m}`] ?? 0}${pct(s[`wins${m}`] ?? 0, s[`games${m}`] ?? 0)}`],
    [`${label}: wins in a row`, `${s[`streak${m}`] ?? 0} (best ${s[`bestStreak${m}`] ?? 0})`],
    [`${label}: fastest win`, s[`fastTime${m}`] ? clock(s[`fastTime${m}`]) : '–'],
    [`${label}: best score`, s[`bestScore${m}`] ?? '–']
  ]);
}
