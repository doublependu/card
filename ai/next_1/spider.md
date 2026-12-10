# Spider (Part 6): summary

`games/spider/`, port 5210, `ca9.maize.live`. One suit, two or four; random deals by default, winnable ones as a setting for one suit
and two. Screenshots: `spider/small-phone.png` (360 px, the big index), `spider/small-landscape.png`, `spider/laptop.png`.

## What's in

- **Rules** (`src/rules/spider.js`): pure, as the plan's Decision 9 has them. No deal while a column is empty; Microsoft's score (500,
  −1 a move, deal or undo, +100 a run). A card's rank and suit come from its place in the 104 and the suit mode, and the table shows
  `faceFor(card, suits)`: one suit has eight A♠ on the two packs' 104 instances.
- **Solver** (`src/bots/solver.js`): best-first, positions packed into bytes, transpositions by a sum of column hashes (columns in any
  order, same-rank same-suit cards alike). Parking a run in an empty column was the move that took two suits from 4 to 19 wins in 20.
  Random deals within 200,000 positions: one suit 99%, two suits 90%, four suits about 25%.
- **Baked deals** (`src/bots/seeds.js`, 1.5 KB): deals 1–3000, one bit each. One suit: 2,995 won; two suits: 2,741. Four suits has no
  list (the solver wins too few in budget to call the rest unwinnable), so its deals are always random.
- **Layout** (`src/layout.js`): ten columns on `shared/src/patience/`, bridge-size cards, a 0.06 gap. 34 px a column on a 360 px phone.
- **The big index** (shared, below): on a 360 px phone the jumbo index would be 10.8 px; the big index is 15.4 px. It turns on wherever
  the jumbo one would read under 12 px (phones upright and turned), and off when the game leaves.
- **Controller** (`src/play.js`): drag a run in one suit (a mixed run says why it can't lift), tap for the best place (finishing a run,
  then its own suit, then any card, then an empty column), tap the stock or D/Space to deal, unlimited undo, Hint from the solver's plan
  (kept, so later hints are free) or the heuristic with its reason, the run going off (it lands, then flies to its place), the cascade,
  the score sheet, saving after every move (the trail, undos included: a reload resumes with the score intact), the race.
- **Lessons** (5): the layout and the goal, building and runs in one suit (two suits), empty columns, the stock, strategy. Positions by
  rank and suit through `src/position.js`, which the tests use too.
- **Race** (`src/room.js`): the suit mode is the race's mode; moves at about four characters (`3127` = column 3, from its 13th card, to
  column 7; `d` deal; `u` undo). An undo costs a point on the board too.
- **Tools**: `policies` (Novice: the first useful move; Solid: a best-first search over the cards it can see, which must beat its best
  position since the last deal, so it never goes round in circles), `sim`, `balance`, `bake-seeds`, `strategies` (with `SUITS` and
  `DEALS` for `npm run play`).

## Measured

- `npm test`: 31 pass (rules, solver, hints, deals, layout at nine screens, the race, policies).
- Build: 221.6 KB gzip before play (budget 260). `deploy --dry-run` ok.
- `balance` (300 baked deals each, every baked deal re-checked): Solid 75.3% one suit, 38.7% two suits; Novice 22.3% one suit; the
  solver re-wins all 2,995 + 2,741 baked deals. Targets met.
- `sim` (120 random deals): one suit solver 99%, Solid 80%, Novice 31%; two suits solver 90%, Solid 33%, Novice 0%. No stuck games.
- `viewports`: 9 profiles, 0 problems (the score line had covered the stock on a phone until its Runs cell went; the runs show on the
  table).
- `lessons`: 5/5 on laptop, small-phone and phone-landscape, Pip clear of every card.
- `play`: Solid won 2/2 one-suit deals on the laptop and 2/2 winnable two-suit deals on a tablet; Novice, Clicker and Learner (now
  winning a whole game on the phone) with 0 page errors.
- Resume after a reload: same deal, cards, undos and score.
- `npm run mp`: ok (a race room: starts at different times, a reload mid-race, a forged result dropped).

## Shared changes (single session, made directly)

- `cards/faces.js` + `cards/atlas.js`: the big index (`BIG_INDEX_SHARE`, `atlas.setBigIndex(on)`), drawn as `setFourColor` redraws.
- `patience/layout.js`: `tableau({ gap })`, and `INDEX_SHARE` / `BIG_INDEX_SHARE` for layouts to check against.
- `net/race.js`, `net/race-page.js`, `net/friends.js`: the race's mode setting is the game's `raceKey` (Spider: `suits`; without one,
  Solitaire's `draw`), and `score(state, seconds, won, trail)` gets the trail, so an undo can cost a point.
- `bots/host.js` + `patience/solver.js`: a worker that misses its time limit is answered on the page with the page's budget, not the
  worker's (it had been a several-second freeze on a slow phone).
- Solitaire's and Spider's `tools/strategies.mjs`: a touch drag rests on its place before lifting. Lifted mid-flight, Chrome read a
  fling and swallowed the next tap, which is why Learner gave up after three moves on every phone profile (Solitaire's too).

## Left

- `perf` and `loadtime` (Merge 1 runs them one game at a time).
- Landscape phones show smaller cards than they might: the table keeps 7 card heights of depth for long columns. The big index keeps
  them readable; a shallower table in landscape is a possible refinement.
- Four-suit hints rarely find a sure win within the budget, so they're the heuristic's; a deeper four-suit search would need more
  than a hint's second.
