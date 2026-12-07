# Throwing Eggs

Guandan (掼蛋): two teams of two, partners opposite, two decks with four jokers. Each hand is played at a level, and the two hearts of
that rank are wild. Beat the play on the table with a higher play of the same kind (singles, pairs, triples, full houses, straights,
tubes and plates), or with a bomb, or pass. The team with the first player out climbs the levels from 2 to A. A 1-2 finish is worth 3
(or 4), a 1-3 two, a 1-4 one. Win a hand at your own A with a 1-2 or 1-3 to take the match. From the second hand on, the losers pay
tribute. You play with a robot partner against two robots. The rules are [Pagat's](https://www.pagat.com/climbing/guan_dan.html).

Part of [card](../../README.md): one npm workspace, one Cloudflare Worker per game. The shared table, cards, hand, shell, save,
robots and lessons live in [`shared/`](../../shared/API.md). This folder holds only what makes it Throwing Eggs.

| | |
|---|---|
| `src/rules/guandan.js` | The rules as pure functions: `create`, `legal`, `check`, `apply`, `view`, `score`. The order at a level is 2 … A, then the level's rank, then the black and red jokers. `interpret` reads a set of cards every way the wilds allow (a move names its reading in `as`). `beats` compares plays, and bombs rank from four of a kind through straight flushes up to the four jokers. `allPlays` finds every play in a hand. Tribute and its return (cancelled by both red jokers) come before the first lead. Jiefeng passes the lead to the partner of a player who went out. The round runs on the shared climbing engine. |
| `src/rules/levels.js` | The match: each team's level, the declarers, the A rule (three failed tries drop a team to 2), simple A and short matches. |
| `src/bots/plan.js` | Splits a hand into plays on rank counts, wilds included: a memoised search for the cheapest set of plays, each play costed by its chance of winning the lead against the unseen cards. |
| `src/bots/decide.js` | The robots score every legal move against the plan. They lead their weakest plays, many cards first. They let a partner's winning play stand, feed a partner who is nearly out, and bomb an opponent who is about to go out. They keep bombs and top cards for when they need the lead, and give back the tribute card their hand misses least. Personalities tilt all this. Easy and Normal slip now and then. |
| `src/bots/search.js` | Hard's endgame search: its best few moves played out over sampled deals of the unseen cards, with an iteration budget, scored by the levels the hand is worth. Pip's hints use the same code with no slips. The robots run in `bots/worker.js`. |
| `src/play.js` | The controller covers the match, the deal of 108 cards with the wild hearts' gold badge, the level banner, the score badge, the tribute panel (your highest card ready selected, or your choice of card to give back) and the turns. On your turn, Play names the play and the wilds it uses. If the wilds make more than one play, a small chooser asks which. Hint cycles through the plays, and Group arranges your hand into the robots' plan. |
| `src/explain.js` | Why?: why one play beats another, and how a hand's finish moved the levels, the A tries and the next tribute. |
| `src/lessons.js` | Nine lessons on stacked hands with Pip: two decks and the level, the wild heart, singles to full houses, runs, bombs, teams, levels, tribute, and the A level with jiefeng. |
| `src/game.js` | The definition for the shell: the table (bridge-size cards, the brocade palette, columns by rank), menu with resume, rule settings, rules page and stats. |
| `tools/` | `sim` (teams of one difficulty against each other), `balance` (the play strategies with a robot partner against each difficulty), `policies` (those strategies' choices), and the browser `strategies` for `npm run play`, `lessons` and `viewports`. |
| `tests/` | The tests: every kind of play and how plays compare, `allPlays` against brute force, tribute, jiefeng, the finish and the levels, the reducer's invariants over random hands, robots never moving illegally and playing with their partner, and the explanations. |

## Commands

Run these from this folder (or with `-w games/guandan` from the root):

```sh
npm run dev        # http://localhost:5206
npm test           # rules, invariants over random hands, robots never move illegally
npm run sim        # HANDS=300 (JUMP=4): no stuck hands, Hard > Normal > Easy
npm run balance    # MATCHES=300 (FULL=1 for full matches): the play strategies' win rates against each difficulty, with the targets
npm run build      # dist/ (the site) and dist/guandan.html (the single-file download)
npm run play -- solid normal 5     # plays through the interface in Chrome; video in recordings/guandan/
npm run lessons    # every lesson finished through the interface
npm run viewports  # small phone to ultrawide, turning mid-hand
npm run look       # screenshots of the menu and a hand in play at each graphics level
npm run deploy     # build, then wrangler deploy to https://ca5.maize.live (needs your Cloudflare login)
```

## Fork it

Copy this folder to `games/<your-game>/`. Change the `name` in `package.json` and `wrangler.jsonc` (and point its `routes` at your
own domain), and the title and port in `vite.config.js`. Then replace `src/rules`, `src/bots`, `src/play.js` and `src/lessons.js`.

For another climbing game with wild cards or teams, start with `interpret`, `beats` and `allPlays` in `src/rules/guandan.js`. The
`declared` reading (`as`) lets the shared climbing engine take plays the wilds make more than one way. `levels.js` holds a
level-climbing match.
