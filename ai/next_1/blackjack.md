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

- `npm test`: 20 pass (rules, the calculator against the chart, room masking for 1, 2, 3 and 5 seats).
- Build: 219.4 KB gzip before play (budget 260). `deploy --dry-run` ok.
- `balance` (2 million hands): Solid −0.235 ± 0.082 points a hand against the calculator's −0.232 (the house edge, within the sim's
  error); Novice −5.865, 5.6 worse. About 17 s a hand.
- `viewports`: 9 profiles, 0 problems (after the split refit and compact chips).
- `lessons`: 7/7 on laptop, phone and small-phone.
- `play`: Solid, Novice and Clicker on laptop, phone and small-phone, 0 page errors.
- `npm run mp`: see Merge 1 below.

## Shared changes (made directly)

- `table/layout.js`, `table/table.js`, `table/pillows.js`: the table option `seatAt(seat, seating)` (a seat's place on the ring; the
  pillows follow it). Other games' seating is unchanged.
- `tools/play/run.mjs`: a game's strategies may give `handOver(s)` and `nextHand(game, lib)`.
- `tools/play/mp.mjs`: a game's strategies may give `MP = { rules, minutesPerHand, hands }`.

## Left

- `perf` and `loadtime` (Merge 1).
- House rules vary; the settings cover the common ones (the plan's "Not verified").
