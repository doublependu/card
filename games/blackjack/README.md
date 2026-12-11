# Blackjack

Twenty-one against the house, for points: a win +1, a blackjack +1½, a double 2. No money, no chips, no stake to choose. You and 0-4
robots against Volt, who deals from a two-deck shoe. Pip's hint gives the basic-strategy play for the rules in play, and why.

Part of [card](../../README.md): one npm workspace, one Cloudflare Worker per game. The shared table, cards, shell, save, robots,
lessons and rooms are in [`shared/`](../../shared/API.md); this folder holds only what makes it Blackjack.

| | |
|---|---|
| `src/rules/blackjack.js` | The rules as pure functions: `create` (the deal, from the shoe or a room's fresh shuffle), `legal`, `check`, `apply`, `view`, `score`, `handResult`. Insurance, the peek, splits to 4 hands, doubles after splits, surrender, the no-hole-card game. |
| `src/rules/strategy.js` | The basic-strategy calculator: the dealer's odds for each up card, each play's expected value, the chart and the house edge for any rule set. Checked against a published chart in `tests/strategy.test.mjs`. |
| `src/rules/edges.js` | The house edge for each of the 16 rule sets the Settings offer, baked by `tools/bake-edges.mjs` for the menu (the calculator takes about half a second on a phone); the tests check it against the calculator. |
| `src/bots/decide.js` | The robots: the chart, each with a habit (Gasket hits every 12, Dial-Up always insures, Widget doubles only 10 and 11, Sprocket never doubles soft, Volt splits 10s against a 5 or 6). Runs in `bots/worker.js`. |
| `src/play.js` | The controller: the shoe, the cut card and the tray, the deal, your turn (buttons, H S D P R, or a tap on your cards to hit), the robots' turns, the chips under each hand, and the table's layout (the seats in an arc, the dealer far). |
| `src/explain.js` | Every reason Pip gives: why the chart's play, the dealer's bust odds, why not insurance, and the hand's Why?. |
| `src/lessons.js` | Seven lessons on stacked shoes: the card values, hit or stand, soft hands, doubling, splitting, insurance, and a five-hand drill. |
| `src/room.js` | Blackjack in a room: only the hole card and the shoe are hidden; a fresh committed shuffle each hand. |
| `src/game.js` | The definition for the shell: menu (with the rules' house edge), rule settings, rules page, stats (with basic-strategy accuracy). |
| `tools/` | `sim` (every robot's habit over many hands), `balance` (the chart against the calculator's house edge, Novice against the chart, the pace), the browser `strategies` for `npm run play`. |

## Commands

Run from this folder (or with `-w games/blackjack` from the root):

```sh
npm run dev        # http://localhost:5208
npm test           # rules, the strategy calculator against the published chart, room masking
npm run sim        # HANDS=200000: no stuck hands; each robot's points per 100 hands
npm run balance    # HANDS=2000000: Solid matches the house edge within the sim's error; Novice loses more; RULES='{"h17":true}'
npm run bake-edges # after changing the rules or the calculator: the menu's house edges (src/rules/edges.js)
npm run build      # dist/ (the site) and dist/blackjack.html (the single-file download)
npm run play -- solid normal 5 laptop   # plays through the interface in Chrome (ROBOTS=0-4); video in recordings/blackjack/
npm run lessons    # every lesson finished through the interface (PROFILE=phone)
npm run viewports  # small phone to ultrawide, turning mid-hand: every card and chip on screen, nothing over a card
npm run mp         # rooms on a local p3p2 server in Docker: several browser profiles at one table
npm run deploy     # build, then wrangler deploy to https://ca7.maize.live (needs your Cloudflare login)
```

## Rules

The defaults: two decks, the dealer stands on soft 17 and peeks for blackjack, blackjack pays 3:2, double on any two cards and after a
split, split to 4 hands (split aces get one card each), insurance offered, no surrender. The cut card is about three quarters in; when
it comes out, the shoe is shuffled after the hand. Settings: one deck, hit soft 17, late surrender, the European no-hole-card game, and
how many robots sit down. The robots never change your odds, only which cards come to you, so there's no difficulty setting.

## Fork it

Copy this folder to `games/<your-game>/`, change the `name` in `package.json` and `wrangler.jsonc` (and point its `routes` at your
own domain), the title and port in `vite.config.js`, and replace `src/rules`, `src/bots`, `src/play.js` and `src/lessons.js`.
`shared/API.md` lists what the table, shell, lesson engine and rooms give you.
