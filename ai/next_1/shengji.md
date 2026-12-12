# Shengji (Part 8): summary

Rooms for Tractor. Screenshots: `shengji/A-hand2-Bo.png` (Bo, the starter, after burying; Ada, a player, declared ♠ in the deal),
`shengji/B-hand2-Table.png` (the table screen).

## What's in

- **Room** (`src/room.js`): 4 seats in two teams, partners opposite.
  - Hidden: the other hands and the kitty.
  - Shown to everyone: every declaration's cards (known in the hand that showed them); the kitty, turned up when nobody declared;
    the cards of a failed throw; every play; and the buried eight at the end.
  - Shown to the starter alone: the kitty, which the starter picks up.
- **The paced deal runs on the room's clock, as one message**:
  - The deal's ruling seals each page all 25 of its cards at once. Card k reaches its seat at the deal's server time + 3 s + k × 90 ms
    (`dealTime`), and every page draws the deal by that clock.
  - Declaring is an open phase: anyone may declare at any moment. The referee takes a declaration only if its cards had been dealt
    by the move's server time, and before the close.
  - The table closes the deal 2.5 s after the last card: its own move (seat -1), from the dealing page.
  - The dealing page's robots declare as their cards come (`ROOM.openMove`), with the same robot code as offline.
- **The match is the room's**: both teams' levels, the starter, who takes the first card. A first hand nobody declares in is dealt
  again by the next seat, and goes on the sheet as "Dealt again".
- **Controller** (`src/play.js`):
  - seat-relative (`me`): your Declare buttons, burial and play; the HUD's sides; the piles (yours bottom right);
  - the clock-paced deal: a declaration that arrives first deals the cards up to it, and the close waits for the whole deal to land;
  - laying out a hand at once from a masked state, part-way through the deal included;
  - the room hooks (seatRoom, seatNames, lay, dealShow, ask with Declare live as your cards come, cancelAsk, decideFor, plates,
    resultCard, roomSheet, matchCard, drawnProblems); Hint and Group are hidden when the room has hints off;
  - `explain.js`'s Why? is seat-relative.

  `game.js` has the room entry.
- **Tests** (`tests/room.test.mjs`, 5):
  - the property tests over a first and a later hand, with the open deal;
  - a declaration refused before its card was dealt and after the close, and the close refused before its time;
  - the robots declaring through the deal, and the table closing it;
  - the kitty sealed to the starter, and the buried eight shown at the end;
  - the room's match.
- **Tools**: `strategies.mjs` reads `g.me`; `MP = { rules: { levels: 'every' }, minutesPerHand: 3, hands: { A: 12, B: 8 } }`
  ("skip no levels" keeps a match from ending inside the run).

## Measured

- `npm test`: 26 pass. Build: 232.2 KB gzip before play (229.0 at Merge 1; budget 260). check-dist ok.
- `sim`: 1,046 hands, 0 stuck, 0 illegal robot moves, Hard > Normal > Easy. `balance`: every target met (Solid v Normal 47%,
  target 45-55%).
- `lessons`: 9/9 on laptop and phone. `viewports`: 9 profiles, 0 problems. `play` (Solid, Normal, laptop): 5 hands, 0 page errors.
- `npm run mp`: **ok** on the first run, 0 problems (`recordings/shengji/mp-2026-12-12-06-29`), in 25 minutes (about 75 s a hand).
  - Room A: 12 hands with every event. Bo's page closed during a deal, and the hand was dealt again 32 s later. The one stall logged
    is that wait, in the open deal.
  - Room B: 8 hands from the table screen.
  - Players declared through the Declare buttons as well as robots: in the screenshot, Ada's page (a player's) declared ♠.
  - 3,989 status-line checks, 3,504 hand checks, 854 mid-hand privacy checks.
- Part 9 (`ai/next_1.md`): `loadtime` 243 / 841 / 1348 ms (laptop / phone / slow phone, the median of 5); `perf` 53-60 fps on the GPU
  at every level with the CPU slowed 1×, 4× and 6×; the p95 frame is 16.8 ms, or 33 ms on Medium and High at 6×. Software: 15 fps on
  Low, 5 on Medium and High. Within run-to-run noise of Merge 1 (games whose code didn't change moved as much).

## Shared changes

- **Open phases** (`net/state.js`, `net/referee.js`, `net/room-page.js`, `net/status.js`), off unless a game gives `ROOM.open`:
  - A ruling with `open` lets any seat's owner move, and the dealing page move for a robot's seat or for the table (seat -1).
  - The deal's ruling's server time is the hand's `dealTs`. `ref.rule(move, { ts, start })` gives the rules each move's server
    time and the deal's.
  - A hand in an open phase counts as waiting on the dealing page (it's voided after 30 s if that page goes quiet).
  - On the dealing page, `ROOM.openMove` is asked on each tick for the table's or a robot's move; a move the referee refused goes
    again after 2 s.
  - Every seated page is asked during an open phase. `openText` gives the status line its words.
  - `tests/room-props.mjs` lets every seat move in an open phase, and the table through `ROOM.tableMoves`. `room-state.test.mjs` has
    an open-phase test with a toy game.
- **`ROOM.valid(state, move)`** (optional): for a game whose `legal()` is a spread of moves, not every one, the dealing page keeps a
  robot's own move when the rules take it. Before this, a robot's throw or burial outside the spread became `legal[0]`.
- `shared/API.md` documents these, and wave 2's other hooks.

## Left

- If two players declare in the same instant, the second gets "stale" and has to press again (one move at a time, as with every
  room move).
