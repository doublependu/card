# Shengji 升级 / Tractor: summary (plan 0, Part 9)

Everything is in `games/shengji/`. Nothing outside it was changed or added, apart from this file, the screenshots in
`ai/next_0/shengji/`, and the recordings in `recordings/shengji/` (which git ignores). No new dependencies.

## What's in

- **Rules** (`src/rules/`), pure functions. The shared trick engine's `check` can't take Shengji's follows (it compares the move
  against an enumerated list, and a throw can be replaced by part of itself), so `shengji.js` runs its own trick loop on the shared
  combos and card ids (shared request 1).
  - `cards.js`: the trump order as keys (red joker, black joker, the level card of the trump suit, the other level cards equal, the
    trump suit with the level taken out), no trumps, points (5, 10, K: 200 in all), sorting, card text.
  - `combos.js`: singles, pairs, tractors (pairs in a row, across the gap the level leaves, and in trumps across the level cards and
    jokers), throws; what a follower owes a lead (as many of the suit as they have, as many pairs, then tractors) with the reason a
    follow is refused; which play wins a trick (same shape only; a throw only by all trumps with as many pairs); the throw's check
    against every other player, failing to its smallest beatable part; spreads of legal leads and follows for robots and hints.
  - `shengji.js`: `create`, `apply`, `check`, `legal`, `view`, `setup`. The deal card by card with declarations (a level card; a pair
    overrules a single; a pair of jokers overrules a pair and means no trumps; red over black); in the first hand the first to declare
    starts, and nobody declaring deals again; later hands with no declaration turn the kitty up (the first level card names trumps, else
    the highest card). The starter picks up the kitty and buries 8; the failed-throw penalty (10 a card withdrawn, to the other side);
    the defenders' tally; the kitty's points × 2 × the cards led if the defenders win the last trick.
  - `levels.js`: the level table (declarers up 3/2/1 under 0/5-35/40-75; defenders take over at 80, up 1 per 40 more), the next
    starter, and the settings: levels "skip freely" (Pagat), "must play 5, 10 and K", "skip no levels"; Simple A (off: A must be won as
    declarers); short match (both teams start at 10).
- **Robots** (`src/bots/decide.js`, in `bots/worker.js`): declare by suit length and strength (by personality, keen bidders declare on
  shorter suits, others wait longer), overrule opponents but not partner, no trumps with aces and pairs and no long suit; bury towards voids, low cards, points only when their trumps should
  take the last trick; each play scored by its chance of winning (from the unseen cards, voids and missing pairs shown, and cards
  shown in declarations) times the points at stake, less what the cards are worth kept (jokers and top trumps held), pairs kept for
  following pairs, sure throws of top cards, feeding points to a trick partner is winning, trumping in when void, leading a suit
  partner is void in. Hard plays its best four out over sampled deals from six cards a hand down. Easy forgets cards and voids. A
  `TUNE` table sets each difficulty's slips and memory for this game (set by `npm run balance`). Partner is one notch better on Easy
  and Normal (`levelFor(seat, true)`).
- **Table** (`src/play.js`): 108 bridge-size cards, palette brocade, seating anticlockwise (East on your right plays after you). The
  deal is paced card by card from the stack (about 6 s at normal speed) with the Declare buttons in the action bar ("Declare ♠",
  "Pair ♠", "No trumps"; a ghost "Declare" when you have nothing to show); after the last card everyone gets a last chance (1.6 s for
  you). Declarations lie face up in front of the declarer; an overruled one stays, dimmed; a toast says who overruled whom. Trumps
  get the trump band (`MARK.trump`) as soon as they're known (the level cards and jokers during the deal). The starter's plate says
  "Takes the kitty", the kitty flies to them; you get 33 cards and Group / Sort / Bury (Bury names the points you'd bury; Group
  suggests 8). Leads: tap cards, the Play button names the play ("Tractor, 7♠ 7♠ 8♠ 8♠", "Throw, ♥ K-K-A") or says why not; cards
  that can't follow are dimmed; double-tap plays. A failed throw shows the whole throw, then takes back the rest with the penalty. The
  lead's shape goes on the leader's plate (Pair, Tractor, Throw). Won tricks go to each side's pile (yours near right, theirs far
  left). The HUD: level and trumps, who starts and whether you declare or defend, the defenders' tally with its bar and the 80 mark
  (+points pop), both teams' levels; on an upright phone (or a short landscape screen where a plate is top left) it sits beside your
  plate and the action bar keeps clear of it. A banner shows the level, trumps and starter at the start.
