// Klondike's win: the shared cascade (shared/src/patience/flourish.js), kings first, then the queens and down, round the four foundations
import { cascade as run, skipCascade, FLOURISH } from '@card/shared/patience/flourish.js';

export { skipCascade, FLOURISH };

export function cascade(table, state, box, opts) {
  const order = [];
  for (let k = 12; k >= 0; k--) for (let s = 0; s < 4; s++) if (state.found[s][k] !== undefined) order.push(state.found[s][k]);
  return run(table, order, box, opts);
}
