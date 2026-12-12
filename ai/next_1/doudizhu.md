# Dou Dizhu (Part 7): summary

Rooms for Dou Dizhu. Screenshots: `doudizhu/A-hand2-Bo.png` (a player's page, a deal thrown in), `doudizhu/B-end-Table.png` (the
table screen).

## What's in

- **Room** (`src/room.js`): 3 seats. Hidden: the other hands and the landlord's three cards. Shown:
  - the card turned up in the deal (known in its holder's hand after that);
  - the bids (public ops);
  - the landlord's cards when the auction ends: to everyone, or to the landlord alone under the house rule;
  - every play, and every hand at the end.

  A deal everyone passes is thrown in. It goes on the score sheet with no score and doesn't count towards the match's length (the
  `hands` rule).
- **Controller** (`src/play.js`): the room hooks (seatRoom, lay, dealShow, ask, cancelAsk, decideFor, plates, resultCard,
  drawnProblems). `game.js` has the room entry.
- **Tests** (`tests/room.test.mjs`, 5): the property tests (both reveal rules), the face-up card, the landlord's cards, and the match
  with a thrown-in deal. A bug the tests found: the reveal rule is now kept in the state's options, so every page masks the same way.
- **Tools**: `MP = { rules: { hands: 40 }, minutesPerHand: 1.5, hands: { A: 14, B: 8 } }`; `package.json` has `mp`.

## Measured

- `npm test`: 38 pass. Build: 229.2 KB gzip before play (227.5 at Merge 1; budget 260). check-dist ok.
- `sim`: no stuck hands; Hard > Normal > Easy; the landlord's share is within 40-50%. `balance`: every target met (Solid v Normal
  -0.11 points a hand, target -0.35 to 0.35).
- `lessons`: 8/8 on laptop and phone. `viewports`: 9 profiles, 0 problems. `play` (Solid, Normal, laptop): 5 hands, 0 page errors.
- `npm run mp`: **ok**, 0 problems (`recordings/doudizhu/mp-2026-12-12-02-52`), in 12 minutes.
  - Room A: 14 hands. Bo's page dealt hand 7; it was closed mid-hand 8, and hand 8 was dealt again from Ada's page 33 s later. Cy
    was hidden for two hands and reloaded mid-hand.
  - Room B: 8 hands from the table screen, with Cy cut and the table frozen.
  - 3,088 status-line checks, 2,112 hand checks, 1,323 drawing checks.
  - Privacy: 525 mid-hand checks, and 36 salts of cards never shown (the end-of-hand check has something to test when a deal is
    thrown in, or the landlord's cards are kept to the landlord).
- Part 9 (`ai/next_1.md`): `loadtime` 249 / 871 / 1314 ms (laptop / phone / slow phone, the median of 5); `perf` 56-60 fps on the GPU
  at every level with the CPU slowed 1×, 4× and 6×; the p95 frame is 16.8 ms, or 33 ms on Medium and High at 6×. Software: 17 fps on
  Low, 5-6 on Medium and High. Within run-to-run noise of Merge 1 (games whose code didn't change moved as much).

## Shared changes

None of its own; it uses wave 2's, listed in `big-two.md`.

## Left

- Nothing of its own beyond `ai/next_1.md`'s list.
