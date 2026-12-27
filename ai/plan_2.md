# Plan 2: The selected card, the order of plays on the table, and the stuck next hand

This plan answers `ai/prompt_2.md` and follows the Spec in `CLAUDE.md`.

Nothing is implemented yet. This file is the only change to the repo. To find the causes, I built Big Two and drove it in Chrome,
and ran stand-in tables in Node. Those runs left only Big Two's `dist/`, which git ignores, and files in a scratch folder.

## Where things stand

- **The live games run this code.** `ca0` and `ca1.maize.live` show `v.c4e5` (checked 2026-12-27), the "itr 1, wave 2" commit. No game
  code has changed since then.
- **All three issues reproduce here.** Each has one cause, in shared code, so each fix reaches every game that has the problem.

### Issue 1: a selected card covers a neighbour's rank

- **What I saw.** These are screenshots of Big Two with one card selected:
  - **Laptop, one arc:** the lifted 7♦ hides the 8♠'s corner. That's the card to its right.
  - **Phone, two rows:** a lifted front-row 10♥ hides the 10♠ to its right entirely. It also covers the suits under the ranks of the
    back-row cards above it, including the one up and to its left. Those ranks stay clear.
  - **Columns:** a lifted 5♦ hides the 6 and 7 columns to its right. In a column of three 4s, a lifted card would cover the rank of
    the card above it.
  - **I couldn't make a selected card cover the card to its left in the same row.** The nearest match is the phone's back row
    (Decision 1).
- **The cause is depth, in `shared/src/hand/hand.js:289`.**
  - Your hand hangs in front of the camera. Each card leans back by `TILT`, so its lower edge is nearer than its top.
  - `pose3d` cancels that by bringing each card nearer by its height on screen, so the layout's order wins where cards overlap.
  - It measures that height where the card rests (`s.y`), but draws the card lifted (`s.y - s.lift`, line 292).
  - So a lifted card's lower half ends up nearer than the top of the card beside it, and draws over its corner. On a laptop's 180 px
    cards, the 40 px lift brings it about 3.1 mm nearer, while one step in the hand's order is 0.7 mm (`DEPTH_STEP`).
- **Columns also lack room.**
  - A column shows the top 0.30 of each card above (`COLUMN_STEP`). That is just its rank and suit.
  - A lift of 0.22 (`LIFT`) leaves 0.08 showing.
  - Rows show 0.45 (`ROW_STEP`), so there the rank stays clear and only the suit under it is covered.
- **Games affected:** every game where selected cards lift: Big Two, Dou Dizhu, Guandan, Tractor, and Go Fish (the rank you ask
  for).

### Issue 2: plays on the table in the wrong order

- **What a play should look like.** A row, left to right, with each card on the one to its left so every card's corner shows.
  `playPose` gives card k the height `pileY(k)` for that.
- **What happens.**
  - When a seat plays several cards from its fan, `table.play` sends them as one packet (`shared/src/table/table.js:441`, and
    `playPacket` at 454). That covers the robots offline, and every other player in a room.
  - The packet lifts off the fan, turns over as one block, then spreads into the row (`spreadFlat`, 560).
  - The spread keeps each card on its side of every card it overlaps for as long as they overlap. That's plan 1's no-crossing rule
    (`Layers`). The cards of a play overlap the whole way, so they land in the packet's order.
  - That order is whatever the fan's swaps left (`fromTop`, 582), reversed by the turn.
  - `spreadFlat` gives `Layers` the starting order as the ranks to aim for (line 562), so nothing can put the cards right.
- **Measured** on a stand-in table in Node: the deal, then plays from the fans. Each line lists the cards left to right, as each one's
  place from the bottom (0 = lowest). A right play reads 0 1 2 3 4.
  - 52 cards: a five-card play `0 1 3 4 2`, a three-card play `1 2 0`. Other plays came out right.
  - 108 cards: `0 3 5 2 3 1` (two cards at the same height), `0 2 4 1 2`, and a pair `1 0`.
  - Your own plays were always right. Each card flies on its own and lands on the one before.
- **Why a card goes missing.**
  - Cards in a play are 24 mm apart, and a card is 57 mm wide. So a card that lies under both its neighbours is covered from both
    sides, entirely.
  - In `0 2 4 1 2`, the fourth card lies under the third and the fifth. In a Big Two four of a kind (five cards), you'd see four.