- **Result card, score sheet, Why?**: the defenders' points, the level change in words, trumps, declarers and starter, both levels,
  who starts next; Why? gives the declarations (and who was overruled), the kitty and its burial, where the defenders' points came
  from (their biggest tricks), failed throws, the last trick and the kitty bonus, and the level change. The score sheet lists every
  hand (starter, level and trumps, defenders' points, both teams' levels after it). The match result says who passed A.
- **Pip's hint** (Hint button, cycling through the best few plays with their reasons) and the coach's ? use the robots' play at a
  coach level (no slips, full memory).
- **Saving and resuming**: the match saves after every hand; Resume in the menu.
- **Stats**: matches played and won, hands, hands declared and won, defended and won, points taken defending, highest level.
- **Rules page**: teams, cards and levels; trumps; declaring; the kitty; leading and following (throws and their check); points and
  levels; house rules; controls.
- **Lessons** (`src/lessons.js`), nine, each a real hand with scripted robots, started part-way (`setup`) or from a stacked deck:
  Teams and the point cards; The trump order; Declaring trumps in the deal (a stacked, paced deal: you declare with a single 2♠, then show
  the pair when the second comes); The kitty (pick up, Group, bury); Following suit (trumps as one suit, the dimmed cards); Pairs and tractors; Throws
  (yours holds; then a robot's fails, with the penalty, and you win the part that's played); Scoring and levels (a whole result card); The kitty bonus on the last trick.
  Pip asks for a move and refuses a wrong one with the reason; quizzes at the end.
- **Loading**: robots load in their worker when play starts, the lessons are a lazy chunk.

## Measurements

All run from `games/shengji/` on the final code (the balance and sim on the final `TUNE`).

- **`npm test`**: 21 tests, all pass (about 3 s). They cover the trump order (level cards equal off-suit, the level taken out of the
  suits), no trumps, points and sorting; every kind of play (singles, pairs, tractors across the level gap and in trumps, throws);
  comparisons (a pair only by a higher pair, a tractor only by a tractor as long, trumping a throw needs the same shape, equal cards
  to the first); following (suit, pairs owed, tractors, trumps as one suit) with the reasons; the throw's check and a failed throw's
  penalty both ways; declaring and overruling (single, pair, jokers; not a single over a single); the deal, the first hand's redeal
  and the later kitty flip; burying and the kitty bonus; the level table and next starter; the house rules; views hiding the other
  hands and the kitty; robots of every difficulty never illegal; the reducer's invariants over random hands (108 cards once each, all
  plays in a trick the same size, the defenders' points equal their tricks plus penalties plus the kitty bonus, 200 in all, every hand
  ends); whole matches headless; legal lists; robot declaring; and Why?.
- **`npm run build`**: passes the budget and the single-file check. **219.0 KB gzip before play** (budget 260 KB): index.html 2.3 KB,
  main script 213.3 KB, CSS 3.4 KB. Lazy: robot worker 7.8 KB, lessons 6.4 KB, Pip 1.4 + 1.1 KB. `dist/shengji.html` is 0.78 MB.
