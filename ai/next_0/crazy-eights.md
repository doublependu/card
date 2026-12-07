# Base and Crazy Eights (Parts 1-3)

Built in this checkout. Nothing is committed.

## What's in

- **The workspace (Part 1).**
  - Root `package.json` with `workspaces: ["shared", "games/*"]` and the dev tools: vite, vite-plugin-singlefile, playwright-core
    and wrangler. three 0.187.0 is pinned in `shared/`.
  - Seven game folders, with ports 5201-5207.
  - `shared/vite.js` (`makeConfig`) and the shared loading screen (`shared/loading.html`), which has the fork, Maize.Live and
    download links and the `v.<4-char commit>` tag. It writes `dist/_headers` and builds the single file into `dist/<id>.html`.
  - The tools: `dev`, `each`, `deploy-all`, `predeploy`, `check-budget`, `check-dist`, `perf`, `loadtime` and `play/*`
    (`lib`, `run`, `lessons`, `viewports`, `look`, `reel`).
  - Recordings go to `recordings/<id>/` in the main checkout.
- **The shared code (Part 2).**
  - **Renderer:** the renderer, cards, atlas (56 layers: 54 faces with jokers, plus two backs), shuffle shows (5-108 cards),
    carpet, pillows (four palettes, 0-5 places) and blobs, all ported from poker by a separate agent; see its notes below.
  - **New code:**
    - `cards/ids.js`;
    - the rules kit: `deck`, `combos`, `climbing`, `tricks`, `match`;
    - the hand: `layout`, plus `hand` with arc, two-row, three-row and column layouts, selection, swipe, double tap, drag to
      reorder and keys;
    - the table, with seats, poses and moves;
    - the UI: plates, action bar, result card and score sheet;
    - the shell, `app.js`: menu, pause, settings with per-game rule settings, rules, stats, Learn and the test hook;
    - `boot.js`;
    - the controller base;
    - the robot host (worker, with the main thread in the single file and seeded games) and robot tools;
    - the lesson engine and Pip;
    - `save.js`.
  - `shared/API.md` documents all of it.
- **Crazy Eights (Part 3).**
  - Rules, with the party cards and draw-until-you-can as settings.
  - Robots: heuristics, slips on Easy, memory of voids, playouts on Hard.
  - The table flow, a four-suit picker for eights, a tap on the stock to draw, and the suit sign.
  - The result card with Why?, the score sheet, and resuming a saved match.
  - Six lessons: five, plus party cards.
  - Tests, sim, balance, and the browser strategies.
  - `wrangler.jsonc` and the README.

## Measured (2026-12-07, this PC: RTX 3060)

- `npm test` (root): 64 pass.
- Build: 204 KB gzip before play (budget 260). Lazy: lessons 3.3 KB, Pip 1.4 KB, lesson engine 1.1 KB, worker 2.8 KB. Single file
  0.72 MB.
- `loadtime`, median of 3:
  - laptop 228 ms;
  - phone 733 ms;
  - slow phone (Fast 4G, 4× CPU) 1162 ms.
- `perf`:
  - On the GPU: 60 fps at every level, also with the CPU slowed 6×.
  - In software (SwiftShader): Low at 19 fps, Medium and High at 7 fps.
  - Atlas: 6.5 MB on Low, 26 MB on Medium and High.
  - Draw calls: 6 on Low, 11 on Medium and High.
- `sim` (400 hands): no stuck hands. Hands won: Hard 34.0%, Normal 24.1%, Easy 17.8%.
- `balance` (150 matches each), all within target:

  | Strategy | Difficulty | Won | Target |
  |---|---|---|---|
  | Solid | Easy | 36.7% | 35-45% |
  | Solid | Normal | 31.3% | 25-32% |
  | Solid | Hard | 20.7% | 18-26% |
  | Novice | Easy | 42.5% (40 matches) | at least 20% |

  - Easy's slips needed tuning: `mistakes × 1.8`, picking any card that plays.
- `play`:
  - Solid on Normal (laptop): a full match, 0 page errors.
  - Clicker on Easy (phone): 0 page errors.
- `lessons`: 6/6 finish.
- `viewports`: 9 profiles, 0 problems.
- `wrangler deploy --dry-run`: ok.

## Weak or left

- Medium and High look and cost the same in this game. The levels differ elsewhere (pixel ratio, MSAA, trails, sparks).
- The robots' fans at the far seat peek out from behind the plates' band on upright phones.
- Not tested on a real phone or an integrated GPU, only emulated (CPU throttling, SwiftShader).

## Shared changes made while building

- `camera.js` `fitCamera`: when the width limits the fit (upright phones), it trades up to 25% of distance to centre the framed
  points in the free band.
- `table.js`:
  - the `fitPoints(table)` and `reserve` options, and `defaultFitPoints()`;
  - on upright phones, play spots gather round the middle;
  - the camera refits when the hand's band moves;
  - the pillows are rebuilt when the seat count changes.
- `plates.js`:
  - the upright-phone band sits between the version tag and a column of corner buttons;
  - landscape plates sit beside each seat's fan, not over it;
  - `mineTop()`.
- `actions.js` and `app.js`: on upright phones, the action bar sits above your plate.
- The play harness: `dealt(s)` and `viewportProblems()` hooks for games without a hand.
