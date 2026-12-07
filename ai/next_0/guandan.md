# Guandan 掼蛋: summary (plan 0, Part 8)

Everything is in `games/guandan/`. Nothing outside it was changed or added, apart from this file, the screenshots in
`ai/next_0/guandan/` and the recordings in `recordings/guandan/` (which git ignores). No new dependencies, and no new files under
`shared/`.

## What's in

- **Rules** (`src/rules/guandan.js` and `src/rules/levels.js`, Pagat's rules), pure functions on the shared climbing engine:
  - 108 cards (two decks and four jokers), 27 each, partners opposite, play anticlockwise (seat order);
  - the order at a level: 2 … A, then the level's rank, then the black and red jokers. The two hearts of the level rank are wild
    (anything but a joker). They are marked with `MARK.wild` (the gold star) as the deal lands;
  - singles, pairs, triples, full houses (a triple and any pair), straights (exactly five, A low or high), tubes (three pairs in a
    row) and plates (two triples in a row);
  - bombs: 4 of a kind < 5 < straight flush < 6 … 10 of a kind < four jokers, the same size by rank;
  - `interpret` reads a set of cards every way the wilds allow. A move names its reading in `as` (for example `tube:2`), and the
    climbing engine is fed that reading: with 7s wild, "7♥ 7♥ 8 8 9 9" is a plate (8s and 9s) or a tube (7s to 9s, or 8s to 10s),
    as the player says;
  - in the first hand the holder of a card turned up in the deal leads; later the tribute's payer leads (after a double tribute, the
    one who paid the higher card), or with no tribute the last hand's winner;
  - jiefeng: when a player goes out and nobody beats the play, the lead passes to their partner;
  - the hand ends when both players of a team are out. A 1-2 finish is worth +3 levels (or +4, a setting), a 1-3 +2, a 1-4 +1;
  - tribute and its return: after a 1-2 both losers pay their highest card (not a wild), the higher going to first place; otherwise
    the last pays the first. The receiver gives a card back (any card, or 10 or lower, a setting). Payers holding both red jokers
    cancel it (anti-tribute) and the first player leads;
  - the A rule: a team at A must win a hand played at its own A with a 1-2 or 1-3; three failed tries drop it to 2;
  - settings: +3 or +4 for a 1-2, short match (both teams start at 10), simple A (the first team past A wins), the return rule.
- **Robots** (`src/bots/`):
  - `plan.js` splits a hand into plays on rank counts with wilds: a memoised search for the cheapest set of plays, each play costed by
    its chance of winning the lead against the unseen cards;
  - `decide.js` scores every legal move against that plan: lead the weakest plays, many cards first; let a partner's winning play
    stand; feed a partner who is nearly out; bomb an opponent who is about to go out, and keep bombs and top cards otherwise; give the
    tribute card it must, and give back the card its plan misses least. The six personalities tilt these weights;
  - Easy slips 25% of the time (`mistakes 0.28 × 0.9`), usually by passing when it could play or by playing any fitting play, and
    sometimes beats its partner. Normal slips 10% of the time (`0.07 × 1.5`) to its 2nd or 3rd choice. Hard never slips;
  - `search.js` is Hard's endgame search: once its hand is down to 7 cards or an opponent's to 5, its best 3 moves are played out over
    sampled deals of the unseen cards (an iteration budget of 400, not milliseconds), scored by the levels the hand is worth. It
    knows singles, pairs, triples and bombs; other plays can only be bombed in the playouts;
  - Pip's hints use the same code at a coach level with no slips, searching from 9 cards (or an opponent at 6);
  - your partner is a robot one notch better than the level you pick. The robots run in `bots/worker.js`.