- **Why "sometimes".** When a play is beaten, it steps down to its exact poses (`games/big-two/src/play.js:391`), which puts it back
  in order. So it's mostly the play to beat that looks wrong.
- **Found while checking: at 108 cards, plays from a fan also pass through cards.** In Guandan and Tractor the fan holds two backs.
  A leaving card can only change places, unseen, with a staying card that has the same back. When there's none above it, it rises
  through the cards above it: 4-20 pass-throughs a play in the stand-in run. `deal.test.mjs` plays from fans only at 52 cards, so
  nothing caught it.
- **Games affected:** every play of several cards from a fan: Big Two, Dou Dizhu, Guandan and Tractor. Go Fish's books come off the
  fan the same way, but a book lies almost squared, so its order hardly shows.

### Issue 3: stuck at the start of the next hand

- **Reproduced in Big Two:**
  1. At the hand's result card, press **Score sheet**, then **Back**, then **Next hand**.
  2. The shuffle and the deal run, then the first turn never comes.
  3. **Pause** then **Resume** frees it. So does a reload, which deals the saved match's next hand. That's the different hand you
     got.
- **Without the Score sheet, nothing gets stuck.** Three hands played through on a laptop and a phone, with the Full shuffle, at
  normal and fast speed, and with taps that skip the shuffle and the deal.
- **The cause is `openSheet`, in `shared/src/app.js:280`.**
  - It pauses the game when it opens from the table (line 284).
  - Its Back runs the `back` it was given instead of resuming (line 287).
  - The result card passes `() => this.app.hidePanel('playing')` (`games/big-two/src/play.js:471`), which hides the sheet and leaves
    the game paused.
  - The next hand then waits at the pause gate (`gate()`, `shared/src/game/controller.js:35`) for a Resume that never comes.
- **Games affected:** the same result card is in seven games: Big Two, Crazy Eights, Bridge, Dou Dizhu, Guandan, Tractor and Go Fish.
  - Solitaire and Spider pass no `back`, so their sheets resume.
  - The corner Score sheet button and the pause screen's Score sheet work.
- **Why the checks missed it.** `npm run play` presses Next hand straight away.

## Prompt items

| Prompt item | Cause | Fix | Part |
|---|---|---|---|
| 1. A selected card covers the rank of the card beside it | The hand's depth uses where a card rests, not where it's drawn lifted. Columns have no room for a lift | Depth from where the card is drawn. In columns, the cards above a selected card rise with it (Decisions 1-3) | 2 |
| 2. Plays on the table in the wrong order; a card seems missing | A play from a fan lands in its packet's order, not the row's | Each card leaves the fan on its own and lands in the row's order, as your own plays do. A card that can't leave the fan unseen slides out from under it (Decision 4) | 3 |
| 3. Stuck on every new hand in Big Two | The result card's Score sheet pauses the game and its Back doesn't resume | The sheet resumes what it paused, in all seven games. A pause with nothing on screen to end it ends itself (Decision 5) | 1 |
| Spec: load and render | None of the fixes adds a draw call. Together they should add well under 1 KB | Budget, `loadtime` and `perf` checked again | 4 |

## Decisions

Tell me if you want any of these changed. I most want you to confirm Decisions 1 and 4.

1. **"The card to its left": I'll make sure a selected card covers no part of any other card's corner, on any side.**
   - In one row I could only make it cover the card to its right.
   - If you saw it cover the card on its left in the same row, tell me the device and the hand layout (Settings → Hand), and I'll
     look at that case.
2. **In columns, a column opens at a selected card (my pick).**
   - The cards above it in its column rise with it, so their corners stay in view, and the selected card shows 0.52 of itself instead
     of 0.30.
   - Lifting less can't work here. A column shows only the corner already.
3. **In two or three rows, a lifted front-row card keeps its full lift (my pick).**
   - It covers the suit under the back row's ranks while it's selected. The ranks stay clear.
   - To keep the whole corner clear, front-row cards would lift 0.13 of a card instead of 0.22. On a small phone's three rows that's
     about 8 px, which is hard to see. Say if you'd rather have that.
