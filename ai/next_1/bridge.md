# Bridge (Part 8): summary

Rooms for Bridge. Screenshots: `bridge/A-hand2-Cy.png` (Cy, North, at the bottom in the auction), `bridge/B-hand2-Table.png` (the table
screen).

## What's in

- **Room** (`src/room.js`): 4 seats in two sides, partners opposite (you pick your partner by your seat). Hidden: the other hands.
  Shown: every card played; dummy, face up after the opening lead (its cards ride on the dummy event); and at a claim, every card
  still held. The auction is public.
- **Dummy and claims**:
  - On dummy's turn the room waits on the declarer (`ROOM.turn`), and the declarer's play is dummy's. A human dummy watches.
  - The referee (the dealing page) checks a claim against every lie of the defenders' cards, with the robots' solver
    (`checkClaim`, with the voids already shown). It refuses a claim that could fail, and one in the middle of a trick, and the
    declarer plays on.
  - The room's robots play their cards out rather than claim.
- **The match is the room's**: a Chicago (four deals, the vulnerability set for each; the `deals` rule plays several Chicagos in a
  row), or a rubber. A deal's result (contract, tricks, honours) goes in the log with its ruling (`ROOM.result`), and the match scores
  it as offline. A passed-out deal is dealt again by the same dealer.
- **Controller** (`src/play.js`):
  - seat-relative: calls, plays, dummy's layout (`t.handSeat`), the bottom seat's side of the table, and taps;
  - the room hooks (seatRoom, seatNames, lay, dealShow, ask, cancelAsk, decideFor, plates with the partner tag, resultCard,
    roomSheet, matchCard, drawnProblems);
  - the deal line and the score sheet know Chicago rounds;
  - claims are left to the referee.

  `game.js` has the room entry. The "declare all" setting (`declareAll`) isn't offered in rooms (`room: false`).
- **Tests** (`tests/room.test.mjs`, 5):
  - the property tests;
  - dummy shown after the opening lead, with the declarer playing it;
  - a claim refused, then one accepted on a stacked deal;
  - Chicago rounds: the dealer and vulnerability by deal, a passed-out deal, honours;
  - the rubber.
- **Tools**: `strategies.mjs` reads `g.me`; `MP = { rules: { deals: 40 }, minutesPerHand: 3, hands: { A: 14, B: 8 } }`;
  `package.json` has `mp`.

## Measured

- `npm test`: 35 pass. Build: 234.1 KB gzip before play (231.9 at Merge 1; budget 260). check-dist ok.
- `sim`: 120 deals × 6 tables, 0 stuck, 0 illegal robot moves, Hard > Normal > Easy. `balance`: targets met.
- `lessons`: 14/14 on laptop and phone. `viewports`: 9 profiles, 0 problems. `play` (Solid, Normal, laptop): 5 deals, 0 page errors.
- `npm run mp`: **ok**, 0 problems (`recordings/bridge/mp-2026-12-12-06-04`), in 12 minutes (about 30 s a deal: the robots and the
  run's players act quickly).
  - Room A: 14 deals with every event. Deal 8 was dealt again 32 s after Bo's page closed; the one stall logged is that wait.
  - Room B: 8 deals from the table screen.
  - 4,184 status-line checks, 3,501 hand checks, 845 mid-hand privacy checks.
- Part 9 (`ai/next_1.md`): `loadtime` 242 / 849 / 1273 ms (laptop / phone / slow phone, the median of 5); `perf` 56-60 fps on the GPU
  at every level with the CPU slowed 1×, 4× and 6×; the p95 frame is 16.8 ms, or 33 ms on High at 6×. Software: 17 fps on Low, 5-7 on
  Medium and High. Within run-to-run noise of Merge 1 (games whose code didn't change moved as much).

## Shared changes

None of its own beyond wave 2's (listed in `big-two.md` and `guandan.md`). The "declare all" rule uses `room: false`, a rule setting
not offered in rooms.

## Left

- In a room a deal is played out to the end; the robots never claim.
