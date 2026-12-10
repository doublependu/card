# Tractor

Also called Tuolaji (拖拉机), Shengji (升级) and 80 Points (八十分): all three name this two-deck game, and Shengji also names the whole
family of games like it.

Four players in two partnerships play with two packs and four jokers. Trumps are declared during the deal, there's an 8-card
kitty, there are pairs, tractors and throws, and points (5s, 10s and kings) move your team up the levels from 2 to past A. You sit South
with a robot partner against two robots. Nine lessons with Pip cover the point cards, the trump order, declaring, the kitty,
following, pairs and tractors, throws, scoring, and the kitty bonus on the last trick.

Part of [card](../../README.md): one npm workspace, one Cloudflare Worker per game. The shared table, cards, hand, shell, save,
robots and lessons are in [`shared/`](../../shared/API.md); this folder holds only what makes it Tractor.

| | |
|---|---|
| `src/rules/cards.js` | The trump order as keys (the level taken out of each suit, the off-suit level cards equal), points, sorting, card text. |
| `src/rules/combos.js` | Singles, pairs, tractors and throws; what a follower owes a lead and why a follow is refused; which play wins a trick; the throw's check; spreads of legal leads and follows for robots and hints. |
| `src/rules/shengji.js` | The reducer: `create`, `apply`, `check`, `legal`, `view`, `setup` (a hand started part-way, for lessons and tests). The deal card by card with declarations (a pair overrules a single, jokers a pair), the kitty (turned up when nobody declares after the first hand; dealt again in the first), the burial, the trick loop with the failed-throw penalty, the defenders' tally and the kitty bonus. |
| `src/rules/levels.js` | The level table (steps of 40 at 80), the next starter, and the house rules: skip freely, must play 5, 10 and K, skip no levels, Simple A, short match. |
| `src/bots/decide.js` | The robots: declaring by suit strength and personality, burying towards voids, and each play scored by its chance of winning times the points at stake less what the cards are worth later, from the cards seen and the voids shown. Hard plays its best few out over sampled deals late in the hand. `TUNE` sets each difficulty's slips and memory for this game. Runs in `bots/worker.js`. |
| `src/play.js` | The controller: the paced deal with the Declare buttons, declarations on the table (an overruled one stays, dimmed), the kitty pickup and the burial (Group suggests), selection with a Play button that names the play or says why not, dimmed cards that can't follow, the trick, won cards to each side's pile, the HUD with the defenders' tally and its bar at 80, the result card and the score sheet with the level track. |
| `src/explain.js` | Why?: the declarations, the kitty, where the defenders' points came from, failed throws, the last trick's kitty bonus, the level change. |
| `src/lessons.js` | The nine lessons, each on a hand started part-way (or a stacked deal) with scripted robots. |
| `src/game.js` | The definition for the shell: menu (play, resume), rule settings, rules page, stats. |
| `tools/` | `sim` (robots against robots), `balance` (play strategies with a robot partner against each difficulty), `policies` (Novice, Solid, Learner), `headless` (whole hands and matches for both), the browser `strategies` for `npm run play` and `npm run lessons`. |

Rules follow [Pagat](https://www.pagat.com/kt5/tractor.html). My picks where it gives a choice: in the first hand, whoever declares
first starts (and keeps the start even when overruled); a throw is checked against every other player, partner included, and fails to
its smallest beatable part; A must be won as declarers unless Simple A is on.

## Commands

Run from this folder:

```sh
npm run dev        # http://localhost:5207
npm test           # the trump order, every play and comparison, follows, throws and penalties, declaring, the kitty, the level table, reducer invariants, robots never illegal
npm run sim        # MATCHES=6: robots against robots over whole matches; no stuck hands, Hard > Normal > Easy
npm run balance    # MATCHES=60: Solid with a robot partner against each difficulty (targets 65-80%, 45-55%, 30-45%)
npm run build      # dist/ (the site) and dist/shengji.html (the single-file download)
npm run play -- solid normal 5     # plays through the interface in Chrome; video in recordings/shengji/
npm run lessons    # every lesson finished through the interface
npm run viewports  # small phone to ultrawide, turning mid-hand
```

## Fork it

Copy this folder to `games/<your-game>/`, change the `name` in `package.json` and `wrangler.jsonc` (and point its `routes` at your
own domain), the title and port in `vite.config.js`, and replace `src/rules`, `src/bots`, `src/play.js` and `src/lessons.js`. For
another game with combination leads over tricks (Tractor's cousins: Zhaopengyou, Sheng Ji with three packs), `src/rules/combos.js`
and the trick loop in `src/rules/shengji.js` carry over; change the deal, the declaring and the scoring.
