# Next 1: what plan 1 built, how it measures, and what to do next

Plan 1 is built:

- the analytics fix;
- poker's updates (shows in which no card passes through another, Pip's Previous and placement, Low's shadows);
- Tractor's other names;
- rooms in all ten games: a dealt table in the eight card games, a race in Solitaire and Spider;
- three new games: Blackjack (`ca7`), Go Fish (`ca8`) and Spider (`ca9`).

Nothing is deployed. `npm run deploy -- --dry-run` passes for all ten.

## How it was built

1. **Parts 1-3, in this checkout:**
   - Part 1: the fixes and poker's updates across the seven games.
   - Part 2: the room layer in `shared/src/net/`, with Crazy Eights as the worked example.
   - Part 3: the patience pieces in `shared/src/patience/` and the race, with Solitaire.
2. **Wave 1: Blackjack, Go Fish and Spider,** built by one session, one game after another. So there were no pending shared requests:
   each summary lists the shared changes it made. Summaries: `ai/next_1/blackjack.md`, `go-fish.md`, `spider.md`.
3. **Merge 1:** every game's checks, and three fixes:
   - a room hand that ends at the deal;
   - Blackjack's late surrender;
   - Blackjack's baked house edge.

   See `ai/next_1/merge-1.md`. You committed it as `7e4ba7d`.
4. **Wave 2: rooms in Big Two, Dou Dizhu and Guandan (Part 7), then Bridge and Shengji (Part 8),** by one session, one game after
   another. Again there were no pending requests. The shared changes are in the games' summaries: `big-two.md` and `guandan.md` for
   Part 7's, `shengji.md` for the open phases.
5. **Part 9:** the checks below, the README's room list, and this file.

Each game's summary (what's in, its numbers, what's left, its shared changes) is `ai/next_1/<id>.md`, with screenshots in
`ai/next_1/<id>/`. The interfaces, rooms included, are in `shared/API.md`.

## Measured after Part 9 (2026-12-12, this PC: RTX 3060; phones emulated)

- **`npm test` (root):** 399 tests, all pass (372 at Merge 1, 263 at plan 0).
- **`npm run build` (root):** all ten pass the 260 KB budget and the single-file check.
- **`npm run deploy -- --dry-run`:** all ten pass.
- **Browser checks:**
  - `play`, `lessons` and `viewports` (9 profiles, 0 problems) pass in every game. Wave 2's five games ran them again after their
    rooms: lessons on laptop and phone, `viewports`, and `play` with 0 page errors.
  - `sim` and `balance` meet every target. The seven older games' numbers are as in `ai/next_0.md`: the runs are seeded, and rooms
    changed none of them.
- **`npm run mp`, the room check, passes in all ten:** Crazy Eights, Solitaire (race), Blackjack, Go Fish, Spider (race), Big Two,
  Dou Dizhu, Guandan, Bridge and Shengji. Wave 2 changed the shared room code, so Crazy Eights' ran again after it
  (`recordings/crazy-eights/mp-2026-12-12-07-24`): 20 + 12 hands, 0 problems. Blackjack's and Go Fish's ran before it, and their
  room tests pass.

| Game | Before play (gzip) | Single file | Lessons | Load: laptop | Load: phone | Load: slow phone | Room |
|---|---|---|---|---|---|---|---|
| Crazy Eights | 214.9 KB (214.9) | 0.86 MB | 6/6 | 236 ms (233) | 781 ms (775) | 1264 ms (1197) | 2-5 seats |
| Big Two | 220.4 KB (219.1) | 0.88 MB | 7/7 | 232 ms (236) | 787 ms (772) | 1252 ms (1184) | 3-4 seats |
| Solitaire | 222.3 KB (222.3) | 0.89 MB | 5/5 | 244 ms (244) | 875 ms (807) | 1307 ms (1258) | race |
| Bridge | 234.1 KB (231.9) | 0.97 MB | 14/14 | 242 ms (239) | 849 ms (795) | 1273 ms (1214) | 4 seats |
| Dou Dizhu | 229.2 KB (227.5) | 0.91 MB | 8/8 | 249 ms (248) | 871 ms (811) | 1314 ms (1249) | 3 seats |
| Guandan | 226.5 KB (224.0) | 0.92 MB | 9/9 | 246 ms (247) | 873 ms (829) | 1306 ms (1248) | 4 seats |
| Shengji | 232.2 KB (229.0) | 0.93 MB | 9/9 | 243 ms (245) | 841 ms (838) | 1348 ms (1294) | 4 seats |
| Blackjack | 219.7 KB (219.6) | 0.87 MB | 7/7 | 231 ms (236) | 798 ms (776) | 1237 ms (1214) | 1-5 seats |
| Go Fish | 216.9 KB (216.9) | 0.86 MB | 4/4 | 232 ms (238) | 791 ms (792) | 1253 ms (1201) | 2-6 seats |
| Spider | 221.6 KB (221.6) | 0.89 MB | 5/5 | 237 ms (244) | 819 ms (823) | 1310 ms (1259) | race |

