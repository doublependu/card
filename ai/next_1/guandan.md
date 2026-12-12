# Guandan (Part 7): summary

Rooms for Throwing Eggs. Screenshots: `guandan/A-hand2-Cy.png` (a player's page), `guandan/B-hand2-Table.png` (the table screen).

## What's in

- **Room** (`src/room.js`): 4 seats in two teams, partners opposite (you pick your partner by your seat). Hidden: the other hands.
  Shown:
  - the first hand's turned-up card (known in its holder's hand after that);
  - every tribute card and every card given back, face up as it crosses (known in the hands that take them);
  - every play, and every hand at the end.
- **The match is Guandan's own**, kept in the room's log: each team's level, the declarers, the last hand's finishing order (who pays
  tribute) and the tries at A. `options(settings, match)` gives each hand its level and the tribute that follows the last.
- **Controller** (`src/play.js`):
  - seat-relative (`me`): your tribute and play; badges and results say Us/Them, or name the players when you watch;
  - the tribute's panel and the turned-up card in a room;
  - the room hooks (seatRoom, seatNames, lay, dealShow, ask, cancelAsk, decideFor, plates, resultCard, roomSheet, matchCard,
    drawnProblems);
  - `explain.js`'s Why? is seat-relative too.

  `game.js` has the room entry.
- **Tests** (`tests/room.test.mjs`, 6): the property tests for a first hand, a double tribute and a single tribute with the "10 or
  lower" return; tribute cards and the turned-up card known on every page; the room's match.
- **Tools**: `strategies.mjs` reads `g.me`; `MP = { minutesPerHand: 2.5, hands: { A: 12, B: 8 } }`; `package.json` has `mp`.

## Measured

- `npm test`: 45 pass. Build: 226.5 KB gzip before play (224.0 at Merge 1; budget 260). check-dist ok.
- `sim`: 900 hands, 0 stuck, Hard > Normal > Easy. `balance`: every target met (Solid v Normal 52.7%, target 45-55%).
- `lessons`: 9/9 on laptop and phone. `viewports`: 9 profiles, 0 problems. `play` (Solid, Normal, laptop): 5 hands, 0 page errors.
- `npm run mp`: **ok**, 0 problems (`recordings/guandan/mp-2026-12-12-05-27`), in 22 minutes.
  - Room A: 12 hands with every event. Hand 8 was dealt again 32 s after Bo's page closed. A side won the match at hand 11, and
    New match started the next one.
  - Room B: 8 hands from the table screen.
  - 6,276 status-line checks, 4,819 hand checks, 1,165 mid-hand privacy checks.
  - Two earlier runs stopped at 11 of 12 hands. The match had ended and the run counted the new match's hands from 1, so the room
    never reached hand 12. Fixed in mp (below).
- Part 9 (`ai/next_1.md`): `loadtime` 246 / 873 / 1306 ms (laptop / phone / slow phone, the median of 5); `perf` 55-60 fps on the GPU
  at every level with the CPU slowed 1×, 4× and 6×; the p95 frame is 16.8 ms, or 33 ms on Medium and High at 6×. Software: 14 fps on
  Low, 4-5 on Medium and High. Within run-to-run noise of Merge 1 (games whose code didn't change moved as much).

## Shared changes

- `net/state.js`: `net.matches`, the room's match count (New match adds one). `net/room-page.js`'s test hook shows it, and the
  hand's `open`.
- `tools/play/mp.mjs`:
  - hands count on across matches, so a match that ends inside the run is followed by New match;
  - room A's script counts the same way;
  - every hand's start is logged;
  - a hand whose rulings stand for 20 s logs what each page shows (the report's `stalls`).
- Wave 2's other shared changes are in `big-two.md`.

## Left

- Nothing of its own beyond `ai/next_1.md`'s list.
