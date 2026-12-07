# Bridge

Contract bridge and MiniBridge. You sit South with a robot partner against two robots: a Chicago (four deals) or a rubber, or
MiniBridge, where you count points instead of bidding. Fourteen lessons with Pip take you from your first trick to Stayman and the
score sheet.

Part of [card](../../README.md): one npm workspace, one Cloudflare Worker per game. The shared table, cards, hand, shell, save,
robots and lessons are in [`shared/`](../../shared/API.md); this folder holds only what makes it bridge.

| | |
|---|---|
| `src/rules/` | The rules as pure functions. `bridge.js`: `create`, `legal`, `check`, `apply`, `view`, `rotate`, `setContract`, over the shared trick engine; `auction.js`: calls, their order, the final contract; `scoring.js`: Chicago, rubber (honours as an option) and MiniBridge scores; `points.js`: high-card points and shape. |
| `src/bots/system.js` | Robot Standard: one table of bidding rules (five-card majors, 1NT 15-17, strong 2♣, weak twos, Stayman, transfers, Blackwood, overcalls, takeout doubles). The robots bid from it, and the same table explains any call in the auction and infers what each hand holds. |
| `src/bots/cardplay.js` | The robots' card play: declarer's plan (draw trumps, cash, finesse, ruff, set up a suit) and the defence (opening leads, second hand low, third hand high, covering honours), with slips and a short memory on Easy. |
| `src/bots/dds.js` | A double-dummy solver (alpha-beta with a transposition table and partition search). Hard samples the hidden hands consistent with the bidding and the play, and solves each, from ten cards a hand down; it also checks claims against every lie of the cards and gives the double-dummy result after each deal. |
| `src/bots/decide.js` | The robots' entry point, run in `bots/worker.js`: calls, MiniBridge choices, cards, claims. Loaded when play starts, not before. |
| `src/play.js` | The controller: the match, the deal, the bidding box and the auction grid, dummy face up in suit columns (tap it to play dummy's cards), tricks to compass spots and won tricks face down in rows, the HUD, claims, the result card and score sheet, Pip's hints. |
| `src/explain.js` | Why?: the auction with each call's meaning, the result, the score lines and the double-dummy result, with all four hands. |
| `src/lessons.js`, `src/lessons/deals.js` | Seven MiniBridge lessons and seven on the bidding, each on a stacked deal with scripted robots. The deals are plain data the tests check. |
| `src/game.js` | The definition for the shell: menu (bridge, MiniBridge, resume), rule settings, rules page, stats. |
| `tools/` | `sim` (robots against robots, and Hard against double dummy), `balance` (play strategies with a robot partner against each difficulty), the browser `strategies` for `npm run play`, and `shots.mjs` (screenshots of the auction, dummy and results). |

Settings: Chicago or rubber scoring, honours on or off, and "You declare every contract your side wins" (when North would declare, you
take North's seat for the play; on in the lessons). With it off, when partner declares you watch, with a button to speed the play up.

## Commands

Run from this folder (or with `-w games/bridge` from the root):

```sh
npm run dev        # http://localhost:5204
npm test           # auction, every contract's score, reducer invariants, claims, solver against brute force, robots never illegal, lessons' deals
npm run sim        # DEALS=120: no stuck deals, Hard > Normal > Easy, Hard's play against double dummy (MODE=mini for MiniBridge)
npm run balance    # CHICAGOS=30: Solid, Novice and Learner with a robot partner against each difficulty; minutes a deal
npm run build      # dist/ (the site) and dist/bridge.html (the single-file download)
npm run play -- solid normal 5     # plays through the interface in Chrome; video in recordings/bridge/
npm run lessons    # every lesson finished through the interface
npm run viewports  # small phone to ultrawide, turning mid-deal
npm run deploy     # build, then wrangler deploy to https://ca3.maize.live (needs your Cloudflare login)
```

## Fork it

Copy this folder to `games/<your-game>/`, change the `name` in `package.json` and `wrangler.jsonc` (and point its `routes` at your
own domain), the title and port in `vite.config.js`, and replace `src/rules`, `src/bots`, `src/play.js` and `src/lessons.js`. For
another trick-taking game, keep the shape of `src/rules/bridge.js` (an auction or other set-up phase, then the shared trick engine
in `shared/src/rules/tricks.js`), and `src/bots/dds.js` solves any four-hand trick game with one trump suit. `shared/API.md` lists
what the table, hand, shell and lesson engine give you.

## Sources

MiniBridge follows the English Bridge Union's version as described on [Pagat](https://www.pagat.com/auctionwhist/minibridge.html);
the scoring follows the Laws of Duplicate Bridge as used for rubber and Chicago.
