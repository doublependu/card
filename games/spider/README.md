# Spider

Spider solitaire with two packs: build eight runs from the king down to the ace in one suit, and each goes off the table by itself.
One suit (all spades), two (spades and hearts) or four. Deals are random by default, as in most Spider games; in one suit and two you
can ask for winnable deals, each one the solver has won first. Drag a card or a run in one suit, or tap it to send it to its best
place; tap the stock to deal a row. Unlimited undo (each costs a point), a hint from the solver, and the runs' cascade when you win.

Part of [card](../../README.md): one npm workspace, one Cloudflare Worker per game. The shared table, cards, shell, save, lessons and
the patience pieces (`shared/src/patience/`: layout, view, drag, taps, undo, the solver's host, stats, the cascade) are in
[`shared/`](../../shared/API.md); this folder holds only what makes it Spider. There are no robots and no hand: the table has no
seats, and the shared hand stays empty and hidden.

| | |
|---|---|
| `src/rules/spider.js` | The rules as pure functions: `create` (a frozen deal by number), `legal`, `check` (why a move can't be made, in words), `apply` (runs going off, cards turning), `view`, Microsoft's score, `stuck`, `describe`. A card's rank and suit come from its place in the 104 and the suit mode, not its id: one suit has eight A♠. |
| `src/bots/solver.js` | A best-first search with a node budget, on positions packed into bytes. Positions already seen (columns in any order, same-rank same-suit cards alike) are skipped; a suited run is split only to finish a run. |
| `src/bots/hint.js` | Hints: the solver's whole plan (kept, so the next hints are free), or the heuristic in `src/heuristic.js` with its reason. Runs in `bots/worker.js`. |
| `src/bots/seeds.js` | The baked lists: deals 1–3000 in one suit and in two, one bit a deal (won by the solver or not). 1.5 KB, loaded lazily by `bots/deals.js`. Four suits has no list. |
| `src/layout.js` | Ten columns on the shared patience layout, bridge-size cards set closer than Klondike's: about 34 px a column on a 360 px phone. Where the jumbo index would read under 12 px, the faces switch to the big index (`shared/src/cards/faces.js`). |
| `src/view.js` | The table on the shared patience view: the stock over the first column, the eight runs' places over the last eight, the faces for the suit mode. |
| `src/position.js` | Set positions by rank and suit, for the lessons and the tests. |
| `src/play.js` | The controller: the deal, your moves, undo, hints, the clock and score, runs going off, the win, saving after every move, and the race. |
| `src/lessons.js` | Five lessons with Pip: the layout and the goal, runs in one suit, empty columns, the stock, strategy. |
| `src/room.js` | The race in a room: the same deal for everyone, in any suit mode, the moves at about four characters each. |
| `src/game.js` | The definition for the shell: table, menu, rule settings, rules page, stats per suit mode. |
| `tools/` | `bake-seeds` (the deal lists), `sim` and `balance` (the solver, Solid and Novice), `policies` (Solid and Novice), the browser `strategies` for `npm run play`. |

## Rules

Spider follows the standard rules as Microsoft's Spider Solitaire plays them (Pagat has no Spider page):

- 104 cards in ten columns, 6, 6, 6, 6 then 5 in the other six, the top card of each face up. The other 50 are the stock.
- Build down regardless of suit. Only a run in one suit moves together. Any card, or a run in one suit, goes into an empty column.
- The stock deals ten cards, one on each column, but not while a column is empty.
- A run from king to ace in one suit goes off by itself. Eight runs win.
- Score: 500, less a point for every move, deal and undo (a move undone stays paid for), and 100 for each run that goes off.

## Commands

Run from this folder (or with `-w games/spider` from the root):

```sh
npm run dev        # http://localhost:5210
npm test           # rules, scoring, the solver, the deal lists, the layout at every screen, the race, the script players
npm run sim        # DEALS=120 SUITS=1: random deals; no stuck games, every solver win replays, solver ≥ Solid ≥ Novice
npm run balance    # the baked winnable deals: Solid and Novice win rates, and the solver re-checks every baked deal
npm run bake       # COUNT=3000: rebuild src/bots/seeds.js (about 3 minutes on 6 cores)
npm run build      # dist/ (the site) and dist/spider.html (the single-file download)
npm run play -- solid normal 5     # plays through the interface in Chrome; video in recordings/spider/
SUITS=2 DEALS=winnable npm run play -- solid normal 3 phone
npm run lessons    # every lesson finished through the interface (PROFILE=small-phone for another screen)
npm run viewports  # small phone to ultrawide, turning mid-game
npm run mp         # a race room on a local p3p2 server (Docker)
npm run deploy     # build, then wrangler deploy to https://ca9.maize.live (needs your Cloudflare login)
```

`npm run play` takes a difficulty for the shell's sake, but Spider's strategies are players, not difficulties: `novice`, `solid`
(searches the moves it can see for the best line), `learner` (does what Hint says) and `clicker` (taps and drags at random, mixed
runs included).

How they do (`npm run balance`, 300 baked deals each): Solid wins 75% of winnable one-suit deals and 39% of two-suit ones; Novice
22% of one-suit ones. The solver won 2,995 of the first 3,000 one-suit deals and 2,741 of the two-suit ones within its budget (the
baked lists), and `balance` re-checks every one.

## Fork it

Copy this folder to `games/<your-game>/`, change the `name` in `package.json` and `wrangler.jsonc` (and point its `routes` at your
own domain), the title and port in `vite.config.js`, and replace `src/rules`, `src/bots`, `src/play.js` and `src/lessons.js`. A
patience game can keep `src/layout.js` and `src/view.js` as a start: they are thin layers on `shared/src/patience/`.
