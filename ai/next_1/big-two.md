# Big Two (Part 7): summary

Rooms for Big Two. Screenshots: `big-two/A-hand2-Ada.png` (a player's page), `big-two/B-hand2-Table.png` (the table screen).

## What's in

- **Room** (`src/room.js`): 3-4 seats. Hidden: the other hands. Shown: every play; at the end the hands are turned up, as offline.
- **Controller** (`src/play.js`): seat-relative (`me`), with the room hooks (seatRoom, lay, dealShow, ask, cancelAsk, decideFor,
  plates, resultCard, drawnProblems). `game.js` has the room entry. `tests/room.test.mjs`: 5 pass.
- **Tools**: `strategies.mjs` reads `g.me`; `MP = { minutesPerHand: 1.5, hands: { A: 14, B: 8 } }`; `package.json` has `mp`.

## Measured

- `npm test`: 38 pass. Build: 220.4 KB gzip before play (219.1 at Merge 1; budget 260). check-dist ok.
- `sim` and `balance`: every target met (Solid v Normal 28.8%, target 25-32%).
- `lessons`: 7/7 on laptop and phone. `viewports`: 9 profiles, 0 problems. `play` (Solid, Normal, laptop): 5 hands, 0 page errors.
- `npm run mp`: **ok**, 0 problems (`recordings/big-two/mp-2026-12-11-22-28`). Room A played 14 hands with every event (Cy hidden,
  Bo dealing from his page, Bo's page closed mid-hand and hand 8 dealt again, Cy reloading). Room B played 8 from a table screen
  (Cy cut, the table frozen). 3,839 status-line checks; the mid-hand privacy check ran 408 (A) and 332 (B) times, the end-of-hand one
  0 (every card is shown at the end).
- Part 9 (`ai/next_1.md`): `loadtime` 232 / 787 / 1252 ms (laptop / phone / slow phone, the median of 5); `perf` 56-60 fps on the GPU
  at every level with the CPU slowed 1×, 4× and 6×; the p95 frame is 16.8 ms, or 33 ms on High at 6×. Software: 18 fps on Low, 6-7 on
  Medium and High. Within run-to-run noise of Merge 1 (games whose code didn't change moved as much).

## Shared changes (made directly; they serve all five games)

- `net/room-page.js`: `rename()`: when someone sits or leaves, the plates' names and colours change (optional controller
  `seatNames`). Also the optional controller hooks `roomSheet` and `matchCard`, and the module's `options(settings, match)`.
- `net/referee.js`, `net/state.js`: `ROOM.result(state)` is passed to `addHand(match, scores, result)`.
- `net/friends.js`: a rule setting with `room: false` isn't offered for rooms.
- `tools/play/mp.mjs`: play scripts get the room's own view (`inRoom`). Before this fix, players never saw their turn and robots
  played every turn for them. There is also a new mid-hand privacy check: no frame may hold the salt of a card that hasn't been
  shown yet by the time that ruling's frame arrives. It is needed because a game that turns every card up at the end gives the old
  check nothing to test.

## Left

- Nothing of its own beyond `ai/next_1.md`'s list.
