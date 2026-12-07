# Big Two: summary (plan 0, Part 4)

Everything is in `games/big-two/`. Nothing outside it was changed or added, apart from the screenshots in `ai/next_0/big-two/` and the
recordings in `recordings/big-two/` (which git ignores).

## What's in

- **Rules** (`src/rules/bigtwo.js`, Pagat's rules), pure functions on the shared climbing engine:
  - card order: 3 low, 2 high; ♦ < ♣ < ♥ < ♠ (`value = rankKey*4 + suitKey`, so 3♦ = 0 and 2♠ = 51);
  - singles, pairs, triples, and five-card hands: straight < flush < full house < four of a kind plus a card < straight flush;
  - straights run from A-2-3-4-5 to 10-J-Q-K-A, with no turning the corner;
  - the 3♦ opens, and it is pre-selected on the opening lead;
  - penalty scoring: 1 a card for 1-9 cards left, 2 a card for 10-12, 3 a card for 13 or more.
  - Settings:
    - 3 players: 17 cards each, and the spare card goes to the 3♦'s holder (or to the 3♣'s holder when the spare is the 3♦);
    - passing final (Indonesian);
    - match length 15, 30 (default) or 60, lowest total wins.
- **Robots** (`src/bots/`):
  - `plan.js` splits a hand into plays: a bitmask DP over plays holding the lowest card. Each play costs `1 - 0.95·control`, where
    control is its chance of winning the lead against the unseen cards.
  - `decide.js` scores every legal move on:
    - how much it improves the plan;
    - shedding when an opponent is low;
    - keeping control cards (2s, aces, strong fives);
    - leading the weakest five-card hand first;
    - blocking a player on one card with the highest single;
    - counting 2s and aces from memory (Easy remembers 35%, Normal 85%, Hard everything).
  - The four personalities (bold, patient, tricky, careful) shift those weights.
  - Easy usually slips by passing when it could have played (80% of its slips), and otherwise plays a random fitting play.
  - Normal sometimes takes its 2nd or 3rd choice.
  - Hard plays out the endgame over determinized deals: 400 playouts once its hand is ≤ 4 cards or an opponent has 1 card. The budget
    is in iterations, never milliseconds. Before the endgame, Hard takes its second choice 30% of the time. Without that, it beat the
    Solid strategy too easily (11-14% against a target of 18-26%).
  - Pip's hints use the same code at a "coach" level: no slips, and the search starts earlier (hand ≤ 8 or an opponent ≤ 4). They
    take 0.1 ms at the median and 43 ms at most in Node.
- **Table** (`src/play.js`):
  - the deal goes round from the dealer's right; with 3 players the spare card flips up and goes to its holder;
  - each seat's last play lies in front of it, and the play to beat sits raised and glowing;
  - a seat's earlier play is swept into the middle when it plays again, and the table is swept when a round ends;
  - plates show the last play ("Pass", "Flush", "K♥ K♠"), and a robot on one card gets an amber plate (`warnAt: 1` plus a CSS pulse)
    and an amber last card;
  - at the end of the hand everyone's cards turn face up;
  - turning a phone moves the plays to the new play spots.
