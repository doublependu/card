# Dou Dizhu 斗地主: summary (plan 0, Part 7, wave 2)

Everything is in `games/doudizhu/`. Nothing outside it was changed or added, apart from four screenshots in `ai/next_0/doudizhu/` and
the recordings in `recordings/doudizhu/` (which git ignores). No new dependencies, and no new shared files.

## What's in

- **Rules** (`src/rules/doudizhu.js`, Pagat's rules), pure functions (`create`, `legal`, `check`, `apply`, `view`, `score`) on the
  shared climbing engine:
  - 54 cards, three seats, 17 each and 3 for the landlord. Order 3 < … < A < 2 < black joker < red joker; suits don't matter.
  - Every combination: single, pair, triple, triple + single, triple + pair, straight (5+, 3 to A), pairs in a row (3+), airplane
    (2+ triples in a row) alone, with single wings or with pair wings, four with two singles or two pairs (not a bomb), bomb, rocket.
    Same type and size compares by main rank; a bomb beats anything but a higher bomb or the rocket.
  - The deal turns one card up; whoever gets it bids first. The auction is 1 / 2 / 3 / Pass, higher bids only; a 3 ends it, so do two
    passes in a row after a bid; all three passing redeals (and the deal moves on). The landlord's three cards are shown (setting) and
    join the landlord's hand; the landlord leads.
  - Stake = bid × 2 per bomb or rocket × 2 for a spring or an anti-spring. The landlord wins or pays the stake from or to each peasant.
  - `allPlays` lists every play a hand holds, one per shape (suits chosen for you); `playFor` turns any selection of a legal shape into
    the play; `whyNot` says why a selection isn't a combination, is the wrong shape, or is too low.
  - Settings: the landlord's cards turned up for all (Pagat, default) or seen by the landlord only; match length 6, 10 (default) or 16
    hands, most points wins. `skipAuction` starts a hand at the play, for lessons and tests.
- **Robots** (`src/bots/`):
  - `plan.js` splits a hand into plays: a memoised search over rank counts (so suits never multiply the work) for the plan with the
    lowest cost, where a play costs one turn less its chance of winning the lead back against the unseen cards. Group uses it too.
  - Bidding: the plan's length plus control points (rocket, bombs, 2s, jokers), with the `bidder` trait shifting the thresholds. Opening
    bids are cheap and raising needs a real margin (`BID_AT`): that is what brought the landlord's share down from 65% to target.
  - Play: every legal move is scored against the plan it leaves, plus team play. The peasant after the landlord (the stopper) plays to
    stop it; the other doesn't top a partner's winning play and feeds a partner on one or two cards; nobody leads a beatable single into
    an enemy on one card. Bombs wait for a hand about to go out, or for taking the lead to run home.
  - Personalities (bold, patient, careful, tricky, bidder) shift those weights. Easy remembers 35% of what was played and slips often
    (usually a pass it didn't need); Normal remembers 85% and sometimes takes a near-best move; Hard remembers everything and, once its
    hand is 6 cards or an enemy's 2, plays each candidate out over sampled deals of the unseen cards (an iteration budget).
  - Pip's hints use the same code at a coach level (no slips, searching earlier). The robots run in a worker (`bots/worker.js`).
- **Table** (`src/play.js`, `src/hud.js`):
  - the deal with the three landlord's cards face down in the middle; the face-up card glows in your hand, or lifts up at a robot's seat;
  - each bid shows on the bidder's plate; the landlord's cards turn up, fly to the landlord and glow in your hand if they're yours;
    the landlord's plate wears a hat, roles show on every plate;
  - each seat's last play lies in front of it; long plays close up, and at the side seats grow towards the middle, so a 12-card straight
    or a 10-card airplane stays on screen and clear of the plates on every viewport;
  - a bomb or the rocket throws sparks, shows a toast and doubles the stake in the HUD;
  - the HUD strip at the top: the stake as it doubles ("Stake 4", with "1 × 2 × 2" beside it), the landlord's three cards, and the card counter (red
    joker, black joker, 2s and aces still out; tap to open or close; open by default on Easy and in lessons, then remembered);
  - at the end of the hand everyone's cards turn face up.
- **Controls:** tap or swipe to select; Play names the selection ("Airplane"; the info line says "Airplane, 3s and 4s, with an 8 and a 10") or says why it can't go; Pass;
  Hint cycles through the plays that beat the table (leading: the coach's order); Group arranges your hand into the plays a robot would
  make (kept between games); a double tap plays the smallest play holding that card; bid buttons 1 / 2 / 3 / Pass. Keys: 1, 2, 3, P, H,
  S, Enter.
- **Why?** (`src/explain.js`): why one play beats another (in the lessons and Pip's hints), and after each hand who went out with what,
  how the stake came out ("Bid 2 × 4 (a bomb and the rocket) × 2 (the spring) = 16"), and each loser's cards.
- **Result card, score sheet, save and resume, stats:** the result card shows each seat's points for the hand and the running total;
  the score sheet marks the landlord of each hand; the match is saved after every hand and the menu offers "Resume the match"; stats
  are matches, hands, hands won, times landlord (and won), points, points a hand, best hand and springs.
- **Rules page** and **eight lessons** (`src/lessons.js`), each on stacked hands with scripted robots, vetted moves and quizzes:
  1. ranks and the jokers; 2. bidding and the landlord (a real auction); 3. triples with a single or a pair; 4. straights, pairs in a
  row and airplanes; 5. bombs and the rocket; 6. doubling and the spring (you play a spring, then see the result card); 7. playing as
  peasants together (don't top your partner; feed it); 8. playing as the landlord, with the counter.
- **Test hook:** `visible()` shows the phase, turn, your hand and selection, the legal moves (your turn only), the play to beat, the
  plays on the table, the landlord's cards once they're face up, the bids, counts, cards played, the stake and the match. It never
  holds another seat's cards (the robots' `view()` has no `hands`, and a test checks it, with the hidden-kitty setting too).
- `wrangler.jsonc` (Crazy Eights' with the name changed) and `README.md` (the game, its files, its commands, how to fork it).

## What I measured

All from `games/doudizhu/`.

- **`npm test`:** 33 tests, all pass (about 8 s): every combination type (and that each is reachable), comparisons, bombs and the
  rocket, `allPlays` against brute force, `plays(hand, top)` exactly the beating plays, the auction (a 3 ends it, two passes end it,
  everyone passing redeals, the face-up card picks the first bidder), passing, the stake with bombs, springs and anti-springs (and no
  spring when a peasant played), `playFor` / `whyNot`, the reducer's invariants over 400 random hands, the view hiding hands (both
  settings) and its legal moves matching the rules, robots at every level and personality never moving illegally, the coach and
  policies legal, bidding strong and passing weak, peasants not topping a winning partner and blocking a landlord on one card, the
  planner and Group covering the hand, `scoreMoves`, and the explanations.
- **`npm run sim`** (1200 hands, Easy v Normal v Hard rotating seats, then 900 hands of Normal robots for the landlord's share):

  0 stuck hands, 0 redeals, 35.9 moves a hand, 0.54 ms a move, 64 ms for the slowest move (a Hard search).

  | Level | points a hand | hands won | landlord in | won as landlord |
  |---|---|---|---|---|
  | Easy | -0.57 | 41.9% | 33% | 29% |
  | Normal | +0.16 | 54.3% | 33% | 47% |
  | Hard | +0.41 | 59.8% | 34% | 56% |

  Normal robots only: **the landlord wins 46.9%** (target 40-50%). Bids 1 / 2 / 3: 84% / 11% / 6%; 0.34 bombs a hand; springs 0.9%,
  anti-springs 0.2%; average stake 1.8. The six personalities are landlord in 27-38% of hands and win 35-51% of those.

- **`npm run balance`** (1500 hands each; you against two robots of that level, your partner a notch up as in play):

  | Strategy | Level | points a hand | hands won | Target | |
  |---|---|---|---|---|---|
  | Novice (first legal move) | Easy | -0.34 | 46.1% | (none) | |
  | Solid (rules of thumb) | Easy | +0.61 | 63.7% | above +0.15 | ok |
  | Solid | Normal | -0.11 | 51.2% | -0.35 to +0.35 | ok |
  | Solid | Hard | -0.30 | 47.1% | below -0.1 | ok |
  | Learner (does what Pip says) | Easy | +1.02 | 73.8% | above +0.15 | ok |
  | Learner | Normal | +0.37 | 60.8% | above -0.2 | ok |

  Every target is hit. A point a hand is the stake unit, so "near even on Normal" is ±0.35. Solid bids cautiously (landlord in 15% of
  hands), Learner bids like the robots (33%).

- **`npm run build`:** passes; **218.1 KB gzip before play** (budget 260 KB). `check-dist` ok (`doudizhu.html` 0.77 MB).
- **`npm run play`:** `solid normal 5` and `clicker easy 3`, each on `laptop` and on `phone`: **0 page errors** in all four runs (and again after the last changes).
- **`npm run lessons`:** 8/8 finished, run twice (last run: ranks 4.8 s, bidding 14.7 s, sets 24.4 s, runs 18.6 s, bombs 15.3 s, doubling
  31.0 s, peasants 16.4 s, landlord 19.0 s).
- **`npm run viewports`:** 9 profiles, **0 problems**. Besides the shared checks, the game's own: every face-up table card on screen,
  clear of your hand, and not more than a quarter under a plate; the HUD on screen and clear of the plates and corner buttons.
- **`npm run look`:** menu and play at each graphics level on laptop and phone look right.
- **`npx wrangler deploy --dry-run`:** passes.

Screenshots: `ai/next_0/doudizhu/laptop-bid.jpg` (the auction), `laptop-play.jpg` (the HUD with the counter open, Play naming the
hint), `laptop-result.jpg` (the result card with Why? open), `phone-play.jpg`.

## What I fixed after looking

- The landlord won 65% among robots: the auction picked the strongest hand too reliably (a random landlord wins 43%). Cheaper opening
  bids and a margin to raise brought it to target; peasant tweaks alone barely moved it.
- Long plays ran under the side plates (landscape) and off the screen (upright phone): plays now sit further in, close up past five
  cards, and grow towards the middle; the camera frames a five-card play at each side.
- The HUD showed "null" before the first bid; toasts were squeezed to half the width and sat over the HUD and plates; on an upright
  phone they ran under the corner buttons; on a landscape phone Pip's hint button covered the right-hand plate (moved into the top row
  of corner buttons, in this game's CSS).
- The result card read "Bid 1 × 2 (a bomb)" for the rocket, and "went out with K": now "(the rocket)" and "K♥".

## What's weak

- Hard's edge over Normal is modest (see the sim), because most of a Dou Dizhu hand is decided before the endgame search starts, and
  Hard's search is limited to small hands to keep moves fast. A deeper search on phones would cost time.
- Novice (first legal move) only loses about a third of a point a hand on Easy: Dou Dizhu's luck is large, and the Easy robots slip
  often by design.
- Robots don't signal to each other or read signals beyond "my partner is winning"; they don't track which singles a peasant has
  shown it can't beat.
- On a tablet held upright the middle of the table is mostly empty: the camera frames the seats' fans, not the plays. It's readable,
  just not using the space.
- Toasts on a small phone fade over the plays for a second.

## Shared requests

1. `shared/src/ui/hand.js`: `setGroups` stores groups by index, and `remove()` doesn't update them, so after a play the groups point at
   the wrong cards. Workaround here: regroup right after `table.play` starts. Proposed: store groups as card ids, or drop the removed
   cards' indices from each group in `remove()`.
2. Settings screen: no way for a game to add its own rows. Here the counter and Group are kept with `saveSettings` from in-game
   buttons. Proposed: a `game.settingsRows` list shown under the shared ones.
3. `shared/src/ui/style.css` `.toast`: `left: 50%; transform: translateX(-50%)` with no width, so long toasts shrink to half the screen.
   Proposed diff: add `width: max-content;` to the `#ui > .toast, .toast` rule (`max-width` already caps it).
4. `shared/src/ui/plates.js` `place()`: avoids the corner buttons only when `y < 64`, but on phones on their side the hint button sits at
   top 66 px under the pause button, over the far right seat's plate. Proposed: test against the corner buttons' real rects, or in that
   media query put `.hint-btn` in the top row (`top: 10px; right: 178px`), as this game's CSS does.