4. **The robots lay a play down card by card (my pick).**
   - Each card leaves the fan on its own and they land in the row's order, each on the one before. That's how your own plays already
     look, and how a robot's single card already leaves its fan.
   - A five-card play takes about 0.14 s longer.
   - **Why not keep the packet.** It would need sorting before it turns over. In Guandan and Tractor the packet's top card shows its
     back, which can leave one card that has to hop out from under its neighbours and back in. Card by card needs none of that, and
     is the same code path for one pack or two.
   - Plan 1 made the packet so that several cards leave the fan together, as a real hand puts them down. Say if you'd rather keep that
     look, and I'll order the packet instead.
5. **A pause that nothing on screen can end, ends itself (my pick).**
   - If the table is showing with no pause screen or panel open and the game is still paused, the next turn resumes it.
   - It also logs an error, so the play scripts fail on it.
   - The sheet fix is the real fix. This is a safety net for the next path that forgets to resume.
6. **Deploys stay yours,** as before. I stop at `npm run deploy -- --dry-run`. After you deploy, the corner shows the new version.

## Design

### 1. A selected card covers no other card's corner (`shared/src/hand/`)

- **Depth from where the card is drawn.** `pose3d` takes its lean from `s.y - s.lift`, the height it draws the card at.
  - A lifted card then sits behind the cards to its right and in front of the card to its left, as it does at rest.
  - Rows and columns keep their order.
  - Position and scale both follow that depth already, so nothing moves on screen. Only which card is in front changes.
- **Columns open** (Decision 2). In columns, a selected card's lift also applies to every card above it in its column.
  - The band's top already allows one lift.
  - Taps and the cursor use each card's drawn position (`cardAt` and `inCard`), so a raised card is tapped where it shows.
- **Rows** keep their lift (Decision 3).

### 2. Plays land in the row's order (`shared/src/table/table.js`)

- **The rule.** Every card of a play ends exactly in its pose, so the row is stacked as its poses' heights say. That holds for any
  game's poses: `playPose`, Dou Dizhu's `poseFor` and Tractor's `playPoses`. No card passes through another on the way, at 52, 54 or
  108 cards.
- **Card by card** (Decision 4). A play from a fan takes the path a single card from a fan takes now:
  - each card leaves the fan's top, staying above the fan until it's clear;
  - it turns face up on the way;
  - it lands in its pose, in the row's order with the play's stagger, each card on the one before.

  `playPacket` goes, or stays only if you choose the packet.
- **Off the fan's top, unseen.**
  - Before the first card leaves, the leaving cards change places with the cards above them that show the same back, as `fromTop`
    does now.
  - The leaving cards also change places among themselves, so the play's first card is on top, then its second, and so on.
  - With one pack every back is the same, so this always works: Big Two, Dou Dizhu and Go Fish.
- **When it can't, the card slides out.**
  - In Guandan and Tractor, a leaving card may have no same-back card above it to change places with.
  - That card slides out from under the fan, towards the middle of the table. It stays under the cards it lay under for as long as
    they overlap (`Layers`), then rises and flies.
  - This also ends today's pass-throughs at 108 cards.

### 3. The sheet resumes what it paused (`shared/src/app.js`, `shared/src/game/controller.js`)

- **`openSheet`'s Back** resumes the game if opening the sheet paused it, then runs `back` if there is one.
- **The seven result cards** drop their own `back` and call `this.app.openSheet()`, as Solitaire's does. Opened from the pause screen,
  the sheet still goes back to the pause screen.
- **The safety net** (Decision 5): `gate()` asks the app whether a pause screen or panel is open. If none is, it resumes, and logs the
  error.
- **The test hook** reports `paused`. `npm run play` stops with "paused, with nothing on screen" at once, instead of after 90 s.

## Checks (so these can't come back)

- **New: `shared/tests/hand-cover.test.mjs`** (Node, issue 1).
  - It uses the real `Hand.pose3d` and a stand-in camera (as in `crossings.mjs`).
  - It covers every layout (arc, two rows, three rows, columns), every screen in `hand-layout.test.mjs`, and hands of 5 to 33 cards.
  - For each card selected in turn, and runs of two to five, it checks sample points across every card's corner index (the rank and
    the suit, as `faces.js` draws them). At each point, the nearest card along the camera's ray must be that card.
  - It should fail today in every layout, and pass after.
  - If a layout fails even with nothing selected, that's a layout bug, fixed in the same part.
