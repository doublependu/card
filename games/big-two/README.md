# Big Two

Shed your hand first. Twos are high and spades are the top suit. Beat the play on the table with a higher single, pair, triple or
five-card hand, or pass. When someone goes out, everyone else pays for the cards they still hold. Four players (or three): you and
robots. The match ends when someone reaches the target, and the lowest total wins. The rules are
[Pagat's](https://www.pagat.com/climbing/bigtwo.html).

Part of [card](../../README.md): one npm workspace, one Cloudflare Worker per game. The shared table, cards, hand, shell, save,
robots and lessons live in [`shared/`](../../shared/API.md). This folder holds only what makes it Big Two.

| | |
|---|---|
| `src/rules/bigtwo.js` | The rules as pure functions: `create`, `legal`, `check`, `apply`, `view`, `score`. The order is 3 low, 2 high; ♦ ♣ ♥ ♠. `classify` and `beats` handle every kind of play, `allPlays` finds every play in a hand, and `describe` names a play in words. The round runs on the shared climbing engine. The settings are three players (17 each, plus the spare card), passing final (Indonesian) and match length. |
| `src/bots/plan.js` | Splits a hand into plays: a bitmask search for the fewest, strongest plays, with each play's chance of winning the lead judged against the cards still unseen. |
| `src/bots/decide.js` | The robots score every legal move against the plan. They keep their control cards, lead their weakest five-card hand first, block a player on one card with their highest single, and count 2s and aces. Easy and Normal slip now and then. Hard plays out the endgame over sampled deals of the unseen cards, on an iteration budget. Pip's hints use the same code with no slips. The robots run in `bots/worker.js`. |
| `src/play.js` | The controller covers the match, the deal (and the spare card), your turn and the robots' turns, and what the table shows. Each seat's last play lies in front of it, and a robot on one card glows amber. On your turn: Play names the selected hand or says why it can't go, Hint cycles through the plays that beat the table, and a double tap plays the smallest play holding that card. |
| `src/explain.js` | Why?: why one play beats another, and how a hand's penalties came out. |
| `src/lessons.js` | Seven lessons, each on a stacked hand with Pip: ranks and suits, the opening 3♦, sets, five-card hands, passing, scoring and strategy. |
| `src/game.js` | The definition for the shell: the table (bridge-size cards, columns by rank), menu, rule settings, rules page and stats. |
| `tools/` | `sim` (robots against robots), `balance` (the play strategies against each difficulty), `policies` (those strategies' choices), and the browser `strategies` for `npm run play`, `lessons` and `viewports`. |
| `tests/` | The tests: every kind of play and how plays compare, the deal, passing, scoring, the reducer's invariants over random hands, robots never moving illegally, and the explanations. |

## Commands

Run these from this folder (or with `-w games/big-two` from the root):

```sh
npm run dev        # http://localhost:5202
npm test           # rules, invariants over random hands, robots never move illegally
npm run sim        # HANDS=1200 (PLAYERS=3, PASS_FINAL=1): no stuck hands, Hard > Normal > Easy
npm run balance    # MATCHES=400: the play strategies' win rates against each difficulty, with the targets
npm run build      # dist/ (the site) and dist/big-two.html (the single-file download)
npm run play -- solid normal 5     # plays through the interface in Chrome; video in recordings/big-two/
npm run lessons    # every lesson finished through the interface
npm run viewports  # small phone to ultrawide, turning mid-hand
npm run look       # screenshots of the menu and a hand in play at each graphics level
npm run deploy     # build, then wrangler deploy to https://ca1.maize.live (needs your Cloudflare login)
```

## Fork it

Copy this folder to `games/<your-game>/`. Change the `name` in `package.json` and `wrangler.jsonc` (and point its `routes` at your
own domain), and the title and port in `vite.config.js`. Then replace `src/rules`, `src/bots`, `src/play.js` and `src/lessons.js`.

For another climbing game (Pusoy Dos, Zheng Fen, Tiến lên), start with `classify`, `beats` and the card order in
`src/rules/bigtwo.js`. The climbing engine, the planner and the table flow carry over. `shared/API.md` lists what the table, hand,
shell and lesson engine give you.