- **Table** (`src/play.js`):
  - bridge-size cards, the brocade palette, 108 cards dealt from the middle;
  - a level banner as each hand starts ("Level 7 · Your team's level · Both 7♥ are wild");
  - the score badge: both teams' levels and the level being played, the declarers ringed, and the A tries ("try 2/3"). It sits top
    left on a wide screen (on one line on a short landscape phone) and under the seats' band on an upright phone;
  - the tribute panel says who pays whom and what crossed over; tribute cards travel face up across the table;
  - each seat's last play lies in front of it, the play to beat raised and glowing; runs lie in run order with each wild in the place
    it stands for; plates name plays briefly ("Tube 3–5", "Bomb 5×7", "Str. flush 5–9");
  - "jiefeng", "3rd out!" and the end of a hand (everyone's cards face up) are shown;
  - turning a phone moves the plays to the new play spots.
- **Controls:**
  - tap or swipe to select; the Play button names the play with the wilds it uses ("Tube, 9s to jacks, using 7♥") or says why it
    can't be played ("doesn't beat it", "needs a bigger bomb"), and the info line says what it beats;
  - when a selection has more than one reading, Play says "2 ways: choose" and opens a small chooser;
  - Pass, Hint (cycles the plays, weakest first; when leading, the coach's order), and Group (arranges your hand into the robots'
    plan, with gaps between plays);
  - a double tap plays the smallest play holding that card; Columns (one column per rank) is under Settings → Hand layout; wilds sort
    last so their star shows;
  - the tribute screen: your highest card is pre-selected and Give sends it; when receiving, pick a card and Give back.
- **Why?** (`src/explain.js`): why one play beats another (in the lessons), and after each hand: the finishing order, the finish and
  what it's worth, each team's levels, the A tries and drops, the next level and its wilds, and who pays tribute next.
- **Result card, score sheet, save and resume, stats:** the match is saved after every hand, and the menu offers "Resume the match"
  with the levels and the next level. Stats: matches, wins, hands, hands won, 1-2 finishes, levels gained and the highest level.
- **Rules page and nine lessons** (stacked hands, scripted robots, vetted moves, quizzes): two decks and the level, the wild heart,
  singles to full houses, runs (straights, tubes, plates), bombs, teams (letting a partner's play stand), levels, tribute, and the A
  level with jiefeng.
- **Other files:** `wrangler.jsonc` (Crazy Eights' with the name changed), `README.md` (the game, its files, its commands, how to fork
  it).
- **Test hook:** `visible()` returns phase, players, turn, myTurn, your hand and selection, the legal moves (on your turn only), the
  level and both teams' levels, your wilds, `top` (seat, cards, label, type, reading), `table` (the face-up plays by seat), `rects`
  (each face-up card on the table, tribute cards included, with its rectangle on screen), counts, out, leads, passed, the tribute's
  public part, the chooser, Group, and the match. It never includes another seat's hand (checked by a scratch script over a whole
  hand), and the robots' `view()` has no `hands` field (checked by the tests).

## What I measured

All checks were run from `games/guandan/`.

- **`npm test`:** 39 tests, all pass, in about 2 s. They cover:
  - the deck and the order at a level; every kind of play, the joker pair, full houses with jokers, straights (A low and high, no
    wrap), tubes and plates;
  - wild readings and when a move must name one; the whole bomb order, and describe for each play;
  - `allPlays` against a brute force over every subset of 14 hands, against 6 tops each;
  - legal moves with readings, a wrong reading refused, `readSelection`;
  - the deal and the turned-up card, rounds, jiefeng, the end of a hand and its finish, illegal moves refused with a reason;
  - the tribute plan, single and double tribute, the return, anti-tribute;
  - the levels, +3/+4, the A rule (wins, failures, the drop to 2), simple A, short matches;
  - random play: every hand ends, cards are conserved (tribute cards in flight included), one team is fully out;
  - `legalFromView` matching `legal`, views hiding the other hands;
  - robots at every level and personality, and the balance policies, never making an illegal move; robots going out, letting a
    partner's play stand, bombing an opponent about to go out, feeding a partner, choosing tribute cards;
  - the coach never slipping, Hard's search picking one of its candidates, the planner and Group, explainBeat and explainHand.
- **`npm run sim`** (300 hands a pairing, teams of one level against each other, tribute chained from hand to hand): 0 stuck hands,
  77 moves a hand, 0.9 ms a decision, 34 ms the slowest (in Node).

  | Pairing | hands won by the stronger team | levels a hand |
  |---|---|---|
  | Hard v Normal | 56.7% | 1.29 v 0.89 |
  | Normal v Easy | 64.3% | 1.50 v 0.66 |
  | Hard v Easy | 67.3% | 1.68 v 0.60 |

  At Normal the six personalities are on the winning team in 45-55% of their hands, and bomb 1.25-1.49 times a hand.
- **`npm run balance`** (you play seat 0 with the strategy, your partner a robot one notch up (Hard at Hard), against two robots).
  **These are short matches** (both teams start at 10, about 6 hands each), the tool's default; 300 matches each. Every target is
  hit:

  | Strategy | Level | Won | Target |
  |---|---|---|---|
  | Novice | Easy | 28.0% | none |
  | Solid | Easy | 75.0% | 65-80% |
  | Solid | Normal | 52.7% | 45-55% |
  | Solid | Hard | 32.0% | 30-45% |
  | Learner | Easy | 90.3% | ≥ 60% |
  | Learner | Normal | 69.7% | ≥ 45% |
  | Learner | Hard | 51.3% | ≥ 30% |

  **Full matches** (`FULL=1`, from 2, about 12 hands each, 300 matches each, 3-11 minutes a level) for Solid: Easy 79.0%, Normal
  53.3%, **Hard 26.0%, under its band.** A longer match favours the stronger side. Solid's team is out first in 45% of hands against
  Hard, but its wins are mostly 1-4 finishes worth one level (its partner out first, Solid last), where the robots' are often 1-2s
  worth three. At Hard the partner is Hard too, so slowing Hard down moves both sides: a Hard slip to its second choice 8% or 15% of
  the time gave 24.5% and 21.5% (200 full matches), and the 15% slip cut Hard's edge over Normal in the sim to 51%. I left Hard with
  no slip.

  How I got there: Solid's first version passed whenever nothing "clean" beat the play, and won 16-25% of short matches against
  Hard. Bombing in that case, after first trying a plain play that leaves the bomb whole, brought it to 32%. Then I set Easy's slip
  rate to 0.9 (Solid won 79% at 1.0) and Normal's to 1.5 (down from 2.5, where Normal was too weak).

- **`npm run build`:** passes. **214.6 KB gzip before play** (budget 260 KB): the main JS is 208.8 KB, the CSS 3.4 KB and the HTML
  2.3 KB. Lazy chunks: the robot worker 10.7 KB, the robots for Pip's hints 6.7 KB, the lessons 6.1 KB. The single-file check passes
  (guandan.html, 0.78 MB).
- **`npm run play`**, all with 0 page errors:
  - `solid normal 5`: 5 hands on laptop, 5 hands on phone (twice on phone, the second on the final build);
  - `clicker easy 3`: 3 hands on laptop, 3 hands on phone.
- **`npm run lessons`:** 9/9 lessons finished (laptop), on the final build.
- **`npm run viewports`:** 9 profiles, 0 problems. The game adds its own checks: every face-up card on the table on screen and clear
  of your hand, and the score badge on screen and clear of your hand, the seats' plates, the version tag and the corner buttons.
  With `HAND_LAYOUT=columns`: 5 problems, all the same one: on a phone a 27-card hand spans 14-15 columns, so each shows a 23-24 px
  strip (the touch minimum is 28). See below.
- **My own browser checks** (scratch scripts, not in the repo), all with 0 page errors:
  - save and resume: after a hand, a reload offers "Resume the match · 1 hand played · us 3, them 2 · next at 3", and resuming
    restores the badge;
  - `visible().rects` covered every face-up card on the table at all 397 polls of a hand, and no other seat's hand appeared;
  - a tour of two hands on laptop and phone with screenshots of the banner, the tribute, a full table, the late hand, the result and
    Why?, and the first steps of the wilds and tribute lessons.
- **`npm run look`**, the tours and the viewports screenshots: I looked at them and fixed what looked wrong:
  - the tribute panel covered the score badge on a wide screen;
  - "to You" mid-sentence, and "RJ" where the text should say "the red joker" (also in the tribute panel);
  - plate notes too long for the plates; the banner's wild line;
  - the wild's star was hidden under the jokers: wilds now sort last;
  - runs lay in the order the cards were picked ("3 4 6 7 5"): now in run order, wilds in their places;
  - on an upright phone, when a note made a plate taller (after turning the phone mid-hand), the badge sat on the plate: it now
    follows the plates' band;
  - on a small landscape phone the badge touched the left seat's plate: it is on one line there;
  - on an upright phone the shared toast covered the badge and the plates: it now drops below the badge;
  - a jiefeng toast from the last round stayed over the result card: it is cleared when the result shows.
- **`npx wrangler deploy --dry-run`:** passes (12 asset files, no bindings).

Screenshots in `ai/next_0/guandan/`: laptop-play, laptop-tribute (the level banner and the tribute panel), laptop-result-why,
laptop-lesson-wilds and phone-play.

## What's left or weak

- **Balance is measured on short matches.** In full matches Solid wins 26% on Hard, under the 30-45% band (see above). Ways to close
  it: a partner stronger than Hard at Hard (the coach level: Learner, which is Solid's seat played by the coach, wins 51%), or robots
  that help a weak partner out of last place (most of Solid's lost levels come from finishing 4th).
- **Balance is tuned against my Solid policy.** Its rules of thumb are mine. A different "average player" could land elsewhere. Solid
  on Hard sits near the bottom of its band even in short matches.
- **Hard's playout search knows only singles, pairs, triples and bombs.** In the playouts a run, tube, plate or full house on the
  table can only be bombed. That is fine near the end of a hand, which is when it runs.
- **Columns on a phone:** a 27-card hand needs 14-15 columns (13 ranks, the level, jokers, wilds), too many for 28 px strips on a
  390 px screen. The default layouts fit.
- **On an upright phone the score badge sits over the partner's face-down fan,** and on a short landscape phone the felt is tight.
- **Local rules left out**, as the rules page says: demotion for losing to an all-ace final play, and other table variants.
- **Not run, as the brief says:** `npm run perf`, `npm run loadtime`, and the root `npm test` and `npm run build`.

## Shared requests

1. **`shared/src/ui/style.css`: the toast sits at a fixed `top: 64px`.** On an upright phone that is on top of the seats' plates (and
   any game badge under them). I set `#ui > .toast.toast { top: var(--gd-toast-top, …) }` from my controller. Proposed: a shared
   `--toast-top` variable that `Plates.place()` sets to `band.bottom + 6` in portrait, and games can push down further.
2. **`shared/src/table/table.js`: `setBand(fn)` replaces the whole default band.** To leave 30 px under the plates for my badge I
   copied the default band logic into my controller. Proposed: a `reserveTop` (px) option added to the portrait `yMax`:
   ```diff
   -    const yMax = portrait ? Math.min(0.8, 1 - (2 * (this.plates.band.bottom + 10)) / stage.height) : 0.86;
   +    const yMax = portrait ? Math.min(0.8, 1 - (2 * (this.plates.band.bottom + 10 + (this.reserveTop ?? 0))) / stage.height) : 0.86;
   ```
3. **`shared/src/ui/plates.js`: nothing tells a game when the band moves.** On an upright phone a plate grows when it gets a note
   ("Leads", a play), which moves `band.bottom`. I wrap `plates.place` to re-place my badge. Proposed: an `onPlace` set on `Plates`,
   called at the end of `place()`.
4. **`shared/src/cards/material.js`: the wild badge's star is near the top-right corner,** which the next card in a fan or row covers.
   I sort wilds last so theirs shows. Proposed: draw the star next to the top-left index (under the rank and suit), which stays
   visible.
5. **`shared/src/ui/style.css`: `.coach-mini` is fixed at `top: 40px`,** under a game badge top left on a wide screen. I move it in my
   CSS (`top: 76px` in landscape). Proposed: let it avoid the game's `avoidRects`, as the coach bubble does.
6. **`shared/src/hand/layout.js`: Columns never falls back.** When the user picks Columns and the columns don't fit at `minStrip`, it
   lays them out at the smallest size anyway. Proposed: try rows next, as when columns aren't allowed:
   ```diff
   -    : mode === 'rows' ? ['rows2', 'rows3'] : mode === 'columns' && columns ? ['columns'] : …
   +    : mode === 'rows' ? ['rows2', 'rows3'] : mode === 'columns' && columns ? ['columns', 'rows2', 'rows3'] : …
   ```
   (The last-resort branch would then use rows3; to keep Columns as the fallback, put it last in that case.)
