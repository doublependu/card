# Next 2: what plan 2 fixed, how it was checked, and what to do next

Plan 2 fixed the three issues in `ai/prompt_2.md`:

1. **A selected card covered a neighbour's corner.** Now no selected card covers any part of another card's rank, in any layout, on
   any screen the checks use.
2. **Plays on the table were in the wrong order, or seemed to miss a card.** Now every card of a play ends exactly in its pose, in the
   row's order. No card passes through another on the way, at 52, 54 or 108 cards.
3. **Big Two got stuck at the start of the next hand.** The result card's Score sheet paused the game, and its Back didn't resume it.
   Now it resumes, in all seven games with that result card.

Nothing is deployed and nothing is committed. Every fix is in shared code, so all ten games get them when you deploy.

## Two changes to the plan

- **Decision 4 went the other way: the robots keep the packet, put in order before it lifts.**
  - The plan picked laying a play down card by card. That can't be done without crossings at any useful pace.
    - Each card has to start under the one before it in the fan, and end on top of it in the row. So the two swap which is on top
      in mid-air, while they're only a few centimetres apart.
    - I measured it in a stand-in run with a five-card play from a 52-card fan: 148 cuts with 0.035 s between cards, 89 at 0.08 s,
      and 28 at 0.12 s.
  - The packet turns over as one block, and that reverses its order. So it only has to be in the right order before it lifts: the
    first card to land on top.
  - **One pack (Big Two, Dou Dizhu, Go Fish):** before the packet lifts, the leaving cards change places unseen with the fan's top
    cards. All the backs are the same, so nobody can tell. It looks the same as before and takes as long: 0.53 s at normal speed
    for any play of two cards or more.
  - **Two packs (Guandan, Tractor):** a card can change places unseen only with one that shows the same back, so a leaving card may be
    stuck under a card that stays. So the leaving cards are pulled out one at a time, the first to land first.
    - Each slides out from under the fan, then rises to just under the ones pulled out before it, which wait in the air.
    - Then the packet turns over and spreads, as with one pack.
    - It takes longer. On the stand-in table at normal speed: 0.77 s for a pair, 0.93 s for four cards and 1.10 s for six, against
      0.53 s with one pack.
    - A single card that a card of the other back lies on slides out the same way, then flies. That ends today's pass-throughs.
  - Your own plays are as before, one card at a time from your hand. They now land in the order of their poses' heights too, not in
    the order the cards were given. That matters for Tractor, whose poses are by sort order.
- **Part 2 needed more than the drawn height.** The depth that keeps a lifted card behind its neighbours had two more errors, both
  larger than one step of the hand's order (0.7 mm):
  - **The lean correction was linear.** At the bottom of the screen it was off by about 0.9 mm. `pose3d` now uses the exact form for a
    tilted card. Every card's depth at any point of the screen is then the same factor of its place in the hand's order.
  - **The size was a fixed approximation.** Cards low on the screen were drawn up to 7% taller than the layout said, so in Columns
    each card's top edge sat a few pixels above the layout's place and cut into the suit of the card above. The size now puts
    each card's top edge, where its index is, exactly where the layout says (to 0.00 px in the check). The hand's cards are a few
    percent smaller on screen than before.
  - **Columns with several cards selected:** each selected card opens its column by LIFT / k, where k is how many of that column are
    selected. So the column's top never rises more than the one lift the band leaves room for.

## What changed

| Prompt item | Fix | Files |
|---|---|---|
| 1. Selected card covers a corner | Depth from where the card is drawn, in the exact form; size exact at the top edge; in Columns the cards above a selected card rise with it (`liftsFor`) | `shared/src/hand/hand.js`, `layout.js` |
| 2. Plays in the wrong order | The packet ordered before it lifts (one pack), or pulled out card by card into the air (two packs); every card snapped to its exact pose at the end; `spreadFlat` aims for the poses' order | `shared/src/table/table.js` |
| 3. Stuck next hand | `openSheet`'s Back resumes what it paused; the seven result cards call `openSheet()`; `gate()` resumes a pause with nothing on screen and logs an error | `shared/src/app.js`, `game/controller.js`, seven `games/*/src/play.js` |

**Also fixed: in a room's second match, a page's Next hand could be lost.** The room check (`npm run mp`) found this in Guandan.
The bug was there before plan 2.

- A page sends each Ready once, under a key made from the hand's number. A new match numbers its hands from 1 again, so a page that
  had played match 1 dropped its Ready for every hand number it had used there. Each such hand then waited for the room's 20 s
  Ready timer.