- **Controls:**
  - tap or swipe to select;
  - the Play button names the selection ("Flush, ♥ K high") or says why it can't be played; the info line shows the same;
  - Pass;
  - Hint cycles through the plays that beat the table, weakest first (when leading, in the coach's order);
  - Sort switches between rank and suit;
  - a double tap plays the smallest legal play holding that card;
  - keys: H, S, P and Enter;
  - Columns (grouped by rank) is offered under Settings → Hand layout.
- **Why?** (`src/explain.js`): why one play beats another (used in the lessons), and after each hand who went out with what, each
  penalty worked out ("11 cards × 2 = 22"), plus notes on 2s still held and on ten or more cards.
- **Result card, score sheet, save and resume, stats:**
  - the match is saved after every hand, and the menu offers "Resume the match";
  - stats: matches, wins, hands, hands won, and penalty points per hand.
- **Rules page and seven lessons:** ranks and suits, the opening 3♦, singles/pairs/triples, five-card hands, passing and winning the
  lead, scoring, and strategy (planning the hand, saving 2s, blocking a last card). Each lesson uses stacked hands, scripted robots,
  vets moves, and has quizzes.
- **Other files:**
  - `wrangler.jsonc` is Crazy Eights' with the name changed;
  - `README.md` covers the game, its files, its commands and how to fork it.
- **Test hook:** `visible()` returns:
  - phase, players, turn and myTurn;
  - my hand and my selection;
  - the legal moves (on my turn only);
  - `top` (seat, cards, label, size);
  - `table` (the face-up plays by seat);
  - counts, leads, passed, opening, and the match totals.

  It never includes another seat's cards. The view used by the robots (`view()`) has no `hands` field, and the tests check this.

## What I measured

All checks were run from `games/big-two/`.

- **`npm test`:** 33 tests, all pass, in about 2 s. They cover:
  - every combination type and how plays compare, including the straight edge cases (A2345 is the lowest, 23456 is next, 10JQKA is the
    highest, JQKA2 isn't a straight, only the top card's suit counts);
  - flushes by suit then cards, four cards never a play;
  - a brute-force check that `allPlays` finds exactly the valid subsets of 40 random 13- and 17-card hands, and that 4^5 straights are
    found in a 20-card run;
  - the deal and the 3♦, the 3-player spare (400 deals);
  - passing not final, and passing final (including the round-end fix);
  - illegal moves refused with a reason;
  - scoring and penalties;
  - 240 random hands across 4 or 3 players and passing final or not: cards conserved, no card twice, every hand ends, a move always
    exists, a passer is never asked again, and the scores add up;
  - `legalFromView` matching `legal`;
  - views hiding other hands;
  - robots at Easy, Normal, Hard (with search) and coach levels, and all personalities, never making an illegal move (24 hands);
  - the balance policies never making an illegal move;
  - going out and blocking;
  - the planner;
  - explainBeat and explainHand.
- **`npm run sim`** (1200 hands; each level holds a seat, with a second Normal, rotating): 0 stuck hands, 43 moves a hand, 0.26 ms a move,
  40 ms for the slowest move.

  | 4 players | hands won (fair share 25%) | penalty a hand |
  |---|---|---|
  | Easy | 19.4% | 5.8 |
  | Normal | 23.0% | 4.1 |
  | Hard | 34.6% | 3.5 |

  The order holds in every variant (the check now requires it for both hands won and penalty points):

  | Variant | Easy | Normal | Hard | Slowest move |
  |---|---|---|---|---|
  | 3 players | 23.2% | 33.5% | 43.3% | 175 ms |
  | 4 players, passing final | 19.0% | 24.8% | 31.4% | 31 ms |
  | 3 players, passing final | 22.7% | 34.8% | 42.5% | 101 ms |

  The personalities at Normal each win 23-27%, and play 49-60% of their 2s with 9 or more cards still in hand.
- **`npm run balance`**: whole matches to 30 against three robots, 400 matches each. I raised the default from 150: at 150 a win rate's
  standard error is about 3.8 points, too coarse for a 7-point band, and Solid on Normal read 32.7% at 150 against 28.8% at 400.
  Every target is hit:

  | Strategy | Level | Won | Target |
  |---|---|---|---|
  | Novice | Easy | 32.3% | ≥ 20% |
  | Solid | Easy | 41.8% | 35-45% |
  | Solid | Normal | 28.8% | 25-32% |
  | Solid | Hard | 22.5% | 18-26% |
  | Learner | Easy | 52.5% | ≥ 30% |
  | Learner | Normal | 43.8% | ≥ 24% |
- **`npm run build`:** passes. **209.6 KB gzip before play** (budget 260 KB): the main JS is 204.4 KB, the CSS 2.9 KB and the HTML
  2.3 KB. Lazy chunks: the robot worker is 7.0 KB and the lessons 4.2 KB. The single-file check passes (big-two.html, 0.74 MB).
- **`npm run play`**, all with 0 page errors:
  - `solid normal 5`: 5 hands on laptop, 5 hands on phone;
  - `clicker easy 3`: 3 hands on laptop, 3 hands on phone.

  The clicker taps and swipes at random, makes invalid selections, presses Hint and Sort, and double-taps. Swipes only run with a mouse.
- **`npm run lessons`:** 7/7 lessons finished, on laptop and (with `PROFILE=phone`) on phone, with 0 page errors.
- **My own browser checks** (scratch scripts, not in the repo), all with 0 page errors:
  - Save and resume: after one hand, a page reload offers "Resume the match", and resuming keeps the totals and the hand count.
  - Three players with passing final: 18/17/17 cards and the spare card's toast. A whole hand was played on small-phone and laptop.
    On small-phone the 18-card hand used two rows, with 26.9 px indices and 32.2 px strips (the minimum is 28).
  - The Columns layout on laptop and phone.
- **`npm run viewports`:** 9 profiles, 0 problems. The game adds its own check that every face-up card on the table is on screen and
  clear of your hand.
- **`npm run look`**: I looked at every screenshot, plus my own screenshots of a hand with three plays down, a result card with Why?,
  and each lesson step. I fixed what looked wrong:
  - In two-row and column layouts, the hand's back row drew over the front row's indices. Fixed locally, see shared requests.
  - On an upright phone, the plays moved to wrong spots after a turn and back.
  - The far seat's play lay under its plate. Play spots are now further in: `playInset: 0.28`.
  - "Choose cards" was cut off on the phone's Play button. It now reads "pick cards".
  - Pip's bubble showed through the lesson's result card.
  - The second play in Why? had a capital letter mid-sentence.
  - The menu's Resume line said "1 hands played".
- **`npx wrangler deploy --dry-run`:** passes (11 asset files, no bindings).

Screenshots: `ai/next_0/big-two/`: laptop-play, phone-play, laptop-result-why and laptop-lesson-strategy.

## What's left or weak

- **Balance is tuned against my Solid policy:**
  - Its rules of thumb are mine. A different "average player" could land elsewhere.
  - Easy's main weakness is passing when it could play. That is realistic for a beginner, but it makes Easy matches short: about
    4.4 hands, because Easy collects big penalties.
- **Hard's strength comes partly from a deliberate 30% slip before the endgame.** A stronger opponent level (an "Expert" with no
  slips, or the coach level) would be easy to add.