- **`npm run sim`** (6 matches a pairing, each side's seats swapped, so 12 matches; robots partner their own level):

  ```
  hard   vs normal: hard won 92% of 12 matches; levels at the end 12.9 to 8.4; defenders average 83 points
  normal vs easy  : normal won 92% of 12 matches; levels at the end 12.4 to 8.4; defenders average 82 points
  hard   vs easy  : hard won 92% of 12 matches; levels at the end 12.4 to 7.8; defenders average 82 points
  1046 hands in 296 s, 0 stuck, 0 illegal robot moves
  ok: no stuck hands, no illegal moves, Hard > Normal > Easy
  ```
- **`npm run balance`** (60 matches a row from level 2; you with a robot partner a notch better on Easy and Normal):

  ```
  solid    easy    won 70% of 60 matches (30.1 hands each; your side held 48% of the hands it declared, took 84 points a hand defending) target 65-80% ok
  solid    normal  won 47% of 60 matches (30.9 hands each; your side held 44% of the hands it declared, took 81 points a hand defending) target 45-55% ok
  solid    hard    won 30% of 60 matches (28.9 hands each; your side held 43% of the hands it declared, took 77 points a hand defending) target 30-45% ok
  novice   easy    won 0% of 60 matches (18.4 hands each; your side held 25% of the hands it declared, took 63 points a hand defending)
  learner  normal  won 65% of 60 matches (28.5 hands each; your side held 51% of the hands it declared, took 83 points a hand defending)
  ```

  All three targets met (Hard on its edge; see below). The way there: with the shared rates, Solid (then without card counting) won
  90% / 33% / 10%; I made Solid a sounder player and set `TUNE` so the levels sit closer together.
- **`npm run play`**: `solid normal 5` and `clicker easy 3`, on `laptop` and on `phone`: all four finish with **0 page errors** on the
  final build (and in every run before it over the last changes).
- **`npm run lessons`**: **9/9** on `laptop` and on `phone` (5-20 s each in fast mode). One run in between failed the declare lesson:
  Pip's bubble sat over the Pair ♠ button it was asking for (shared request 4); fixed here by adding the action bar to `avoidRects()`.
- **`npm run viewports`**: 9 profiles, **0 problems**. Two runs in between reported a trick card "off screen" just after turning a
  laptop window upright: a card still flying from a seat's fan was measured mid-flight, and a card flying while the screen turns lands
  at the old orientation's spot (shared request 3). Fixed here: `visible()` leaves flying cards out, and the table is re-snapped after
  any event during which the screen turned.
- **Looking at the screenshots** (`npm run look` at three graphics levels on laptop and phone, the viewports folders, frames of the
  play videos, and my own shots of the deal, the burial, tricks and results), I fixed: dealt cards appearing in your hand at once
  (shared request 2), robots' declarations not showing (they raced the deal's flight), the plates' notes listing cards, the won-card
  piles on the wrong sides, the phone's table cards too small, the action bar over the HUD on a phone, the HUD over a seat's plate on
  short landscape screens (it moves beside your plate there), the action bar pushed to the top of a landscape phone during the burial
  (it now keeps right of the HUD), the HUD over your plate when its note widened it, the 80 label on the tally bar running into the
  points, the level banner over the first trick, the plates and the HUD, your trick card under the HUD on an upright phone, the
  HUD saying "Starter: the first to declare" after someone had, and the HUD's levels lagging behind the result card.
- **`npx wrangler deploy --dry-run`**: passes (11 files from `dist/`, no bindings).

Screenshots in `ai/next_0/shengji/`: the deal with a robot's declaration and the Declare button (laptop), a trick (laptop and
phone), the burial with 33 cards and Group / Sort / Bury in the kitty lesson (phone), and a result card (laptop).

## What's left or weak

- **Balance sits close to the edges.** Normal (47%) is inside its range and Hard (30%) on its lower edge; with 60 matches a run the
  noise is about ±6 points, and runs at nearby settings landed either side. The levels are close together in `TUNE` (Easy slips 10%
  of decisions, Normal 5%, Hard 4% plus its search) because a match of about 30 hands turns a small edge a hand into a large edge in
  matches: robots against robots, each level beats the one below in 11 of 12 matches though the defenders' average moves only a few
  points. Solid itself is a fair player (it keeps count of the top cards out, throws sure cards, feeds a partner whose play can't be
  beaten, keeps pairs); against a weaker Solid the first tuning had Normal and Hard far out of range.
- **Novice loses every match on Easy** (0% of 60): it declares at its first chance and takes the first legal choice of everything
  else, so it's a floor, not a target. Learner (Pip's hints) wins 65% on Normal.
