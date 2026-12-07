# Merge 1: wave 1 (Big Two, Solitaire, Bridge)

The three games were built side by side in this checkout, each in its own `games/<id>/`. There were no worktrees, because nothing was
committed yet. Each session's summary is `ai/next_0/<id>.md`.

## Shared requests applied

| From | Request | Change |
|---|---|---|
| Big Two 1 | With passing final, the round never ended | `rules/climbing.js`: the round also ends once every other player has passed. Big Two's `closeRound` workaround is removed. There's a new test. |
| Big Two 2 | `plays` signature | `climbing.js` passes `seat`, as API.md says |
| Big Two 3 | `runs()` gave one straight per start rank | `rules/combos.js`: an `all` option gives every suit choice. Big Two still uses its own `fives()`. |
| Big Two 4 | `decompose()` memo per call | `bots/tools.js`: a `memo` option to share one between calls. Big Two keeps its bitmask planner. |
| Big Two 5 | Rows drew in the wrong order | `hand/hand.js` `pose3d` cancels the cards' lean between rows. Big Two's `hand-depth.js` is removed. |
| Big Two 6 | No `warn` class on the plate | `ui/plates.js` sets it, and `ui/style.css` has the amber pulse. Big Two's CSS is removed. |
| Big Two 7 | Plays don't follow a rotation | A note in API.md. Big Two re-places them itself. |
| Solitaire 1 | A drag hook | `render/view-control.js` `attachInput`: `onPress(x, y, e)` may return `{ move, up, cancel }` to own the gesture. `app.js` routes it to `controller.onTablePress(x, y, e)`. Solitaire's capture listeners are replaced by `pressOnTable()`. |
| Solitaire 2 | A band for games without a hand | `table.js`: a `band(stage)` option and `setBand(fn)`. Solitaire still sets its own layout, which also works. |
| Solitaire 3 | `setRing` | `table.setRing(ring, { threshold })`. Solitaire uses it. |
| Solitaire 4 | `noRobots` | `app.js` settings. Solitaire sets it and its CSS hack is removed. |
| Solitaire 5 | Game CSS loaded before shared CSS | `boot.js` imports the shared styles first, so a game's stylesheet now wins on equal specificity. The "sides" control layout wasn't added: Solitaire's own overrides work. |
| Solitaire 6 | The sound unlock | `audio/sound.js` listens in the capture phase, and on `touchend` too |
| Solitaire 7 | Double-tap guard page errors | `app.js` only calls `preventDefault` on a cancelable `touchend` |
| Solitaire 8 | Quiz bubble left up | `tutorial/coach.js` `ask()` hides the bubble on an answer |
| Bridge 1 | No claim | `rules/tricks.js` `claim(state, { seat, tricks, side })`. The `over` event was already sent. Bridge keeps its own claim, which also handles dummy. |
| Bridge 2 | Toasts swallowed taps | `ui/style.css`: `#ui > .toast` has `pointer-events: none` |
| Bridge 3 | `tapTableCard` hit the card above | The test hook's `tablePoint(c)` (from `controller.tablePoint`), used by `lib.tapTableCard` |
| Bridge 4 | A hidden plate came back | `plates.set(seat, null)` keeps it hidden until a `set` with a `name` |
| Bridge 5 | `quiz()` left the bubble up | `tutorial/engine.js` hides it after the right answer |

## Checks after the merge (2026-12-07, this PC: RTX 3060)

- **`npm test` (root):** 169 pass.
- **`npm run build` (root):** all seven games pass their budget and single-file checks. The three wave 2 folders are still placeholders.

  | Game | Before play (gzip) |
  |---|---|
  | Crazy Eights | 204.4 KB |
  | Big Two | 209.7 KB |
  | Solitaire | 211.8 KB |
  | Bridge | 222.1 KB |

- **`npm run deploy -- --dry-run`:** all four built games pass. The placeholders are skipped, since they have no `wrangler.jsonc`.
- **Browser checks:** every one passes in every game:
  - `play -- solid normal 3 laptop` and `play -- clicker easy 2 phone`, with 0 page errors;
  - `lessons`: Crazy Eights 6/6, Big Two 7/7, Solitaire 5/5, Bridge 14/14;
  - `viewports`: 9 profiles, 0 problems.
- **`loadtime`** (median of 3, one game at a time):

  | Game | Laptop | Phone | Slow phone |
  |---|---|---|---|
  | Crazy Eights | 241 ms | 742 ms | 1188 ms |
  | Big Two | 229 ms | 723 ms | 1193 ms |
  | Solitaire | 239 ms | 796 ms | 1234 ms |
  | Bridge | 232 ms | 749 ms | 1195 ms |

- **`perf`** (one game at a time):
  - On the GPU, every game runs at 57-60 fps at every level, with the CPU slowed 1× and 6×. The p95 frame is 16.8 ms, or 33 ms in
    two of 24 runs.
  - In software (SwiftShader), Low runs at 18-19 fps, except Solitaire at 12 fps (its near-top-down view draws more of the table).
    Medium and High run at 5-8 fps.

## Open after merge 1

- **Big Two on a laptop:** your own play lies just above your hand and touches its top edge.
- **Solitaire in software:** Low runs at 12 fps.
- **Swipe selection:** the test harness can't swipe on a touch screen, so it's untested there.
- **Each game's "What's left or weak":** Bridge's pace estimate, Hard sampling 6-40 deals and par for the contract played, Solitaire's
  weak draw-3 strategy and its win cascade, Big Two's empty table on phones.