- The dealing page's robot moves have the same kind of key (hand and ruling). A page that dealt in both matches would have skipped
  the robots' moves at numbers it had used there. The same goes for a voided hand that the same page deals again under the same
  number.
- Earlier runs passed by luck: the pages had reloaded, or the dealer's key set had grown past 400 and dropped the old keys.
- Fix: both keys carry the deal's first commitment, which is new for every deal (`shared/src/net/room-page.js`). There's a test in
  `room-state.test.mjs`.

**New checks:**

- `shared/tests/hand-cover.test.mjs` uses the real layout, lifts and `pose3d`. Rays go through points across every card's rank and
  suit, on 9 screens, in 4 layouts, with 5-33 cards, and with each card selected alone and in runs of 2-5.
  - Old code: 1,878-2,394 covered corners per screen. New code: 0.
  - One cover is allowed, as Decision 3 chose: in rows, a selected card may cover the suit under a back-row card's rank.
- A new case in `shared/tests/deal.test.mjs`: plays of 2-8 cards from anywhere in the fans, and Dou Dizhu's 20, at 52, 54 and 108
  cards, High and Low. Half of them give their poses in Tractor's sort order.
  - Old code: cards ended 0.6-0.9 mm off their poses, so they were stacked wrong, and there were pass-throughs at 108.
  - New code: every card within 1e-6 of its pose, and 0 crossings.
- `shared/tests/pause.test.mjs`: the pause gate, and its safety net.
- `npm run play` opens the result card's Score sheet and goes Back before every second hand. It names a stall where the game is
  paused with nothing on screen, after 3 s. The test hook reports `paused`.
  - On the old Big Two build it stalled after hand 1.

## Measured (2026-12-27 and 28, this PC: RTX 3060; phones emulated)

- **`npm test` (root):** 413 tests, all pass (399 before plan 2).
- **`npm run build` (root):** all ten pass the 260 KB budget and the single-file check. Each game's code before play grew by 1.1-1.2
  KB gzip (Big Two 220.4 → 221.6 KB). The plan estimated well under 1 KB. The largest game is still Bridge, at 235.3 KB.
- **`npm run play`** with the Score sheet step (3 hands, laptop): Big Two, Crazy Eights, Bridge, Dou Dizhu, Go Fish, Guandan and Tractor
  all pass, with 0 page errors. The step ran in each (once, after hand 1).
  - Big Two, Guandan and Tractor ran again at normal speed, after the last change to the pull-out, for the reels: 2 hands each, 0 page
    errors.
- **`lessons` (laptop) and `viewports` (9 profiles)** in Big Two, Dou Dizhu, Guandan, Tractor and Go Fish: every lesson finishes, and
  0 problems. Lessons on a phone in Big Two (7/7) and Guandan (9/9), 0 page errors.
- **`npm run mp`:**
  - Big Two passes: 14 + 8 hands (its own counts), 0 problems (`recordings/big-two/mp-2026-12-27-12-10`).
  - Guandan's first run found the second-match bug above: 2 problems, hands 9 and 10 each about 19.5 s after the last Next hand.
  - After the fix, Guandan passes twice: once with the match count in the keys (`recordings/guandan/mp-2026-12-27-12-48`), and
    again with the final keys, the deal's commitment (`recordings/guandan/mp-2026-12-27-13-26`). Each was 12 + 8 hands with 0
    problems, every next hand within 0.7-1.3 s.
  - No match ended in either run, so the second match is covered only by the new unit test.
- **`loadtime`, Big Two** (median of 5): 231 ms on a laptop, 763 ms on a phone, 1205 ms on the slow phone (`next_1`: 232 / 787 /
  1252). The Spec allows 2-3 s, and 4 s at most.
- **`perf` at Low and High, Big Two and Guandan:** the same as `ai/next_1.md`.
  - On the GPU: 59-60 fps, with a p95 frame of 16.8 ms, at both levels with the CPU slowed 1×, 4× and 6×.
  - In software (SwiftShader): Big Two 18 fps on Low and 6 on High; Guandan 15 and 5 (`next_1`: 17-18 / 5-7 and 14-15 / 4-5).
  - Draws and triangles are the same: 6 draws on Low and 12-13 on High, 48 k triangles at 52 cards and 82-84 k at 108.
- **`npm run deploy -- --dry-run`:** all ten pass.

## Screenshots (`ai/next_2/`, Big Two, seed 3; before is the last commit's code, unchanged since c4e5; after is this checkout)

