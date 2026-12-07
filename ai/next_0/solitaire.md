# Solitaire, Klondike (Part 5)

Built in `games/solitaire/` of this checkout. Nothing is committed. I added no files outside the folder (none in `shared/src/`),
edited no shared or root file, and added no dependencies.

## What's in

- **Rules** (`src/rules/klondike.js`, pure functions):
  - Klondike with draw 1 (the default) or draw 3. In draw 3 only the waste's top card plays.
  - Passes through the stock: unlimited, 3 or 1.
  - Windows-standard scoring:
    - waste to tableau +5, waste to foundation +10, tableau to foundation +10;
    - turning a card over +5;
    - foundation back to tableau −15;
    - turning the waste over −100 in draw 1, and −20 in draw 3 from the fourth pass on;
    - the score never goes below 0;
    - the timer takes 2 points every 10 s, and a win over 30 s earns 700,000 ÷ seconds (`timeScore`).
  - Also a timer, a move count, `canAutoComplete`, `stuck`, and `describe` for hints and Why?.
- **Settings** (rule settings in the shell):
  - Draw 1 or 3.
  - Passes: unlimited, 3 or 1.
  - Deals: Winnable or Random. Winnable deals come from the baked list and match the passes setting, so with 1 pass you only get
    deals the solver won in one pass.
  - The Robots row is hidden, because there are none.
- **Solver** (`src/bots/solver.js`):
  - A depth-first search with pruning:
    - safe cards go up automatically;
    - the stock is walked as single "draw to card k" moves;
    - only the first empty column is tried;
    - a king already at the bottom of a column never moves to another empty one;
    - a run moves only if that turns a card, empties a column for a king, or uncovers a card that can go up;
    - there is a transposition table.
  - It has a node budget and returns `won`, `exhausted` or neither.
  - Hints run it in the worker (`bots/worker.js` through `createRobotHost`) with a budget of 150k nodes, or 50k on the main thread in
    the single file. The winning plan is kept, so later hints cost nothing.
  - When the budget runs out, hints fall back to the heuristic in `src/heuristic.js`. It gives a reason and adds "I can't see a sure
    win from here, though".
- **Deals** (`tools/bake-seeds.mjs` → `src/bots/seeds.js`, 2.4 KB, loaded lazily):
  - The baker solved deals 1–2400 for draw 1 and 1–2700 for draw 3, and classed each one as won within 1 pass, within 3, with
    unlimited passes, or not won.
  - Draw 1: 2011 winnable, 1684 within 3 passes, 345 within 1.
  - Draw 3: 2031 winnable, 1420 within 3 passes, 73 within 1.
  - Random deals use seeds past the baked range.
  - A URL `?seed=` forces a deal.
- **Table**:
  - The table is set to `seats: 0, closed: true, palette: 'knit'`, with `cardSize: 'poker'`.
  - `src/layout.js` gives a near-top-down pitch (87° upright, 84° landscape) and the table's `fitPoints`.
  - The shared Hand is empty and hidden.
  - The version tag is bottom-left.
- **Layout** (`src/layout.js`):
  - Seven columns fill the width. On a 390 px phone a card is about 50 px wide, and its corner index is about 14.5 px.
  - The face-down and face-up spacing closes up step by step, so a long column never leaves the screen.
  - It keeps clear bands for the controls:
    - an upright phone has the score line and the corner buttons in a row at the top, and the actions along the bottom;
    - landscape and desktop have the actions down the left, the score line at the bottom left, and the corner buttons down the right.
  - The pillow ring is resized to the layout.
- **Input** (`src/input.js`, mouse and touch):
  - Capture-phase pointer listeners on the canvas take a press only when it lands on a draggable card, the stock or an empty place.
    Every other press passes through to the shared handler (camera pan when zoomed, plain taps).
  - A drag carries the card or run raised with a shadow. Dropping it picks the nearest legal place; a column takes it anywhere along
    its length. An illegal drop flies back.
  - A tap on a card with nowhere to go shakes it, and a toast says so.
  - A tap sends a card to its best place, foundation first, then a column that has cards. A tap on the stock draws or recycles, and is
    queued if cards are still moving.
  - Keys: D or Space draws, U undoes, H hints, A finishes, N starts a new deal.
