# Bridge and MiniBridge: summary (plan 0, Part 6)

Everything is in `games/bridge/`. Nothing outside it was changed or added, apart from this file, the screenshots in
`ai/next_0/bridge/`, and the recordings in `recordings/bridge/` (which git ignores).

## What's in

- **Rules** (`src/rules/`), pure functions over the shared trick engine (`shared/src/rules/tricks.js`, used as it is):
  - `bridge.js`: `create`, `legal`, `check`, `apply`, `view`, plus `rotate` (you take North's seat), `setContract` (lessons and tests
    start in the play) and `controllerOf` (declarer plays dummy). Phases: auction, or MiniBridge's announce and choose; then play.
    Claims credit the declarer with the tricks claimed and the defenders the rest. Passed-out deals and MiniBridge's 20-20 split are
    dealt again.
  - `auction.js`: calls, their order, Double and Redouble, three passes (four at the start), the declarer is whoever on the side first
    named the strain.
  - `scoring.js`: Chicago (four deals; deal 1 nobody vulnerable, deals 2 and 3 the dealer's side, deal 4 both; part scores carry to a
    game; a part score on deal 4 scores 100), rubber as a setting (700 for 2-0, 500 for 2-1, 300 for a game in an unfinished rubber),
    honours as a setting, every doubled and redoubled undertrick and overtrick, slams; MiniBridge per Pagat (trick values over six,
    +50 part score or +300 game, 50 a trick to the defenders).
- **Robot Standard** (`src/bots/system.js`): one table of rules, each with a condition on points, lengths and the auction, the bid, and
  its meaning in words. Openings (1-level suits with five-card majors, 1NT 15-17, 2NT 20-21, strong 2♣, weak twos, pre-empts),
  responses (raises, limit raises, Jacoby 2NT, new suits, notrump responses, negative doubles), Stayman and Jacoby transfers with the
  answers, opener's and responder's rebids, overcalls, 1NT overcalls, takeout doubles and advancing, Blackwood and 5NT, and a "captain"
  fallback that places the contract from the partnership's known points and fit. The same table chooses the robots' bids, explains any
  call in the auction (tap it, with hints on or in a lesson), and infers each hand's points and suit lengths for the card play.
