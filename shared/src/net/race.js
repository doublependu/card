// A race, for a patience game in a room: everyone plays the same deal, each starting when they're ready, and the room keeps a results
// board. Pure: every page applies the room's log in the server's order (p3p2's log), so every page has the same races and boards. The
// game's own rules replay each result's moves on the seed, so a page can't claim a win or a score its moves don't reach.
//
// Ops: name { name }, race { no, mode, seed } (anyone starts the next race: the log's order decides if two start one at once),
// begin { no } (Start: your clock runs from the server's time of it, through pauses), result { no, won, score, moves } (a win, or giving
// up: the moves are the game's encoded trail, undos included; the time is the server's, from your begin to this), rank { by: 'time' |
// 'score' }, hints { on }.
//
// The game's race module (its room.js) gives:
//   modes: [{ id, label }], seedOk(mode, seed), start(mode, seed) → state, apply(state, move) → { state, error },
//   won(state), home(state) (cards home), total (cards in the deal), score(state, seconds, won, trail) (the trail: every move
//   and undo, for a game whose undo costs points), decode(text) → trail. The game's
//   definition names the rule setting that picks the mode as raceKey (Spider's 'suits'; without it, Solitaire's 'draw').

import { replay } from '../patience/history.js';

/** The races whose move lists stay in the room's state (older ones keep their results without the moves) */
export const KEEP_TRAILS = 12;
/** The longest move list a result may carry, in characters */
export const MAX_TRAIL = 6000;
/** How far over its replayed score a result's claim may be: clocks differ a little */
const slack = (score) => Math.max(10, Math.round(score * 0.05));
/** A result may reach the server this long after the racer finished (a dropped connection holds it back): its claim is checked against the
 * best its moves make at any time in that window */
export const LATE_RESULT_S = 30;

export function createRace(settings = {}, game) {
  return {
    v: 1, kind: 'race',
    settings: {
      mode: game.modes.some((m) => m.id === String(settings.mode)) ? String(settings.mode) : game.modes[0].id,
      rank: settings.rank === 'score' ? 'score' : 'time',
      hints: !!settings.hints
    },
    names: {}, races: [], seq: 0
  };
}

/** Checks a result's moves: { won, score (its moves' score at the server's time), moves (their count), home, why (null when it holds) } */
export function checkResult(game, race, op, seconds) {
  if (typeof op.moves !== 'string' || op.moves.length > MAX_TRAIL) return { won: false, score: 0, moves: 0, home: 0, why: 'its moves are missing' };
  let trail;
  try { trail = game.decode(op.moves); } catch { return { won: false, score: 0, moves: 0, home: 0, why: 'its moves can’t be read' }; }
  const r = replay(game.start(race.mode, race.seed), trail, game.apply);
  const won = game.won(r.state);
  const score = game.score(r.state, seconds, won, trail);
  const out = { won, score, moves: trail.length, home: game.home(r.state) };
  if (r.error) return { ...out, why: `${r.error}` };
  if (op.won && !won) return { ...out, why: 'it claims a win its moves don’t reach' };
  const best = Math.max(score, game.score(r.state, Math.max(0, seconds - LATE_RESULT_S), won, trail));
  if (Number(op.score) > best + slack(best)) return { ...out, why: `it claims ${op.score} points; its moves make ${best} at most` };
  return { ...out, why: null };
}