- **Controller** (`src/play.js`):
  - Unlimited undo.
  - Hint from the solver, shown as a glow plus Pip's line, for example "I can see a way to win from here, 90 card moves away".
  - Finish (auto-complete) appears once every card is face up.
  - The score, time and moves line.
  - The game is saved after every move, and the menu offers to resume.
  - New deal on a game in progress asks first ("Give up this deal?", with Keep playing), because it counts as a loss.
  - When no move helps, Pip says so.
- **Win**: the foundations' cards rise and cascade (`src/flourish.js`: bouncing flights with trails and sparks). A tap skips it. Then
  comes the result card, with Why? (`src/explain.js`) and the score sheet.
- **Stats per draw mode**: games, wins with the win %, wins in a row with the best run, fastest win, and best score. Fewest moves and
  the last 30 games are recorded too, but not shown.
- **Five lessons with Pip**, each on a set position:
  1. The layout and the goal.
  2. Building down.
  3. The foundations.
  4. The stock and draw 3.
  5. Strategy, ending with Finish and the cascade.
- **Test hook**: `visible()` shows only what a player sees:
  - the face-up cards with their screen rects;
  - how many cards are face down in each column (never which cards);
  - the stock's count;
  - the waste's top 3 cards and its count;
  - the foundations' tops;
  - the legal moves, where a tap would send each card, the score, the clock and the layout.
- **Tools**:
  - `tools/sim.mjs` and `tools/balance.mjs`.
  - `tools/policies.mjs` holds two players that see only what a player sees:
    - Novice plays the first good-looking move;
    - Solid looks 4 moves ahead over the known cards and remembers what went by in the stock.
  - `tools/strategies.mjs` provides `start`, `myTurn`, `dealt`, `viewportProblems`, `lessonMove`, and the strategies `novice`,
    `solid`, `clicker` and `learner`.
- **Files**: `src/game.js`, `src/main.js`, `wrangler.jsonc` (name `solitaire`) and `README.md`.

## Measured (2026-12-07)

- **`npm test`** (from `games/solitaire/`): 39 pass. The tests cover:
  - the deal, every move type, the stock in draw 1 and draw 3, the passes limit, winning and auto-complete, `stuck`;
  - scoring, the recycle costs and `timeScore`;
  - what a player sees (never a face-down card or the stock);
  - invariants over random games: every legal move applies, always 52 cards, points never negative;
  - solver wins that replay through the rules, the pass limit, the budget, a dead position searched out;
  - the hint plan and its heuristic fallback;
  - the deal list (counts, nesting classes, encoding, picking);
  - the layout at every viewport (on screen, index ≥ 12 px, about 50 px a column at 390 px, the bands, spacing closing up so the
    longest column ends above the bottom);
  - Novice and Solid only making legal moves, and every game ending;
  - Why?.
- **`npm run build`**: **211.8 KB gzip before play** (budget 260 KB). Lazy chunks: deals 1.8 KB, hint 2.6 KB, worker 5.1 KB, lessons
  3.8 KB, Pip 1.4 KB, lesson engine 1.1 KB. The single-file check passes.
- **`npm run sim`** (200 random deals per mode, solver budget 60k): no stuck games, and every solver win replays (18.8 s).

  | Draw | Solver | Solid | Novice | Moves a game |
  |---|---|---|---|---|
  | 1 | 82.0% | 52.0% | 5.0% | 128 |
  | 3 | 73.0% | 13.5% | 1.5% | 62 |

  The solver's figures are the share of random deals it wins within a 60k-node budget, so they are a floor on how many deals can be
  won.
- **`npm run balance`** (88 s, 6 workers):

  | Draw | Deals (winnable, baked) | Solid | Novice | Target |
  |---|---|---|---|---|
  | 1 | 400 | 62.5% | 4.5% | Solid most, Novice some: met |
  | 3 | 400 | 17.3% | 0.5% | no target |

  The solver re-checked every baked deal in its claimed class and replayed each win under those passes: 2011 deals for draw 1 and 2031
  for draw 3, and every one wins.
