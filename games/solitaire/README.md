# Solitaire

Klondike: build all four suits up from the ace to the king. Draw one or draw three, one, three or unlimited passes through the stock,
and by default every deal is one the solver has won first. Drag a card or a run, or tap it to send it to its best place; unlimited
undo, a hint from the solver, auto-complete once every card is face up, and the foundations' cascade when you win.

Part of [card](../../README.md): one npm workspace, one Cloudflare Worker per game. The shared table, cards, shell, save and lessons
are in [`shared/`](../../shared/API.md); this folder holds only what makes it Solitaire. There are no robots and no hand: the table has
no seats, and the shared hand stays empty and hidden.

| | |
|---|---|
| `src/rules/klondike.js` | The rules as pure functions: `create`, `legal`, `check`, `apply`, `view`, the Windows-standard scoring, `timeScore`, `canAutoComplete`, `stuck`. |
| `src/bots/solver.js` | Depth-first search with pruning (safe cards go up by themselves, stock cards as single moves, only the first empty column) and a transposition table. |
| `src/bots/hint.js` | Hints: the solver's whole plan (kept, so the next hints are free), or the heuristic in `src/heuristic.js` with its reason. Runs in `bots/worker.js`. |
| `src/bots/seeds.js` | The baked deal list: deals 1–2400 (draw 1) and 1–2700 (draw 3), each classed won within one pass, three, unlimited, or not won. 2.4 KB, loaded lazily by `bots/deals.js`. |
| `src/layout.js` | Where everything lies for a screen size: seven columns about 50 px apiece on a 390 px phone, closing up their spacing so a long column never runs off the screen. |
| `src/view.js` | The camera's framing, the pillows' ring, the empty places' outlines and the cards' poses. `src/input.js` is drag and drop and taps. |
| `src/play.js` | The controller: the deal, your moves, undo, hints, auto-complete, the clock and score, the win, saving after every move. |
| `src/lessons.js` | Five lessons with Pip on set positions. |
| `src/game.js` | The definition for the shell: table, menu, rule settings, rules page, stats per draw mode. |
| `tools/` | `bake-seeds` (the deal list), `sim` and `balance` (the solver, Solid and Novice), the browser `strategies` for `npm run play`. |

## Commands

Run from this folder (or with `-w games/solitaire` from the root):

```sh
npm run dev        # http://localhost:5203
npm test           # rules, scoring, the solver, the deal list, the layout at every screen, the script players
npm run sim        # DEALS=200: random deals; no stuck games, every solver win replays, solver > Solid > Novice
npm run balance    # the baked winnable deals: Solid and Novice win rates, and the solver re-checks every baked deal
npm run bake       # COUNT1=2400 COUNT3=2700: rebuild src/bots/seeds.js (about 5 minutes on 6 cores)
npm run build      # dist/ (the site) and dist/solitaire.html (the single-file download)
npm run play -- solid normal 5     # plays through the interface in Chrome; video in recordings/solitaire/
npm run lessons    # every lesson finished through the interface
npm run viewports  # small phone to ultrawide, turning mid-game
npm run deploy     # build, then wrangler deploy to https://ca2.maize.live (needs your Cloudflare login)
```

`npm run play` takes a difficulty for the shell's sake, but Solitaire's strategies are players, not difficulties: `novice`, `solid`
(looks four moves ahead), `learner` (does what Hint says) and `clicker` (taps and drags at random).

## Fork it

Copy this folder to `games/<your-game>/`, change the `name` in `package.json` and `wrangler.jsonc` (and point its `routes` at your
own domain), the title and port in `vite.config.js`, and replace `src/rules`, `src/bots`, `src/play.js` and `src/lessons.js`. A
patience game can keep `src/layout.js`, `src/view.js` and `src/input.js` as a start: a table with no seats, seen from above, with
drag and drop.