- **Card play** (`src/bots/cardplay.js`, `decide.js`): Easy and Normal by heuristics (opening leads: partner's suit, top of a sequence,
  fourth best, A from AK; second hand low, third hand high, cover an honour, win cheaply in fourth; declarer: draw trumps, cash winners
  when they're enough, finesse toward a tenace, ruff losers in dummy, set up a long suit; defence: cash setting tricks, return partner's
  suit, avoid a ruff and discard). Easy forgets some of the cards played and slips. Hard samples 6-40 deals consistent with the auction
  (Robot Standard's inferences), the voids shown and MiniBridge's announced points, and solves each with the double-dummy solver
  (`dds.js`: alpha-beta with a transposition table and partition search) within an iteration budget, from ten cards a hand down;
  earlier it plays Normal's heuristics. Robot declarers claim when every card in both hands is a master; the table checks the claim.
- **Par and claims**: a second worker solves the whole deal for the contract as soon as it's set, so the result card shows "Double
  dummy: 10 tricks (-1)" without waiting. Your claims (a Claim button when you're on lead as declarer) are checked by the solver against
  every lie of the defenders' cards (up to 160, else a sample of 160), and refused with a reason if they could fail.
- **Table** (`src/play.js`): you South, partner North (a notch better on Easy and Normal via `levelFor(seat, true)`). The deal goes
  round from the dealer's left; the auction shows as a W-N-E-S grid in the middle (vulnerable seats in red); the bidding box is the
  action bar (a level, then a strain, or Pass, Double, Redouble; keys 1-7, C D H S N, P, X). The trick goes to the compass spots, the
  winner glows, and the trick turns face down into its side's row. Dummy lies face up in suit columns, trumps first, with its name tag
  above (its plate steps aside); you tap dummy's cards on the table. On an upright phone dummy lies across the top and the won tricks
  pile in the trick's corners. The HUD shows the contract, the tricks needed and each side's tricks (tap it for the auction); before
  the play it shows the deal number, dealer and vulnerability. When partner declares you watch, with a "Speed up" button; the setting
  "You declare every contract your side wins" swaps you into North's seat (on in the lessons).
- **Result card, score sheet, Why?**: each scoring line, this deal, the match totals, the double-dummy result; the Chicago (or rubber,
  or MiniBridge) sheet from the corner button; Why? (with hints on, or in a lesson) gives the auction with each call's meaning, the
  result and score lines, the double-dummy result and all four hands.
- **Pip's hint**: the coach's choice on your turn, from the same code (Robot Standard for calls, MiniBridge's contract choice, Hard's
  card play at a coach level).
- **Saving and resuming**: the match is saved after each deal; Resume appears in the menu.
- **Stats**: matches played and won, deals, contracts declared and made, defended and beaten, MiniBridge deals.
- **Rules page**: partners and tricks, declarer and dummy, MiniBridge, the bidding, scoring (Chicago and rubber), Robot Standard,
  controls.
- **Lessons** (`src/lessons.js`, deals in `src/lessons/deals.js`): two tracks of seven. MiniBridge: Tricks and following suit; Trumps;
  Partners and dummy; Counting points and who declares; Choosing the contract; Declarer play (count winners, draw trumps, finesse);
  Defence: the opening lead. Bridge: Opening the bidding; Responding; Finding a fit; Game and slam; Stayman and transfers (two deals);
  Competing; Chicago scoring and vulnerability (you claim, then Pip walks through the result card: 120 + 90 + 500 + 150 honours). Each
  runs a real stacked deal with scripted robots; Pip asks for a move and refuses a wrong one with the reason; every lesson ends with
  quizzes. A test checks every lesson deal: whole hands, each scripted call legal and the call Robot Standard itself would make (so
  Pip's hint and the auction explanations agree with the lesson).
- **Loading**: the bidding tables, solver and card play load when play starts (`import('./bots/index.js')`, in the worker and the lazy
  `bots` chunk); the lessons are their own lazy chunk.

## Measurements

All run from `games/bridge/` on the final code.

- **`npm test`**: 30 tests, all pass (about 4 s). They cover bid ranking and legal calls (doubles, redoubles), the end of the auction
  and who declares; trick scores in every strain, doubled and redoubled; undertricks (vulnerable or not, doubled, redoubled); part
  scores, games, small and grand slams, overtricks, the insult; honours; Chicago (vulnerability, carried part scores, the deal-4 part
  score); rubber (2-0, 2-1, unfinished); MiniBridge scoring; the deal order; the reducer's invariants over many random deals (cards
  conserved, one player to move, every deal ends) for bridge and MiniBridge with Easy, Normal and Hard robots, never an illegal move;
  following suit with the reason; passed out and the 20-20 redeal; MiniBridge's declarer; views hiding other seats' cards (dummy only
  once it's down); `rotate`; claims; the solver against brute force on small endings in every strain, mid-trick too; `moveValues` and
  the budget; claim checking against every lie; Robot Standard's openings, responses and conventions; every robot call explained, and
  `infer` narrowing what was shown; MiniBridge's contract choice; the card-play heuristics; Hard's sampling; Why?; points and shape;
  and every lesson deal (whole hands, each scripted call legal and the call Robot Standard itself makes, the contract reached).
- **`npm run build`**: passes the budget and the single-file check. **221.6 KB gzip before play** (budget 260 KB): index.html 2.3 KB,
  main script 216.0 KB, CSS 3.3 KB. Lazy: robot worker 19.4 KB, bots 10.3 KB, lessons 11.0 KB, Pip 1.4 + 1.1 KB. `dist/bridge.html`
  is 869 KB.
- **`npm run sim`** (120 deals × 6 tables, each difficulty partnering itself, seats swapped, Chicago-style scores):

  ```
  120 deals × 6 tables (bridge), 60.5 moves a deal, 0 stuck, 0 illegal robot moves, 0 passed out/redealt, 129 claims, 540.5 s
  hard   vs normal:   109 points a deal to hard
  normal vs easy  :   100 points a deal to normal
  hard   vs easy  :   138 points a deal to hard
  Hard all round vs double dummy: declarer -0.30 tricks on average (mean miss 0.85) over 40 deals
  ok: no stuck deals, no illegal moves, Hard > Normal > Easy
  ```

  MiniBridge (`MODE=mini DEALS=60 PARDEALS=20`): 0 stuck, 0 illegal, Hard +79 a deal against Normal, Normal +62 against Easy, Hard
  +86 against Easy; Hard against double dummy -0.35 tricks (mean miss 0.85).
- **`npm run balance`** (30 Chicagos a row; you South with a robot partner one notch better on Easy and Normal; "min a deal" is an
  estimate, below):

  ```
  strategy  robots  won%   N-S net a match   declared (made)   defended (beat)   min a deal   target
  solid     easy      70               184           53 (33)           67 (41)          2.5   100.. ok
  solid     normal    60                50           53 (35)           67 (35)          2.4   -250..250 ok
  solid     hard      33              -435           53 (30)           67 (15)          2.4
  novice    easy      33              -261           34 (27)           86 (36)          2.3
  novice    normal    37              -352           31 (29)           89 (31)          2.2
  novice    hard       3              -826           31 (24)            89 (7)          2.2
  learner   easy      67               380           56 (44)           64 (41)          2.6   100.. ok
  learner   normal    83               539           55 (44)           65 (44)          2.5
  learner   hard      63                -4           54 (34)           66 (24)          2.5
  ok: targets met
  ```

  Solid (its own natural bidding and plain card play, written apart from the robots) is ahead against Easy (+184 a Chicago) and about
  level against Normal (+50). MiniBridge (`MODE=mini CHICAGOS=20`, Solid): +197 a match against Easy, +204 against Normal, -96
  against Hard.
- **`npm run play`**: `solid normal 5` and `clicker easy 3`, on `laptop` and on `phone`: all four finish with **0 page errors**. (The
  first phone run had one page error, `robot {budget: true}`: the worker's whole-deal double-dummy solve ran out of its budget on a hard
  deal and threw; it now returns no result and the table solves later in the play. Re-run after the fix: 0.)
- **`npm run lessons`**: **14/14** on `laptop` and on `phone` (13-25 s each in fast mode).
- **`npm run viewports`**: 9 profiles, **0 problems**. I looked at the screenshots and `npm run look` (laptop and phone, three
  graphics levels) and at frames of the play videos, and fixed what looked wrong: a toast over dummy swallowed taps on its cards, the
  phone's dummy and side tricks went off screen, North's face-down fan overlapped a side dummy on a phone, the auction box covered
  North's plate on short landscape screens, the auction box printed "null" with hints off, and turning the phone mid-deal left the
  trick, the won tricks and dummy where they were.
- **`npx wrangler deploy --dry-run`**: passes.
- **Pace**: `balance` estimates 2.2-2.6 minutes a deal (MiniBridge 2.3-2.4), assuming 6 s for each of your calls, 4 s for each of your
  cards, the robots' thinking at normal speed, and 25 s for the shuffle, deal and result card. That's under the plan's 3-6 minutes
  (3-5 for MiniBridge); a beginner thinking 8-10 s a card would land at about 4. I haven't slowed anything down for it.

## What's left or weak

- **Hard's sampling** uses 6-40 deals (the plan says 20-50), and only from ten cards a hand down (nine when the budget is small):
  earlier it plays Normal's heuristics. Its declarer play averages 0.3 tricks under double dummy, inside the half-trick target, but it
  misses by 0.85 tricks on average either way.
- **Robot Standard is compact.** Past one overcall or double, competitive auctions fall to a "captain" rule that places the contract
  from the partnership's known points and fit; it sometimes reaches poor contracts (a 5♣ doubled three down in one play run). No
  defensive signals, splinters, cue bids, or two-over-one; penalty doubles are rare.
- **"Par"** is the double-dummy result of the contract played, from the opening lead ("Double dummy: 10 tricks (-1)"), not the par
  contract of the deal.
- **Claims** are checked against every lie of the defenders' cards when there are at most 160, otherwise against a random 160: with
  many cards out, a claim that only a rare lie defeats could pass. Robots claim only when every card they hold is a master.
- **Pace** is under the plan's range by my estimate (above).
- **Layout**: on a laptop North's dummy sits close to North's trick card; on a phone Pip's bubble can cover your plate and the HUD
  while it talks (it goes when you press OK).
- I did not run `npm run perf` or `npm run loadtime` (not allowed in this wave), so speed on low-end devices is unmeasured. The solver
  runs in a worker within node budgets (Hard 400k nodes a move, the deal's double-dummy result 120M in the analysis worker).

## Shared requests

1. **`shared/src/rules/tricks.js`: no way to end the play early (a claim or concession).** Bridge does it in its own reducer:
   credit the claimed tricks, give the rest to the other side, put the trick in progress back in the hands, finish. Shengji will want
   the same. Proposed: add to `trickTaking()`'s returned object

   ```js
   function claim(state, { seat, tricks, side = (s) => s % 2 }) {   // `side` maps a seat to its partnership
     const s = structuredClone(state);
     for (const p of s.trick) s.hands[p.seat].push(...p.cards);
     s.trick = [];
     const left = Math.max(...s.hands.map((h) => h.length));   // one-card tricks
     s.won[seat] += tricks;
     s.won[s.hands.findIndex((_, x) => side(x) !== side(seat))] += left - tricks;
     s.over = true;
     return { state: s, events: [{ type: 'claim', seat, tricks, left }] };
   }
   ```

   and an end event: the engine sets `over` but emits nothing, so bridge wraps `apply` to add its own `done` event.
2. **`shared/loading.html` (+ `shared/src/ui/style.css`): toasts swallow taps.** `#ui > * { pointer-events: auto }` (specificity
   1-0-0) beats `.toast { pointer-events: none }` (0-1-0), so a toast over the table blocks taps on the cards under it (it stalled
   dummy play on phones). Bridge adds `#ui > .toast { pointer-events: none; }` in its own CSS. Proposed: change the rule in
   `style.css` to `#ui > .toast, .toast { … pointer-events: none; … }`.
3. **`shared/tools/play/lib.mjs`: `tapTableCard` taps the centre of a card's rectangle**, which lands on the card above it when
   cards overlap (dummy's columns). Bridge's `visible()` gives `dummyRects` with a point on each card's visible strip, and its
   strategies tap that. Proposed: let the test hook give a tap point (`window.__game.tablePoint(c)`, defaulting to the rectangle's
   centre) and have `tapTableCard` use it.
4. **`shared/src/ui/plates.js` and `shared/src/game/controller.js`: a hidden plate comes back.** Bridge hides dummy's plate with
   `plates.set(seat, null)` (its cards lie where the plate is), but `Controller.think` calls `plates.set(seat, { thinking: true })`,
   which shows it again, empty; `setActing` and `clearNotes` are fine. Bridge overrides `think` and routes plate updates through a
   helper. Proposed: in `plates.set`, a partial update (`thinking`, `note`, `acting`) to a seat hidden with `null` doesn't unhide it;
   or a `plates.aside(seat, true)` that shrinks it to a name tag (which bridge draws itself now).
5. **`shared/src/tutorial/engine.js`: `quiz()` leaves the bubble up after the right answer.** If the next step takes a moment (the
   robots loading for the lesson's first deal), the answered question stays on screen with no response, and the lesson walker keeps
   clicking it (it failed two of bridge's lessons until bridge wrapped `quiz` itself). Proposed: `if (i === right) { this.coach.hideBubble(); return; }`.