/** Applies one op: { net, error } (an op that doesn't fit is refused and changes nothing) */
export function raceApply(prev, op, { pid, ts, seq = prev.seq + 1 }, game) {
  const refuse = (error) => ({ net: { ...prev, seq }, error });
  if (!op || typeof op !== 'object') return refuse('not an op');
  const race = Number.isInteger(op.no) ? prev.races[op.no - 1] : null;
  switch (op.t) {
    case 'name': {
      const name = String(op.name ?? '').trim().slice(0, 24);
      if (!name) return refuse('no name');
      return { net: { ...prev, seq, names: { ...prev.names, [pid]: name } }, error: null };
    }
    case 'race': {
      if (op.no !== prev.races.length + 1) return refuse('that race has started already');
      const mode = String(op.mode);
      if (!game.modes.some((m) => m.id === mode)) return refuse('no such mode');
      if (!Number.isInteger(op.seed) || !game.seedOk(mode, op.seed)) return refuse('no such deal');
      const races = prev.races.map((r, i) => (i < prev.races.length + 1 - KEEP_TRAILS ? dropTrails(r) : r));
      races.push({ no: op.no, mode, seed: op.seed, by: pid, ts, begins: {}, results: {} });
      return { net: { ...prev, seq, races, settings: { ...prev.settings, mode } }, error: null };
    }
    case 'begin': {
      if (!race) return refuse('no such race');
      if (race.begins[pid] !== undefined) return refuse('already begun');
      return { net: { ...prev, seq, races: put(prev.races, { ...race, begins: { ...race.begins, [pid]: ts } }) }, error: null };
    }
    case 'result': {
      if (!race) return refuse('no such race');
      const began = race.begins[pid];
      if (began === undefined) return refuse('not begun');
      if (race.results[pid]) return refuse('already finished');
      const seconds = Math.max(0, (ts - began) / 1000);
      const c = checkResult(game, race, op, seconds);
      const result = {
        won: !c.why && c.won, claimed: { won: !!op.won, score: Number(op.score) || 0 }, score: c.why ? 0 : c.score,
        moves: c.moves, home: c.home, seconds, ts, dropped: c.why, trail: c.why ? null : op.moves
      };
      return { net: { ...prev, seq, races: put(prev.races, { ...race, results: { ...race.results, [pid]: result } }) }, error: null };
    }
    case 'rank':
      return { net: { ...prev, seq, settings: { ...prev.settings, rank: op.by === 'score' ? 'score' : 'time' } }, error: null };
    case 'hints':
      return { net: { ...prev, seq, settings: { ...prev.settings, hints: !!op.on } }, error: null };
    default:
      return refuse(`unknown op ${op.t}`);
  }
}

const put = (races, race) => races.map((r) => (r.no === race.no ? race : r));
const dropTrails = (race) => ({ ...race, results: Object.fromEntries(Object.entries(race.results).map(([p, r]) => [p, { ...r, trail: null }])) });

/**
 * A race's board, in order: [{ pid, name, status: 'won' | 'out' (gave up) | 'racing' | 'ready' (here, not started) | 'dropped', seconds,
 * score, moves, home, why }]. Ranked by time: wins by time, then everyone else by score; by score: all finished by score (a win first on a
 * tie), then the rest. Racers still going come next (most cards home first), then dropped results. live(pid) → { home, moves } from
 * presence, for racers still going; now: the server's time, for their clocks.
 */
export function board(net, race, { live = () => null, now = 0, here = [] } = {}) {
  if (!race) return [];
  const rows = [];
  const pids = new Set([...Object.keys(race.begins), ...here]);
  for (const pid of pids) {
    const name = net.names[pid] ?? 'A player';
    const r = race.results[pid];
    if (r) {
      rows.push({ pid, name, status: r.dropped ? 'dropped' : r.won ? 'won' : 'out', seconds: r.seconds, score: r.score, moves: r.moves, home: r.home, why: r.dropped });
    } else if (race.begins[pid] !== undefined) {
      const p = live(pid);
      rows.push({ pid, name, status: 'racing', seconds: Math.max(0, (now - race.begins[pid]) / 1000), score: null, moves: p?.moves ?? 0, home: p?.home ?? 0, why: null });
    } else rows.push({ pid, name, status: 'ready', seconds: null, score: null, moves: 0, home: 0, why: null });
  }
  const order = { won: 0, out: 1, racing: 2, ready: 3, dropped: 4 };
  const byScore = net.settings.rank === 'score';
  rows.sort((a, b) => {
    const fa = a.status === 'won' || a.status === 'out', fb = b.status === 'won' || b.status === 'out';
    if (byScore && fa && fb) return b.score - a.score || order[a.status] - order[b.status] || a.seconds - b.seconds;
    if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
    if (a.status === 'won') return a.seconds - b.seconds;
    if (a.status === 'out') return b.score - a.score;
    if (a.status === 'racing') return b.home - a.home;
    return a.name.localeCompare(b.name);
  });
  return rows;
}

/** m:ss */
export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