- `laptop-arc.png`: the lifted 7♦ hid the 8♠'s corner. Now it shows.
- `phone-rows.png`: the lifted front-row 10♥ hid the 10♠ beside it entirely. Now the 10♠ shows. As Decision 3 chose, the 10♥
  still covers part of the suits under the back row's ranks while it's selected.
- `laptop-columns-pair.png`: the 4♥ selected at the foot of the 4s column hid the 4♣ above it entirely. Now the column opens, and
  all three 4s show.
- `phone-columns.png`: the lifted 5♦ hid the 6♥ and 7♦ columns. Now they show.

## Reels, for your review

- `npm run play` at normal speed, with video: `recordings/big-two/play-solid-normal-laptop-2026-12-27-13-11`,
  `recordings/guandan/play-solid-normal-laptop-2026-12-27-13-13` and `recordings/shengji/play-solid-normal-laptop-2026-12-27-13-17`. In
  each folder, the larger `.webm` is the game.
- In Big Two's, at 8.0-8.6 s, Sprocket (top) plays a full house. The packet lifts, turns over and spreads into J J A A A in about
  0.5 s, as before.
- In Guandan's, at 41.9-42.9 s, Sprocket (top) leads a straight A-5. The five cards slide out from under the fan one at a time, then
  turn over and spread into A 2 3 4 5.
- **Something I noticed:** at the top seat, the slide-out happens mostly behind the seat's name plate. For about 0.7 s you see cards
  peeking out from under the plate. If that looks wrong, the pull spot could move further toward the middle, clear of the plate. The
  crossing check would show whether there's room before the play row.

## Not verified

- **"The card to its left."** I fixed what I could reproduce (plan 2, Decision 1). If you see a selected card cover the card on its
  left in the same row, tell me the device and the hand layout.
- **A real phone.** The depth fix is geometry and doesn't depend on the GPU, but it has only run on emulated phones.

## What to work on next

In my order of value:

1. **Your review of the robots' plays,** in the reels (above). Most of all, the pull-out in Guandan and Tractor, the one look that's
   new. If it's too slow, there are two refinements:
   - **Pull out only when it's needed.** Check first whether unseen swaps, each within one back, already give the order. Also, cards
     with the same face (a Tractor pair is one card from each pack) can trade poses, since their backs don't show once they're face
     up. That would skip the pull-out in about half of Tractor's pairs.
   - **A quicker pull-out:** start each card's slide before the last one's rise has ended. The crossing checks will show how much
     overlap they allow.
2. **One real phone:** a hand in Rows and in Columns with a card selected. It should look like `ai/next_2/phone-*.png`.
3. **Carried over from `ai/next_1.md`, in its order:**
   - a real room session on hub.p3p2.me (two phones and a laptop);
   - real devices (an entry-level Android phone, an iPhone, an integrated-GPU laptop);
   - room refinements (Shengji's two declarations in the same instant; Bridge's robots claiming);
   - plan 0's list (robot depth, the small layout items, code consolidation);
   - more games on the same base (Hearts and Spades, with Bridge's room as the model).

## Files

```
ai/next_2.md, ai/next_2/           this summary, with before-and-after screenshots
shared/
  src/hand/hand.js                 pose3d: the exact depth for a tilted card, and the exact size at its top edge; lifts from liftsFor
  src/hand/layout.js               liftsFor: Columns open at a selected card; Columns cards carry col and row
  src/table/table.js               plays from a fan: the packet ordered first (one pack), or pulled out card by card (two packs);
                                   exact poses at the end; placeInFan, pullPose, slideOut, covered
  src/app.js                       openSheet's Back resumes what it paused; the test hook's `paused`
  src/game/controller.js           gate(): a pause with nothing on screen ends itself, with an error logged
  src/net/room-page.js             Ready and robot-move keys carry the deal (a second match lost Next hand)
  tests/room-state.test.mjs        + a page's Next hand counts in every deal
  tests/hand-cover.test.mjs        new: no selected card covers another card's rank, in any layout
  tests/pause.test.mjs             new: the pause gate and its safety net
  tests/deal.test.mjs              + plays from fans end in their poses, 0 crossings at 52, 54 and 108 cards
  tools/play/run.mjs               the result card's Score sheet and Back on every second hand; "paused" stalls named
  API.md                           openSheet, gate, play, placeInFan, liftsFor, the hook's `paused`
games/
  big-two/ crazy-eights/ bridge/ doudizhu/ guandan/ shengji/ go-fish/
    src/play.js                    the result card's sheet: this.app.openSheet()
recordings/<id>/                   git-ignored, as before
```