Merge 1's figures are in brackets.

- **Load time** is the time until the menu answers, the median of 5. The slow phone is Fast 4G with the CPU slowed 4×.
  - Every game is interactive in under 1.4 s on the slow phone (Spec: 2-3 s, 4 s at most).
  - The phone figures are up to 70 ms above Merge 1's, but that is noise, not the rooms. Solitaire, Spider and Go Fish ship the same
    bytes as at Merge 1 and moved as much. Crazy Eights, run again alone, gave 237 / 798 / 1232 ms.
- **Size:**
  - Wave 2's rooms added 1.3-3.2 KB before play to each of its five games. The room code itself loads only when a room opens.
  - The largest game is Bridge, 26 KB under the budget.

**`perf`** (one game at a time; the shuffle, the deal and play at each graphics level):

- **On the GPU,** 53-60 fps at every level with the CPU slowed 1×, 4× and 6×.
  - The p95 frame is 16.8 ms, except at 6× on Medium or High, where it is 33 ms in 1-4 runs a game.
  - Blackjack also has a 33 ms p95 on Low at 6× (57 fps).
  - This is within run-to-run noise of Merge 1. Crazy Eights, whose code didn't change, went from 0 such runs to 2, then 1 on a
    rerun.
- **In software (SwiftShader,** the pessimistic stand-in for a weak integrated GPU), as at Merge 1:

  | Games | Low | Medium and High |
  |---|---|---|
  | 52-card games (Crazy Eights, Big Two, Bridge, Dou Dizhu, Go Fish) | 17-18 fps | 5-7 fps |
  | Guandan and Shengji (108 cards) | 14-15 fps | 4-5 fps |
  | Solitaire, Spider and Blackjack | 12-13 fps | 4-6 fps |

