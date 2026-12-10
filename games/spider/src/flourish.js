// Spider's win: the shared cascade (shared/src/patience/flourish.js), each run's king first, then the queens and down, round the eight
import { cascade as run, skipCascade, FLOURISH } from '@card/shared/patience/flourish.js';

export { skipCascade, FLOURISH };

export function cascade(table, state, box, opts) {
  const order = [];
  // A run is stored as it left the column, king first
  for (let k = 0; k < 13; k++) for (const r of state.found) if (r[k] !== undefined) order.push(r[k]);
  return run(table, order, box, opts);
}
