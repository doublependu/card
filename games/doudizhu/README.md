# Fight the Landlord

Dou Dizhu (斗地主): one player, the landlord, plays alone against two peasants who play as a team. Bid 1, 2 or 3 to be the landlord
and take the three cards left from the deal, then shed your hand first: beat the play on the table with a higher combination of the
same kind (singles, pairs, triples with a single or a pair, straights, pairs in a row, airplanes with wings, four with two), or play a
bomb, or the rocket. Each bomb or rocket doubles the stake, and so does a spring or an anti-spring. Three players: you and two robots.
Scores are points only. The most points after the match's hands (10 by default) wins. The rules are
[Pagat's](https://www.pagat.com/climbing/doudizhu.html).

Part of [card](../../README.md): one npm workspace, one Cloudflare Worker per game. The shared table, cards, hand, shell, save,
robots and lessons live in [`shared/`](../../shared/API.md). This folder holds only what makes it Fight the Landlord.

| | |
|---|---|
| `src/rules/doudizhu.js` | The rules as pure functions: `create`, `legal`, `check`, `apply`, `view`, `score`. The order is 3 low, then up to A, 2, the black joker and the red joker; suits don't matter. `classify` and `beats` handle every combination, `allPlays` finds every play in a hand (one per shape), and `describe` names a play in words. The deal turns up a card to pick the first bidder; the auction runs 1, 2, 3 or Pass (a 3 or two passes after a bid ends it; all passing redeals); `skipAuction` starts a hand at the play for lessons and tests. The round runs on the shared climbing engine. The settings are whether the landlord's cards are shown to all, and the match length. |
| `src/bots/plan.js` | Splits a hand into plays: a search over rank counts (suits don't matter) for the cheapest plan, where a play costs a turn less its chance of winning the lead back against the unseen cards. Group uses it to arrange your hand. |
| `src/bots/decide.js` | The robots bid from how fast their hand clears plus its control cards (2s, jokers, bombs, the rocket), and score every legal move against the plan. The peasant after the landlord stops it, the other lets its partner win and feeds a partner about to go out. Bombs wait for the moments that win: to stop someone about to go out, or to take the lead and run home. Easy and Normal slip now and then; Hard plays out the endgame over sampled deals of the unseen cards, on an iteration budget. Pip's hints use the same code with no slips. The robots run in `bots/worker.js`. |
| `src/play.js` | The controller: the match, the deal and its face-up card, the auction (each bid on the bidder's plate), the landlord's cards turned up and handed over, your turn and the robots', and what the table shows. Each seat's last play lies in front of it (a long one closes up and grows towards the middle), the landlord's plate wears a hat, a bomb throws sparks and doubles the stake. On your turn: Play names the selected combination or says why it can't go, Hint cycles through the plays that beat the table, a double tap plays the smallest play holding that card, and Group arranges your hand into plays. |
| `src/hud.js` | The strip at the top: the stake as it doubles, the landlord's three cards, and the card counter (how many jokers, 2s and aces are still out; on by default on Easy and in lessons). |
| `src/explain.js` | Why?: why one play beats another, how the stake came out, and what was left in each hand. |
| `src/lessons.js` | Eight lessons, each on a stacked hand with Pip: ranks with the jokers; bidding and the landlord; triples and their attachments; straights, pairs in a row and airplanes; bombs and the rocket; doubling and the spring; playing as peasants together; playing as the landlord and counting. |
| `src/game.js` | The definition for the shell: the table (three seats, bridge-size cards, columns by rank, the brocade cushions), menu, rule settings, rules page and stats. |
| `tools/` | `sim` (robots against robots: no stuck hands, Hard > Normal > Easy, and the landlord's share), `balance` (the play strategies against each difficulty), `policies` (those strategies' choices), and the browser `strategies` for `npm run play`, `lessons` and `viewports`. |
| `tests/` | The tests: every combination and how they compare, every play in a hand against brute force, the auction and redeals, the stake with bombs, springs and anti-springs, the reducer's invariants over random hands, the view hiding the others' hands, robots and policies never moving illegally, and the explanations. |

## Commands

Run these from this folder (or with `-w games/doudizhu` from the root):

```sh
npm run dev        # http://localhost:5205
npm test           # rules, invariants over random hands, robots never move illegally
npm run sim        # HANDS=1200 (LEVEL=hard): no stuck hands, Hard > Normal > Easy, the landlord wins 40-50% among robots
npm run balance    # HANDS=1500: the play strategies' points a hand against each difficulty, with the targets
npm run build      # dist/ (the site) and dist/doudizhu.html (the single-file download)
npm run play -- solid normal 5     # plays through the interface in Chrome; video in recordings/doudizhu/
npm run lessons    # every lesson finished through the interface
npm run viewports  # small phone to ultrawide, turning mid-hand
npm run look       # screenshots of the menu and a hand in play at each graphics level
npm run deploy     # build, then wrangler deploy to https://ca4.maize.live (needs your Cloudflare login)
```

## Fork it

Copy this folder to `games/<your-game>/`. Change the `name` in `package.json` and `wrangler.jsonc` (and point its `routes` at your
own domain), and the title and port in `vite.config.js`. Then replace `src/rules`, `src/bots`, `src/play.js` and `src/lessons.js`.

For another climbing game with an auction or teams (Run Fast 跑得快, four-player Fight the Landlord, Throwing Eggs), start with `classify`, `beats`
and the auction in `src/rules/doudizhu.js`. The rank-count planner in `src/bots/plan.js` suits any game where suits don't matter. The
climbing engine, the HUD and the table flow carry over. `shared/API.md` lists what the table, hand, shell and lesson engine give you.
