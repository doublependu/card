# Go Fish

Ask for the cards you need, or go fish. Two to six players: you and robots, most books wins.

Part of [card](../../README.md): one npm workspace, one Cloudflare Worker per game. The shared table, cards, hand, shell, save,
robots, lessons and rooms are in [`shared/`](../../shared/API.md); this folder holds only what makes it Go Fish.

| | |
|---|---|
| `src/rules/fish.js` | The rules as pure functions: `create`, `legal`, `check`, `apply`, `view`, `score`. The quick ending and who goes after "Go fish" are options. |
| `src/bots/decide.js` | The robots: they remember the asks (Easy only the last couple, and slips; Normal most; Hard every one) and ask where a rank is known to be. Runs in `bots/worker.js`. |
| `src/play.js` | The controller: the deal, the pond, your turn (tap a card, then a player's plate or Ask button), the robots' turns, the books, the asks list. |
| `src/words.js`, `src/explain.js` | The words for ranks and asks, and the game's Why?. |
| `src/lessons.js` | Four lessons on stacked hands: asking and books, Go fish!, remembering the asks, and strategy. |
| `src/room.js` | Go Fish in a room: hidden, the others' hands and the pond; shown, what's handed over, a lucky fish and the books. |
| `src/game.js` | The definition for the shell: menu, rule settings, the asks list setting, rules page, stats. |
| `tools/` | `sim` (robots against robots), `balance` (the play strategies against each difficulty), the browser `strategies` for `npm run play`. |

## Commands

Run from this folder (or with `-w games/go-fish` from the root):

```sh
npm run dev        # http://localhost:5209
npm test           # rules, invariants over random games, room masking for 2-6 players
npm run sim        # GAMES=2000: no stuck games, Hard > Normal > Easy
npm run balance    # GAMES=800: the play strategies' win rates against each difficulty
npm run build      # dist/ (the site) and dist/go-fish.html (the single-file download)
npm run play -- solid normal 2 laptop   # plays through the interface in Chrome (PLAYERS=2-6); video in recordings/go-fish/
npm run lessons    # every lesson finished through the interface (PROFILE=phone)
npm run viewports  # small phone to ultrawide, turning mid-hand
npm run mp         # rooms on a local p3p2 server in Docker (the quick ending, so a hand is a few minutes)
npm run deploy     # build, then wrangler deploy to https://ca8.maize.live (needs your Cloudflare login)
```

## Rules

Pagat's Go Fish, played until all 13 books are made (Pagat lists playing on as a variant): a player with no cards draws one on their
turn while the pond lasts. Settings: Pagat's quick ending (the game stops when anyone runs out of cards or the pond is empty), and
whether the turn passes left or to the player who said "Go fish".

## Fork it

Copy this folder to `games/<your-game>/`, change the `name` in `package.json` and `wrangler.jsonc` (and point its `routes` at your
own domain), the title and port in `vite.config.js`, and replace `src/rules`, `src/bots`, `src/play.js` and `src/lessons.js`.
`shared/API.md` lists what the table, hand, shell, lesson engine and rooms give you.
