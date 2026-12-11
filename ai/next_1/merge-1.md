# Merge 1: summary

Every game's checks were run after Wave 1, against the code in `09bd02d` ("itr 1, wave 1, wip"), plus the fixes below. The wave ran as
one session, so there were no pending shared requests: the shared changes it made are in each game's summary.

## Fixes made in Merge 1

- **Rooms: a hand that ends at the deal.** Found by Blackjack's `npm run mp`: room A stalled on the dealer's blackjack (a ten up, the
  ace in the hole).
  - The shared referee's deal ruling always said the hand was still on (`shared/src/net/referee.js` `first()`). It now ends the
    hand, with the scores, when the game's `over(state)` is true at the deal. No other game can end at the deal.
  - Blackjack's pages dealt the hole card face down and never turned it. Its `room.js` now gives every page the deal's events when
    the hand ended at the deal, and `dealShow` plays them.
  - Two tests in `games/blackjack/tests/room.test.mjs`.
  - `mp.mjs` reports hands that ended at the deal (`endedAtDeal`).
  - **Confirmed in the browser:** `recordings/blackjack/mp-2026-12-11-02-38`. Room B's hand 5 ended at the deal; every page drew it
    (the drawing check has no problems), and the room played all 12 hands. 0 problems, 0 page errors.
- **Blackjack: late surrender in the European game.**
  - A surrendered hand got half back even when the dealer then turned up blackjack, which is early surrender. It gave the player the
    edge on one deck: −0.63%.
  - Without a hole card, a dealer blackjack now takes the whole point. The rules, the strategy calculator and the Settings note all
    say so, with tests.
- **Blackjack: the menu's house edge is baked** (`src/rules/edges.js`, `npm run bake-edges`).
  - The menu worked it out before answering: 130 ms in Node here, about half a second on a phone.
  - That made Blackjack load 350-400 ms slower on phones than every other game.
  - A test checks all 16 rule sets against the calculator.
- **Blackjack's viewport check: cards in flight.**
  - After the rebuild, one run flagged "plate 3 covers card 84" on the small landscape phone: Volt's plate over a card that was on
    its way from the shoe, which sits beside that plate.
  - `visible()` now marks the cards still moving, and the check counts only cards that have landed. Two runs since: 9 profiles,
    0 problems.
- **`mp.mjs`: joining.**
  - It waits up to 60 s for the Join form or the room, and leaves a screenshot if it sees neither.
  - This was found when a run timed out because another browser check was running alongside it.

## Checks

| Check | Result |
|---|---|
| `npm test` (root) | 372 pass, 0 fail (after every fix) |
| `deploy --dry-run`, all ten | ok |
| `viewports`, all ten | 9 profiles, 0 problems each (Blackjack again after its fixes: twice, 0 problems) |
| `lessons` (laptop) | every lesson in every game; the new games also on phone and small phone (Go Fish on tablet too) |
| `play`, all ten | `solid normal 3 laptop` and `clicker easy 2 phone`: 20 of 20, 0 page errors (Blackjack's phone run again after its fixes: ok) |
| `sim`, `balance`, the seven older games | all ok, every target met. Crazy Eights' Learner on Normal won 25.0% (floor 24%) and Solid on Easy 35.0% (floor 35%): unchanged from plan 0, since the runs are seeded and only the `refill` event's data changed |
| `npm run mp` | Crazy Eights ok, Go Fish ok, Blackjack ok after the fix, Spider ok (in Wave 1) |

## Size and load time

Gzip before play, and the time until the menu answers (the median of 5; slow phone = Fast 4G with a 4× slower CPU). Plan 0's figures
are in brackets.

| Game | Before play | Laptop | Phone | Slow phone |
|---|---|---|---|---|
| Crazy Eights | 214.9 KB (205.0) | 233 ms (227) | 775 ms (741) | 1197 ms (1174) |
| Big Two | 219.1 KB (210.3) | 236 ms (240) | 772 ms (724) | 1184 ms (1178) |
| Solitaire | 222.3 KB (212.4) | 244 ms (231) | 807 ms (783) | 1258 ms (1204) |
| Bridge | 231.9 KB (222.7) | 239 ms (243) | 795 ms (765) | 1214 ms (1211) |
| Dou Dizhu | 227.5 KB (218.7) | 248 ms (244) | 811 ms (785) | 1249 ms (1232) |
| Guandan | 224.0 KB (215.0) | 247 ms (243) | 829 ms (788) | 1248 ms (1236) |
| Shengji | 229.0 KB (219.5) | 245 ms (248) | 838 ms (821) | 1294 ms (1244) |
| Blackjack | 219.6 KB | 236 ms | 776 ms | 1214 ms (328 / 1186 / 1603 before the baked edge) |
| Go Fish | 216.9 KB | 238 ms | 792 ms | 1201 ms |
| Spider | 221.6 KB | 244 ms | 823 ms | 1259 ms |

- Every game is about 9-10 KB larger before play than at plan 0, against the plan's estimate of 3 KB for rooms. Part 1's work is in
  that too (the no-crossing shows, Pip's placement); it hasn't been broken down. All are under the 260 KB budget, the largest
  (Bridge) by 28 KB.
- Phones load about 30-50 ms slower than at plan 0; every game is interactive in under 1.3 s on the slow phone (Spec: 2-3 s).

## Frame rates (`perf`)

- **On the GPU:** 58-60 fps at every level with the CPU slowed 1×, 4× and 6×, with a p95 frame of 16.8 ms.
  - Shengji, Go Fish and Blackjack each have a 33 ms p95 at 6× on Medium or High, in play (Blackjack's in the shuffle too).
  - Blackjack's Medium and High dip to 53-54 fps there (the shuffle and play). Low holds 59-60.
- **In software (SwiftShader), as at plan 0:**

  | Games | Low | Medium and High |
  |---|---|---|
  | 52-card games | 17-19 fps | 6-7 fps |
  | Guandan and Shengji | 15 fps | 5-6 fps |
  | Solitaire, Spider and Blackjack | 13 fps | 4-5 fps |
