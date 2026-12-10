// Auto-complete: once the game says the rest can go up by themselves, they do, one at a time, each waiting for the last to land (and for
// a pause). ctl: the controller (gate(), play(move, { quick }), state); next(state): the next move up, or null when there's none.

export async function autoComplete(ctl, next, { limit = 400 } = {}) {
  for (let guard = 0; guard < limit; guard++) {
    await ctl.gate();
    const m = next(ctl.state);
    if (!m) return;
    await ctl.play(m, { quick: true });
  }
}
