// Drag and drop, and taps, on the table, through the shared gesture hook: the app hands a first press on the canvas to the controller's
// onTablePress(x, y, event), and a press that lands on a card or the stock is kept here, away from the camera's pan and taps. A press
// that moves more than a few pixels drags (the card and the cards on it follow the pointer, raised so they cast a shadow) and drops on the
// nearest legal place; one that doesn't is a tap. Presses anywhere else go on to the shared handler (pinch, wheel, zoom). Mouse, pen and
// touch alike, through pointer events.

const DRAG_PX = 6;

/**
 * game: the controller, which answers hit(x, y), and handles tap(hit), dragStart(hit, x, y), dragMove(x, y), dragEnd(x, y), dragCancel().
 * Returns the gesture's handler, or null to leave the press to the shared input.
 */
export function pressOnTable(game, x, y, e) {
  if (e?.button !== undefined && e.button > 0) return null;
  const hit = game.hit(x, y);
  if (!hit) return null;
  let dragging = false;
  return {
    move(mx, my) {
      if (!dragging) {
        if (Math.hypot(mx - x, my - y) < DRAG_PX || !hit.cards) return;
        dragging = game.dragStart(hit, x, y);
        if (!dragging) return;
      }
      game.dragMove(mx, my);
    },
    up(ux, uy) {
      if (dragging) game.dragEnd(ux, uy);
      else game.tap(hit);
    },
    cancel() {
      if (dragging) game.dragCancel();
    }
  };
}