- **New, in `shared/tests/deal.test.mjs`** (issue 2).
  - Plays of 2 to 8 cards from the fans, and Dou Dizhu's 20, at 52, 54 and 108 cards, High and Low.
  - Every card must end within 1e-6 of its pose, and the crossing count must be 0. Today both fail.
- **`npm run play`** (issue 3). On every second hand it presses the result card's Score sheet, then Back, before Next hand. This
  should fail today in the seven games.
- **Then the usual:**
  - `npm test`;
  - `npm run build` in every game (the 260 KB budget);
  - `play`, `lessons` and `viewports` in the five games whose hands lift selected cards;
  - `play` in Crazy Eights and Bridge;
  - `npm run mp` in Big Two and Guandan, since a room draws the other players' plays through the same path.
- **The Spec.** `loadtime` in Big Two, and `perf` at Low and High in Big Two and Guandan. I expect both to match `ai/next_1.md`.
- **For your review:**
  - before-and-after screenshots of a selected card on a laptop and a phone (arc, rows and columns) in `ai/next_2/`;
  - a reel of robots' plays in Big Two and Guandan in `recordings/`.

## Parts

One session, in this checkout, one part after another. Every fix is in shared code, so there's nothing to split.

### Part 1: The stuck hand

- `openSheet`, the seven result cards, the safety net, the hook's `paused`, and `play`'s Score sheet step.
- **Done when:** `play` passes in the seven games with the Score sheet step, with 0 page errors.

### Part 2: The selected card

- The depth from the drawn height, the columns that open, and `hand-cover.test.mjs`.
- **Done when:**
  - the new test passes;
  - `lessons` and `viewports` pass in Big Two, Dou Dizhu, Guandan, Tractor and Go Fish;
  - the screenshots show no corner covered.

### Part 3: The plays

- Card-by-card plays from fans, ordered unseen, the slide-out for two packs, and the new `deal.test.mjs` cases.
- **Done when:**
  - the new cases pass with 0 crossings at 52, 54 and 108 cards;
  - `play` passes in Big Two, Dou Dizhu, Guandan and Tractor;
  - `npm run mp` passes in Big Two and Guandan;
  - the reel is recorded.

### Part 4: Checks and summary

- Everything under "Checks", across all ten games.
- **Done when:** every check passes. Then write `ai/next_2.md`, with the screenshots in `ai/next_2/`.

## Not verified

- **"The card to its left."** What I fixed is what I could reproduce (Decision 1).
- **The phone you saw it on.** I've used emulated phones only. The depth fix doesn't depend on the GPU, but check one real phone.
- **How the slide-out looks** in Guandan and Tractor. The reel shows it.

## Risks

1. **The robots' plays look different** (Decision 4). They're a quick lay-down instead of a packet turned over. The reel is there to
   review, and the packet stays possible.
2. **The slide-out needs room** in front of a fan. In Big Two, a seat's last play is swept away before its next one. If another game
   leaves cards there, the slide-out goes the other way along the fan. The crossing test at 108 cards will show which.
3. **The hand-cover test may find covered corners at rest** on some small screens, in columns, where the margin is thin. That would
   be a layout change on those screens, checked by `hand-layout.test.mjs` as well.

## Files

```
ai/plan_2.md                       this plan
ai/next_2.md, ai/next_2/           the summary, with before-and-after screenshots
shared/
  src/hand/hand.js                 depth from the drawn height; columns open at a selected card
  src/table/table.js               plays from a fan card by card, in the row's order; ordered unseen; the slide-out for two packs
  src/app.js                       openSheet's Back resumes what it paused
  src/game/controller.js           gate(): a pause with nothing on screen ends itself, with an error logged
  tests/hand-cover.test.mjs        new: no selected card covers another card's corner, in any layout
  tests/deal.test.mjs              + plays from fans end in their poses, 0 crossings at 52, 54 and 108 cards
  tools/play/run.mjs               the result card's Score sheet and Back on every second hand; "paused" stalls named
games/
  big-two/ crazy-eights/ bridge/ doudizhu/ guandan/ shengji/ go-fish/
    src/play.js                    the result card's sheet: this.app.openSheet()
recordings/<id>/                   git-ignored, as before
```