- **Graphics memory:**

  | Level | Atlas | Draws | Triangles |
  |---|---|---|---|
  | Low | 6.5 MB | 6-7 | 4-7.5 k |
  | Medium and High | 26 MB | 9-13 | 48 k (52 cards), 76 k (Blackjack's shoe), 82 k (108 cards), 89 k (Spider) |

**Room messages** (one hand per game with random legal moves, as JSON before sealing; this measures the plan's "Not verified" item):

| Game | A page's deal (its masked state) | Later updates: median, max | A public ruling: median |
|---|---|---|---|
| Crazy Eights | 0.5 KB | 355 B, 467 B | 115 B |
| Big Two | 0.5 KB | 372 B, 960 B | 119 B |
| Bridge | 0.8 KB | 276 B, 667 B | 147 B |
| Dou Dizhu | 0.6 KB | 345 B, 1.1 KB | 119 B |
| Guandan | 0.8 KB | 360 B, 1.1 KB | 135 B |
| Shengji | 1.1 KB (all 25 cards, sealed at once) | 326 B, 831 B | 164 B |
| Blackjack | 1.2 KB | 735 B, 1.1 KB | 268 B |
| Go Fish | 0.4 KB | 495 B, 659 B | 228 B |

The plan estimated 5-15 KB for a 108-card masked state. It is about 1 KB, because every card is a small number (a hidden one is a
stand-in's number).

## Rooms, game by game

Every card game has the same room:

- one page deals and rules on each move;
- each hand is sealed to its player, and each card's commitment is checked as it's shown;
- robots fill empty seats and stand in for absent players;
- the status line, catch-up and the table screen;
- a hand dealt again from another page when the dealing page goes quiet for 30 s.

What each game adds:

- **Crazy Eights** (Part 2): the worked example.
- **Blackjack:**
  - the hole card and the shoe stay hidden;
  - a fresh committed shuffle each hand;
  - a hand can end at the deal (the dealer's blackjack).
- **Go Fish:**
  - the others' hands and the pond stay hidden;
  - what's handed over, a lucky fish and the books are shown;
  - `mp` uses the quick ending, since a hand is a whole game.
- **Big Two:** every play is shown, and the hands are turned up at the end, as offline.
- **Dou Dizhu:**
  - the bids are public;
  - the landlord's three cards are shown when the auction ends: to everyone, or to the landlord alone under the house rule;
  - a deal everyone passes is thrown in, and doesn't count towards the match's length.
- **Guandan:**
  - every tribute card and every card given back is shown face up as it crosses;
  - the match (each team's level, the declarers, who pays tribute, the tries at A) is kept in the room's log. When a team wins at A,
    New match starts the next.
- **Bridge:**
  - dummy is shown after the opening lead, and the declarer's page plays dummy's cards; a human dummy watches;
  - the dealing page checks every claim against every lie of the defenders' cards;
  - the auction is public;
  - Chicago or rubber scoring.
- **Shengji:**
  - the deal runs on the room's clock: each page gets its 25 cards sealed at once, and draws them by the deal's server time;
  - anyone may declare as their cards come, and the referee accepts a declaration only if its cards had been dealt by the move's
    server time;
  - the kitty is sealed to the starter, and the buried eight are shown at the end;
  - the referee rules on throws.
- **Solitaire and Spider:** a race on the same deal, each player starting when they like. Every page replays each result from the
  seed and drops one that doesn't add up.

## The plan's "Not verified" list, now

- **The live analytics fix:** still unverified. `npm run live` settles it after you deploy (it only reads).
- **hub.p3p2.me:** still untested. Its Turnstile check stops scripts, so every room check ran on the local Docker p3p2 0.2.0.
- **Message sizes:** measured (above), about a tenth of the estimate.
- **How much of each controller survives on a masked state:** all of it, in every game. The main change in each was to read its
  own seat (`me`) where it had assumed seat 0. Bridge also lays out dummy by seat, and Shengji draws a deal it receives all at once
  by the room's clock. Each game's summary lists what changed.
- **Spider on a 360 px upright phone:** passes `viewports` and its lessons.
- **Real weak hardware and iOS Safari:** still unverified, as at plan 0.
- **House rules:**
  - Blackjack's settings cover the common ones; Go Fish is Pagat's, with its quick ending as a setting;
  - the Chinese games are as in `ai/next_0.md`.

## Open questions for you

1. **Before deploying:**
   - Are the three new Worker names (`blackjack`, `go-fish`, `spider`) free in your Cloudflare account?
   - Are there no DNS records yet on their Custom Domains, `ca7`, `ca8` and `ca9.maize.live`?
   - After you deploy, `npm run live` checks the CSP and that the offline file carries no beacon.
2. **The plan 0 questions still open** (`ai/next_0.md`):
   - Shengji's failed throw (any other player, or only an opponent?);
   - Guandan at Hard over full matches;
   - the Chinese games' house rules.
3. **Rooms in Bridge: should the robots claim?** In a room, the robots play every deal out. The referee already checks a human's
   claim against every lie of the cards, so robots' claims could go through the same check and end deals sooner.

## What to work on next

In my order of value:

1. **A real room session on hub.p3p2.me.**
   - Two phones and a laptop, a few hands each of Crazy Eights, Tractor and Bridge.
   - This covers what `npm run mp` can't: real background timers, a phone locking mid-hand, a slow network, and the status line and
     Declare buttons on a real small screen.
   - Tractor's clock-paced deal has only run with every page on one machine. A real network will show whether declaring feels fair
     when the pages' delays differ.
2. **Real devices** (carried over from plan 0): an entry-level Android phone, an iPhone (Safari, `file://`) and an integrated-GPU
   laptop. The software-rendering numbers are a pessimistic floor; Low's pixel ratio is the first lever if a real weak GPU is near
   them.
3. **Your review of the new shows and the rooms' pace.**
   - The reels in `recordings/crazy-eights/reel-2026-12-10-21-07` and `recordings/shengji/reel-2026-12-10-21-08`.
   - In the room checks, a hand of Shengji took about 75 s and a Bridge deal about 30 s, with quick players. With people it will be
     the people's pace: each room's turn timer (20 s in the checks) is in the room's settings.
4. **Room refinements:**
   - In Shengji, two declarations in the same instant: the second is refused as stale and must be pressed again.
   - Bridge's robots could claim (question 3).
5. **Carried over from plan 0's list:**
   - robot depth (Dou Dizhu's Hard, Guandan's playouts, Bridge's sampling, Solitaire's draw-3 hints);
   - the small layout items (Dou Dizhu at 360×640, upright tablets, Guandan's star);
   - code consolidation (Shengji's trick loop, Bridge's claim, Big Two's search).
6. **More games on the same base.** A new card game is now a folder with rules, robots, a controller, lessons, tools and a `room.js`.
   Crazy Eights is the shortest example. Hearts and Spades would reuse the trick engine, with Bridge's room as the model for theirs.

## Files

- Every game: `games/<id>/` (README, `src/` with `room.js`, `tests/` with `room.test.mjs`, `tools/`, `wrangler.jsonc`).
- Shared code: `shared/`. Rooms are in `shared/src/net/` and races in `shared/src/patience/`; the room check is
  `shared/tools/play/mp.mjs`.
- Root: `README.md` (ten games, Multiplayer) and `THIRD_PARTY_NOTICES.md` (`@p3p2/client`, lean-qr).
- Summaries and screenshots: `ai/next_1/`.
- Recordings (videos, screenshots, `mp` reports) are in `recordings/<id>/`, which git ignores.