- **Hand layout on a phone:** with `reserve: 13` the layout picked for 13 cards stays all hand. Near the end, 2 cards can sit in two
  rows of 1. This is how the shared hand works, so I left it.
- **Portrait framing:** on a phone there is empty felt between the plays and your hand. The camera fit is width-bound by the side
  seats' 5-card rows. A smaller `portraitPlayShare` would enlarge the cards but crowd the middle.
- **Pip's hint runs on the main thread:** 43 ms at most in Node, so perhaps 150-200 ms on a slow phone in the worst case.
- **The harness can't do touch swipes, so phone swipes are untested.**
- **The score sheet opens over the result card, and the card shows through it.** Crazy Eights and Bridge do the same, through the
  shared `openSheet`.
- **Not run, as the brief says:** `npm run perf`, `npm run loadtime`, and the root `npm test` and `npm run build`.

## Shared requests

1. **`shared/src/rules/climbing.js`: the passFinal round never ends when an earlier passer is skipped.**
   - The problem: `passes` counts passes since the top play, but under passFinal the players who passed earlier in the round are
     skipped and never pass again. The round-end test `passes >= others.length` then fails, and `nextActive` hands the turn back to
     the top player, who is asked to beat their own play.
   - Example: seat 1 passes, 2 plays, 3 plays, 0 passes, 2 plays, 3 passes. The turn goes to seat 2.
   - Worked around with `closeRound()` in `bigtwo.js`.
   - Proposed:
   ```diff
   -    if (state.passes >= others.length) {
   +    if (state.passes >= others.length || (passFinal(state) && others.every((s) => state.passed[s]))) {
   ```
2. **`shared/API.md`: the climbing `plays` signature.** API.md says `plays(hand, top, state, seat)`, but the engine calls
   `plays(state.hands[seat], top, state)` with no seat. Change the doc to `plays(hand, top, state)`, or pass `seat` in `legal()`.
3. **`shared/src/rules/combos.js`: `runs()` makes one run per start rank,** taking the lowest `width` cards of each rank. Big Two needs
   every suit choice: straights compare by the top card's suit, and every legal play must be listed for Hint. I enumerate them myself
   in `fives()`. Proposed: an `all: true` option that yields the product of the choices at each rank (`width: 1` only).
4. **`shared/src/bots/tools.js`: `decompose()`** keeps its memo per call and keys it by a sorted, joined string. That is too slow for a
   robot that re-plans every candidate move. I wrote a bitmask planner (`src/bots/plan.js`:
   a bit per card of the hand, at most 18, with one memo shared by every candidate move). Proposed: accept `{ memo, key }` from the caller, or add a
   `decomposeMask(hand, plays)` variant for single-deck games.
5. **`shared/src/hand/hand.js`: two rows (and columns) draw in the wrong order.**
   - The problem: hand cards lean back by `TILT`, so a card's lower edge is nearer the camera than its top. Where rows overlap, the
     back row's lower part is nearer than the front row's top, and it draws over the front row's indices. `DEPTH_STEP` (0.0007) is
     smaller than the lean (about 0.0055 between rows).
   - Worked around in `src/hand-depth.js`, which replaces `pose3d` on the hand instance.
   - Proposed, in `pose3d`:
   ```diff
   -    const d = BASE_DISTANCE - depth * DEPTH_STEP;
   +    // Cancel the lean between rows: a card lower on the screen comes nearer by as much as the lean moves the card above it
   +    const d = BASE_DISTANCE - depth * DEPTH_STEP - (s.y / stage.height) * 2 * BASE_DISTANCE * t * Math.sin(TILT) * 1.1;
   ```
6. **`shared/src/ui/plates.js`: no class on the plate itself when a count reaches `warnAt`.** Only `.count` gets `warn`, so I pulse
   the plate with `#labels .plate:has(.count.warn)` in my CSS. Proposed: also `el.classList.toggle('warn', …)` in `set()`, and a
   shared amber style for it.
7. **`shared/src/table/table.js`: plays at seat spots don't follow a rotation.** `playSpot()` changes between
   portrait and landscape, but cards already played stay where they landed. I re-place them in my controller on `stage.onResize`.
   This would be worth a shared helper (`table.replays(map)`), or a note in API.md for any climbing game.