- **Pace is under the plan's 6-10 minutes a hand** by my estimate: at normal speed the robots' 75 plays take about 80 s with their
  thinking and flights, the 25 tricks' collection about 27 s, the deal and declaring about 8 s, so a hand is about 4-5.5 minutes for
  someone taking 4-8 s a card. The play runs (fast speed, the script's instant choices) take about a minute a hand. I haven't slowed
  anything down.
- **Hard's search** starts at six cards a hand, over a few sampled deals, with a quick playout policy; earlier it plays by the same
  scoring as the other levels. It doesn't model what partner is signalling, and none of the robots lead to show a void on purpose.
- **Rules picks** (Pagat gives a choice or is silent): the first to declare in the first hand starts and keeps the start when
  overruled; a throw is checked against all three others, partner included (the plan says "an opponent"; Pagat says any other
  player); a failed throw plays its smallest beatable part; when nobody declares after the first hand, the kitty is turned up and the
  first level card names trumps, else the highest card; strengthening your own single with the pair is allowed. No "kou di" variants
  (the kitty's multiplier is always 2 × cards led), no "friend" (Zhaopengyou) mode, no three-pack game.
- **Layout**: on a small phone (360 × 640) the starter's 33 cards go to three rows with indices about 19 px high; readable but tight,
  and the starter's plate ("Dial-Up Starter", "Kitty") can overlap the next plate in the top band by a few pixels (the shared plates
  are spaced evenly, not by width). On a short landscape phone Pip's bubble and the toasts can sit over the seats' plates for a
  moment. Table cards on a laptop are small (about 50 px wide), as in Bridge; the hand is large. The level banner covers the centre for up
  to 2.6 s at the start of a hand (it fades out as soon as the first card is played).
- I did not run `npm run perf` or `npm run loadtime` (not allowed in this wave), so speed on low-end devices is unmeasured. 108 cards
  in one instanced mesh, as Guandan, and the robots in a worker.

## Shared requests

1. **`shared/src/rules/tricks.js`: `check()` can't express Shengji's follows or throws.** It accepts a play only if it equals one of
   `spec.plays(state, seat)`, and Shengji's legal follows and throws are too many to list (any 6 of 9 hearts, say), and a failed throw
   is replaced by part of itself, which `apply` can't do. Shengji runs its own trick loop in `src/rules/shengji.js` over the shared
   combos. Proposed: an optional `spec.valid(state, move)` (returns null or a reason) used instead of the enumeration when present,
   and an optional `spec.replace(state, move, events)` that may return the cards actually played (the throw's withdrawn part), e.g.

   ```js
   function check(state, move) {
     …
     if (spec.valid) return spec.valid(state, move);
     const ok = plays(state, move.seat).some((cards) => sameCards(cards, move.cards));
     …
   }
   function apply(state0, move) {
     …
     const cards = spec.replace?.(state, move, events) ?? move.cards;   // after the check, before the hand loses them
     state.hands[move.seat] = without(state.hands[move.seat], cards);
     …
   }
   ```
2. **`shared/src/hand/hand.js` `add()`: new cards jump into the hand.** `add()` calls `relayout()` (which calls `sync()`, posing every
   card not in `flying` at its slot) before it marks the new cards as flying, so they're snapped to their slots and the flight starts
   from there: dealt cards appear in the hand at once. With a camera change mid-flight they also float above the hand. Shengji marks
   the cards flying itself before calling `add()` (`toHand` in `src/play.js`). Proposed: in `add()`, move `for (const c of cards)
   this.flying.add(c);` before `this.applySort(); this.relayout();`.
3. **`shared/src/cards/deck-view.js` `move()`: a new pose doesn't stop a card's flight.** `set()` on a card that's mid-`move()` is
   overwritten by the tween on its next frame, so a card flying when the screen turns lands where it was headed (off screen when a
   landscape trick spot is projected on a portrait screen). Shengji re-snaps the table after any event during which the screen turned
   (`snapLayout` in `src/play.js`). Proposed: `move()` keeps a per-card token (`this.moving[i] = token`) and each frame stops if it's
   no longer the card's current token; `set()` with `pos` clears it (or a `stop(i)` method), so the last word wins.
4. **`shared/src/tutorial/coach.js` `place()`: Pip's bubble may cover the action bar.** It avoids your hand, the plates and the game's
   `avoidRects()`, but not the buttons it's asking you to press (it covered "Pair ♠" in the declare lesson, failing the lesson run).
   Shengji adds the action bar to its `avoidRects()`. Proposed: in `place()`, add
   `...(app.actions.el.hidden ? [] : [{ ...app.actions.el.getBoundingClientRect(), weight: 3 }])` to `avoid`.
5. **`shared/src/ui/actions.js`: `avoidBelow` has one owner.** The shell sets it (above your plate on an upright phone) and a game that
   needs its own rule must save the shell's and restore it on leaving (Shengji keeps it in `app.actions.sjBaseAvoid`). Proposed: a list
   (`actions.avoid.add(fn)` / `.delete(fn)`, the bar's top being the minimum), so a game adds and removes its own.
6. **Note for the plan**: the throw's check follows Pagat (any other player, partner included, could beat a part), not the plan's
   "if an opponent could beat part of it". Say if you want opponents only: it's the `others` list where `apply` calls `throwCheck` (`src/rules/shengji.js`), plus the robots' `isTop` and the playouts.