- **`npm run play`**: all runs had **0 page errors**. Wins out of the hands played:

  | Run | Phone | Laptop |
  |---|---|---|
  | `solid normal 5` | 5 hands, 1 won (earlier runs: 4, 3) | 5 hands, 0 won on the very last build (earlier runs: 4, 3, 3) |
  | `clicker easy 3` | 3 hands, run twice | 3 hands |

  Deals are picked at random from the winnable list, so Solid's wins vary from run to run. Over the seven recorded Solid runs it won 18 of 35
  (51%), against 62% in balance.

  I checked the two bad runs in node. The browser games match Solid's node games move for move: the same deals give the same results
  and the same move counts (1123 lost in 178 moves, 930 in 199, 1651 in 141, 140 in 140; 92, 696, 633 and 1497 won). So the losses
  come from the deals, not from the interface.

  Solid's wins took 0:20–0:30 and 150–220 moves.

  The phone clicker used to log 23 page errors: "Ignored attempt to cancel a touchend event with cancelable=false". The cause was the
  shared double-tap guard (shared request 7). `src/input.js` now works around it.

- **`npm run lessons`**: 5/5 finished, three times in a row (the last run on the final build):

  | Lesson | Time |
  |---|---|
  | layout | 1.7 s |
  | build | 12.1 s |
  | foundations | 11.8 s |
  | stock | 11.7 s |
  | strategy | 15.6 s |

  The layout lesson is short because it is mostly Pip talking, with two moves (a draw and the ace up). I checked that it runs every
  step.

- **`npm run viewports`**: 9 profiles, **0 problems**. It covers small phone to ultrawide, turning mid-game, and the game's own checks
  (columns, stock, waste and foundations on screen; index ≥ 12 px; nothing under a button, the score line or the version tag).
