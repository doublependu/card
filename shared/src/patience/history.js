// Undo for a patience game: the states before each move, the moves still in effect (a saved game replays them), and the trail of
// everything done, undos included (a race's result carries it, and an undo counts as a move there).

export const UNDO = 'undo';

export class History {
  constructor() { this.clear(); }

  clear() {
    this.states = [];
    this.moves = [];
    this.trail = [];
  }

  /** A move made from `state` */
  push(state, move) {
    this.states.push(state);
    this.moves.push(move);
    this.trail.push(move);
  }

  /** Takes back the last move: the state before it, or null */
  undo() {
    if (!this.states.length) return null;
    this.moves.pop();
    this.trail.push(UNDO);
    return this.states.pop();
  }

  get length() { return this.states.length; }
}

/**
 * Replays a trail on a state with the game's apply(state, move) → { state, error }: { state, moves (the trail's length), error (the first
 * move that isn't legal, with its index) }. A race checks every result this way.
 */
export function replay(state, trail, apply) {
  const states = [];
  let s = state;
  for (let i = 0; i < trail.length; i++) {
    const m = trail[i];
    if (m === UNDO) {
      if (!states.length) return { state: s, moves: i, error: `move ${i + 1}: an undo with nothing to undo` };
      s = states.pop();
      continue;
    }
    const r = apply(s, m);
    if (r.error) return { state: s, moves: i, error: `move ${i + 1}: ${r.error}` };
    states.push(s);
    s = r.state;
  }
  return { state: s, moves: trail.length, error: null };
}
