# Crazy Eights

Match the top card of the pile by suit or by rank; eights are wild. Two to five players: you and robots, first to 100 points.

Part of [card](../../README.md): one npm workspace, one Cloudflare Worker per game. The shared table, cards, hand, shell, save,
robots and lessons are in [`shared/`](../../shared/API.md); this folder holds only what makes it Crazy Eights.

| | |
|---|---|
| `src/rules/eights.js` | The rules as pure functions: `create`, `legal`, `check`, `apply`, `view`, `score`. Party cards and draw-until-you-can are options. |
| `src/bots/decide.js` | The robots: heuristic scores (suit length, voids they've noticed, points when someone's close), slips on Easy, playouts on Hard. Runs in `bots/worker.js`. |
| `src/play.js` | The controller: the match, the deal, your turn (tap a card or the stock), the robots' turns, what the table shows. |
| `src/lessons.js` | Five lessons and one on party cards, each on a stacked hand with Pip. |
| `src/game.js` | The definition for the shell: menu, rule settings, rules page, stats. |
| `tools/` | `sim` (robots against robots), `balance` (play strategies against each difficulty), the browser `strategies` for `npm run play`. |

## Commands

Run from this folder (or with `-w games/crazy-eights` from the root):

```sh
npm run dev        # http://localhost:5201
npm test           # rules, invariants over random hands, robots never move illegally
npm run sim        # HANDS=2000: no stuck hands, Hard > Normal > Easy
npm run balance    # MATCHES=200: the play strategies' win rates against each difficulty
npm run build      # dist/ (the site) and dist/crazy-eights.html (the single-file download)
npm run play -- solid normal 5     # plays through the interface in Chrome; video in recordings/crazy-eights/
npm run lessons    # every lesson finished through the interface
npm run viewports  # small phone to ultrawide, turning mid-hand
npm run deploy     # build, then wrangler deploy to https://ca0.maize.live (needs your Cloudflare login)
```

## Fork it

Copy this folder to `games/<your-game>/`, change the `name` in `package.json` and `wrangler.jsonc` (and point its `routes` at your
own domain), the title and port in `vite.config.js`, and replace `src/rules`, `src/bots`, `src/play.js` and `src/lessons.js`.
`shared/API.md` lists what the table, hand, shell and lesson engine give you.
