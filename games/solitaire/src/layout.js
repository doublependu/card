// Where everything lies, from the screen's size: seven columns with the stock, the waste and four foundations in a row above them. The
// shared patience layout (shared/src/patience/layout.js) does the work; this names Klondike's top row: the stock over the first
// column, the waste over the second (draw 3 fans its top three to the right), the foundations over the last four.

import { CARD_W } from '@card/shared/table/layout.js';
import { tableau } from '@card/shared/patience/layout.js';

export { GAP, ROW_GAP, DOWN_GAP, UP_GAP, MIN_DOWN, MIN_UP, MIN_DEPTH, reserves, spacing, framePoints, ringFor } from '@card/shared/patience/layout.js';

/** Draw 3: the waste's top three cards fan out to the right by this share of a card's width */
export const FAN = 0.3;

/** The shared layout for seven columns, with stock, waste { dx } and found[4] named */
export function computeLayout(dims) {
  const L = tableau({ ...dims, columns: 7 });
  return { ...L, stock: L.top[0], waste: { ...L.top[1], dx: FAN * CARD_W }, found: L.top.slice(3) };
}