- **`npm run look`**: I looked at every screenshot. I also took my own: the hint on laptop, phone and phone landscape, a drag held
  mid-way, and the cascade and the result card. Fixes that came out of looking:
  - Pip's hint bubble sat over the score line on the laptop, and over the cards in phone landscape. The score line (at a low weight)
    and the corner buttons are now in `avoidRects`, so Pip takes the empty corner on a laptop. In phone landscape there is no empty
    corner, so Pip now covers the score line rather than the cards.
  - The result card in a lesson said "all 52 cards home in 0:00" (the clock doesn't run in lessons). Lessons now leave out the time,
    and the clock line in Why?.
  - "Your fastest" could show a second more than this game's time, because the record rounded and the clock floors. Both floor now.
  - A play run showed a win at "0:30" that still got the time bonus for a win over 30 seconds (it was 30.4 s). `timeScore` now counts
    whole seconds, as the clock shows them, and there is a test for it.
  - Earlier, the phone corner buttons ignored the game CSS. Overrides now use a `#ui` prefix.
- **`npx wrangler deploy --dry-run`**: passes ("Total Upload: 0.31 KiB", no bindings).
- **Not run**: `npm run perf` and `npm run loadtime`, as the brief says. The layout is one InstancedMesh deck, the same as the other
  games.

Screenshots are in `ai/next_0/solitaire/`. The full sets are in `recordings/solitaire/`.

## What's left or weak

- **Solid in draw 3 is weak**: 17% of winnable deals, against 62% in draw 1. It looks 4 moves ahead over known cards, but draw 3 needs
  planning across the stock's order. That makes Solid a fair "careful human" in draw 1 and a poor one in draw 3. The solver itself wins
  73% of random draw-3 deals.
- **Taps while cards are flying**: a tap on a card (not the stock) during a move's animation is dropped. Stock taps are queued.
- **The cascade**: its cards come to rest in a heap below the columns before the result card appears. That's fine, but a fade or a
  re-stack would be tidier.
- **Hints on a hard position**: if the worker's solver uses up its budget (150k nodes, about 1–2 s), the hint is the heuristic's move,
  which may not lead to a win. Pip says so ("I can't see a sure win from here, though").
- **The seed file is smaller than planned**: 2.4 KB rather than ~8 KB. Seeds are implicit (deal n is seed n) and each needs only a
  2-bit class, so the list packs tightly.
- **The lessons**: a stale quiz bubble used to stay up while the next position was dealt, and the harness's next click hit it as it was
  replaced. `play()` in `src/lessons.js` now hides the bubble before each lesson deal. See shared request 8.

## Shared requests

1. **A drag hook for table games.** In `shared/src/app.js` and `shared/src/render/view-control.js` (`attachInput`), the app routes
   only taps (`onTableTap`), and a drag pans the camera when zoomed in. Solitaire works around this with capture listeners on the
   canvas and `stopImmediatePropagation`. Proposed change: before the camera takes a press, ask the controller for an optional
   handler and hand it the gesture if one comes back.
   ```js
   // attachInput, on pointerdown:
   const own = onPress?.(x, y, e);
   if (own) { capture(e.pointerId); route move/up/cancel to own.move(x, y), own.up(x, y), own.cancel(); return; }
   // app.js: onPress: (x, y, e) => this.game?.onTablePress?.(x, y, e)
   ```
   `onTablePress` would return `{ move, up, cancel }` or null. The shared code would keep the pointer capture, the drag threshold and
   the touch-action handling, and `src/input.js` would shrink to the game's own hit test.
2. **`shared/src/table/table.js`: a band option for games without a hand.** `band()` sizes the camera's band from `hand.bandTop()` and
   `plates.band`. Solitaire has neither, so it calls `stage.setLayout` itself (`src/view.js`). Proposed change: a `table.band` option,
   a function `(stage) => ({ yMin, yMax, xMin, xMax })` used in place of the computed band, or a `setBand(fn)` method.
3. **`shared/src/table/table.js`: `setRing(ring)`.** The pillow ring is fixed when the table is built. Solitaire changes it with the
   aspect, so it sets `table.ring` and calls `rebuildPillows(0)`, which reaches into internals. Proposed change: a public
   `setRing(ring)` that rebuilds only when the change is more than a few percent.
4. **`shared/src/app.js` (settings): `def.noRobots`.** The Robots row (line 288) shows for every game. Solitaire hides it with
   `.setting:has([data-setting^="difficulty="]) { display: none }`. Proposed change:
   `this.def.noRobots ? null : row('Robots', ...)`, matching `noShuffle`.
5. **Shared CSS: a control layout for games with no plates and no hand.** The corner buttons and the action bar assume a hand at the
   bottom. Solitaire moves them with `#ui`-prefixed overrides, because the game CSS loads before the shared CSS and needs the extra
   specificity. Proposed change: a `def.controls: 'sides'` option, or a body class such as `layout-sides`. It would put the actions
   down the left and the corner buttons down the right in landscape, and in a top row on upright phones. Or load the game CSS after
   the shared CSS.
6. **`shared/src/audio/sound.js`: the unlock in the capture phase.** `unlock` listens for `pointerdown` on `window` in the bubble
   phase. A game that stops a press on the canvas (as drag and drop must) keeps the audio context suspended until some other press.
   Proposed change: `window.addEventListener('pointerdown', unlock, { passive: true, capture: true })`, and the same for `keydown` and
   `touchend`.
7. **`shared/src/app.js` (line 95): the double-tap guard must check `e.cancelable`.** Chrome marks some touch sequences uncancelable,
   for example after a touchmove that scrolled or dragged. `preventDefault()` on such a `touchend` logs "Ignored attempt to cancel a
   touchend event with cancelable=false" as a page error. The phone clicker hit 23 of these. Solitaire stops non-cancelable touchends
   on its canvas from bubbling to the guard. Proposed change:
   ```diff
   - if (now - lastTouch < 300 && (e.target === stage.canvas || ...)) e.preventDefault();
   + if (e.cancelable && now - lastTouch < 300 && (e.target === stage.canvas || ...)) e.preventDefault();
   ```
8. **`shared/src/tutorial/coach.js`: `ask()` leaves the answered bubble up.** After an answer, the quiz's text and buttons stay on
   screen until the next `say`. In a lesson that deals a new position next, the player (and the lessons script) sees a live-looking
   quiz for a second or two. A click on it can land while the bubble is being replaced, which made `npm run lessons` time out.
   Proposed change: hide the bubble, or disable the answer buttons, when an answer is chosen:
   `onclick: () => { this.pending = null; this.hideBubble(); resolve(i); }`.
