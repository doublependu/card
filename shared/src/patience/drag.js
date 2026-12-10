// Dragging a card or a run on a patience table: the cards follow the pointer, raised so they cast a shadow, keeping their spacing, and
// on release drop on the nearest legal place if it's close enough. The game says which moves the held cards have and where each lands;
// this does the following and the choosing. Starting and ending one goes through input.js's pressOnTable.

import { FELT_Y, CARD_W, CARD_T } from '../table/layout.js';
import { RAISE } from './view.js';

/** How far from a place a drop still lands there, in card widths */
export const DROP_REACH = 1.6;

export class Drag {
  /** view: the PatienceView; hit: { cards } (the card taken and those on it); (x, y): the press; moves: the held cards' legal moves */
  constructor(view, hit, x, y, moves) {
    const deck = view.table.deck;
    const base = deck.pose(hit.cards[0]).pos.clone();
    const grab = view.floorAt(x, y, FELT_Y + RAISE) ?? base.clone();
    this.view = view;
    this.hit = hit;
    this.moves = moves;
    this.offsets = hit.cards.map((c) => deck.pose(c).pos.clone().sub(base));
    this.grab = base.clone().sub(grab).setY(0);
    this.at = null;
  }

  /** The cards follow the pointer */
  move(x, y) {
    const p = this.view.floorAt(x, y, FELT_Y + RAISE);
    if (!p) return;
    const deck = this.view.table.deck;
    this.hit.cards.forEach((c, k) => {
      const pos = p.clone().add(this.grab).add(this.offsets[k]);
      pos.y = FELT_Y + RAISE + k * CARD_T * 3;
      deck.set(c, { pos, scale: 1 });
    });
    this.at = p.clone().add(this.grab);
  }

  /**
   * The move whose place is nearest where the cards are, if it's within reach, else null. place(move) → { x, z, top }: where the first
   * card would land, and for a column with cards in it the z of its first card (a column takes a card dropped anywhere along it).
   */
  drop(place) {
    const at = this.at;
    if (!at) return null;
    let best = null, bestD = Infinity;
    for (const m of this.moves) {
      const land = place(m);
      const dz = land.top === undefined ? at.z - land.z : at.z < land.top ? land.top - at.z : at.z > land.z ? at.z - land.z : 0;
      const dist = Math.hypot(at.x - land.x, dz);
      if (dist < bestD) { bestD = dist; best = m; }
    }
    return best && bestD < CARD_W * DROP_REACH ? best : null;
  }
}
