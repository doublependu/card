# Blackjack (Part 4): summary

`games/blackjack/`, port 5208, `ca7.maize.live`. You and 0-4 robots against Volt, the dealer, for points: no money, chips or stakes.
Screenshots: `blackjack/small-phone.png`, `blackjack/phone-landscape.png`, `blackjack/laptop.png`.

## What's in

- **Rules** (`src/rules/blackjack.js`): a pure reducer with `mask`/`maskEvents` for rooms. Two decks by default, stand on soft 17, the
  peek, 3:2, double on any two and after splits, split to four (aces get one card), insurance. Settings: one deck, hit soft 17, late
  surrender, the no-hole-card game, 0-4 robots.
- **The calculator** (`src/rules/strategy.js`): the dealer's odds per up card, every play's expected value, the chart and the house edge
  for any rule set; tested against a published chart.
- **Robots** (`src/bots/decide.js`): the chart with one habit each (Gasket hits every 12, Dial-Up always insures, …), in the worker.
- **The table**: the seats in an arc that follows the screen's shape (shared `seatAt`), the shoe with its cut card and the tray, the
  dealer far; plates beside their cards; chips under each hand (compact under split hands, kept on screen); a refit of the camera when
  hands split.
- **Pip and Why?** (`src/explain.js`): the chart's play and why, the dealer's bust odds, why not insurance; the hand's Why?.
- **Lessons** (7): card values, hit or stand, soft hands, doubling, splitting, insurance, a five-hand drill, on stacked shoes each
  checked against the chart.
- **Room** (`src/room.js`): 1-5 seats; only the hole card and the shoe are hidden; a fresh committed shuffle each hand.
- **Tools**: `sim`, `balance` (the chart against the calculator), `strategies` (Novice, Solid, Clicker, Learner) with `handOver` and
  `nextHand` (Blackjack has no result card between hands).

## Measured

- `npm test`: 25 pass (rules, the calculator against the chart, the baked edges, room masking for 1, 2, 3 and 5 seats, a hand that
  ends at the deal).
- Build: 219.6 KB gzip before play (budget 260). `deploy --dry-run` ok.
- `loadtime`: interactive in 236 ms on a laptop, 776 ms on a phone, 1214 ms on the slow phone (with the baked house edge).
- `balance` (2 million hands): Solid −0.235 ± 0.082 points a hand against the calculator's −0.232 (the house edge, within the sim's
  error); Novice −5.865, 5.6 worse. About 17 s a hand.
- `viewports`: 9 profiles, 0 problems (after the split refit and compact chips).
- `lessons`: 7/7 on laptop, phone and small-phone.
- `play`: Solid, Novice and Clicker on laptop, phone and small-phone, 0 page errors.
- `npm run mp`: the first full run (Merge 1) found a real bug. Room B passed; room A stopped at hand 12, the first hand that ended
  at the deal (a ten up, the A♠ in the hole: the dealer's blackjack). The shared referee's deal ruling always said the hand was still
  on, so the room waited for a turn nobody had; and the pages dealt the hole card face down and never turned it, since the deal's
  events (the peek, the reveal) stay on the dealing page. Fixed: the referee's deal ruling ends the hand when the rules say it's over
  (with the scores), and when a hand ends at the deal, `room.js` gives every page the deal's events (all public by then), which
  `dealShow` plays as offline. Two tests in `tests/room.test.mjs`. The rerun: **ok** (`recordings/blackjack/mp-2026-12-11-01-30`: room A
  20 hands, room B 12, 0 problems). That run can't show whether a hand ended at the deal, so `mp.mjs` now reports such
  hands (`endedAtDeal`). The next run (`recordings/blackjack/mp-2026-12-11-02-38`) had one, room B's hand 5. Every page drew it,
  the room played on, and there were 0 problems.

## Shared changes (made directly)

- `net/referee.js` (Merge 1): the deal's ruling (`first()`) says `over`, with the scores, when the game's `over(state)` is already
  true at the deal. No other game can end at the deal, so they're unchanged.
- `table/layout.js`, `table/table.js`, `table/pillows.js`: the table option `seatAt(seat, seating)` (a seat's place on the ring; the
  pillows follow it). Other games' seating is unchanged.
- `tools/play/run.mjs`: a game's strategies may give `handOver(s)` and `nextHand(game, lib)`.
- `tools/play/mp.mjs`: a game's strategies may give `MP = { rules, minutesPerHand, hands }`.

## Fixed in Merge 1

- **Late surrender in the European game** was early surrender: half back even when the dealer then turned up blackjack, which gave
  the player the edge on one deck (−0.63%). A dealer blackjack now takes the whole point, in the rules and the calculator.
- **The menu's house edge** is baked for the 16 rule sets (`src/rules/edges.js`, `npm run bake-edges`). Computing it before the menu
  answered made Blackjack load 350-400 ms slower on phones than the other games.
- **A hand that ends at the deal in a room** (above).

## Left

- `perf` and `loadtime` (Merge 1).
- House rules vary; the settings cover the common ones (the plan's "Not verified").
