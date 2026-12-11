# Handover: plan 1, paused before Wave 2 (temporary)

Written 2026-12-11 for a new session to pick up "implement plan 1" ([`plan_1.md`](plan_1.md)). Delete this file once `ai/next_1.md`
is written (Part 9).

## Where things stand

- **Uncommitted since `09bd02d`:** Merge 1's fixes and results (see Merge 1 below), and this file's updates.
- **Committed as `09bd02d` "itr 1, wave 1, wip"**, so everything below is in the tree:
  - Part 1: the analytics/CSP fix, Tractor's names, the no-crossing shows and deal, Low's shadows, Pip, the lessons check.
  - Part 2: rooms in `shared/src/net/`, with Crazy Eights.
  - Part 3: `shared/src/patience/` and the race, with Solitaire.
  - Wave 1: Blackjack (`ca7`, port 5208), Go Fish (`ca8`, 5209), Spider (`ca9`, 5210).
  - Two Part 9 items, done early because the Merge 1 build already ships the code they cover:
    - The root README: ten games, the Multiplayer section, the race. Its room list says "Crazy Eights, Blackjack and Go Fish so far";
      Part 9 updates it.
    - `THIRD_PARTY_NOTICES.md`: `@p3p2/client` 0.2.0 and lean-qr, both MIT.
- **Wave summaries:** `ai/next_1/blackjack.md`, `go-fish.md` and `spider.md`, with screenshots in `ai/next_1/<id>/`.
  - Blackjack's and Go Fish's still say "see Merge 1 below" for `npm run mp`. Fill that in from Merge 1's results.
- **The wave ran as one session,** so there are no pending shared requests. The shared changes it made are listed in each summary:
  - the big index;
  - `raceKey`;
  - the trail passed to the race's `score`;
  - `host.decide`'s `localCtx`;
  - `seatAt`;
  - `MP.hands`, `handOver` and `nextHand` for the play tools;
  - the touch-drag settle in the strategies.

## Merge 1

**The results and the fixes it made are in [`ai/next_1/merge-1.md`](next_1/merge-1.md):**

- every check in all ten games;
- the size, load-time and frame-rate tables against plan 0;
- the room bug for a hand that ends at the deal;
- Blackjack's late surrender in the European game;
- the baked house edge.

`reel` (Part 1): Crazy Eights (52 cards) and Shengji (108) are in `recordings/<game>/reel-2026-12-10-21-0*`, for you to review. Git
ignores `recordings/`.

**Merge 1 is complete.** Every item that was open has run:

- the pages' side of a hand that ends at the deal: confirmed (`recordings/blackjack/mp-2026-12-11-02-38`, room B's hand 5);
- the root `npm test`: 372 pass;
- Blackjack's checks after the baked edge and the surrender fix:
  - `loadtime` 236 / 776 / 1214 ms;
  - `viewports` 0 problems, twice (after a fix to the check for cards in flight);
  - `play` on the phone: ok.

**Next: you commit.** Wave 2 starts from that commit.

## Wave 2 (not started)

Plan sections: "Design: rooms in the existing games (Parts 7 and 8)" (its table of what each game hides and shows), "The rules for
a wave session", and "Wave 2".

- **Part 7:** rooms for Big Two, Dou Dizhu and Guandan.
- **Part 8:** rooms for Bridge and Shengji. Shengji's paced deal runs on the room's clock: each hand is sealed with its deal times,
  as one message.
- **The worked examples:**
  - `games/crazy-eights/src/room.js`, its `tests/room.test.mjs`, and how its `play.js` moves `apply` behind the shared engine;
  - Go Fish and Blackjack for games with hidden answers and robots;
  - `shared/API.md`'s room section.
- **Done when,** in each game: `play`, `lessons`, `viewports`, `sim` and `balance` pass unchanged, and then `npm run mp` passes.
- **Each game's `tools/strategies.mjs`** may set `MP = { rules, minutesPerHand, hands: { A, B } }` (see Go Fish's) if a hand is long.
- **Write `ai/next_1/<id>.md`** for each game.

## Part 9 (after Wave 2)

- Wave 2's shared requests.
- `npm test`, `npm run build` and `npm run deploy -- --dry-run` across ten games.
- `perf` and `loadtime`, one game at a time.
- The README's room list.
- `ai/next_1.md` from `ai/next_1/*.md`.
- Delete this file.

## Things learned the hard way

- **Never run two browser checks at once,** above all during `npm run mp`. The last Go Fish mp failed with `locator.fill: Timeout`
  when Bo's page came back, because `play` was running alongside it.
  - `mp.mjs` now waits up to 60 s for either the Join form or the room, and leaves a `join-<who>-*.png` screenshot if it sees
    neither.
  - Run alone, Bo rejoined in about 1 s.
- **`npm run lessons` takes its profile from the environment:** `PROFILE=phone npm run lessons`. Arguments are lesson ids, so
  `npm run lessons -- laptop` runs no lessons.
- **`viewports` uses the built `dist/`:** run `npm run build` first.
- **Touch drags in the strategies must rest before lifting.** Wait 120 ms, then send a touchMove at the destination, then touchEnd.
  Otherwise Chrome reads a fling and swallows the next tap. That's why Learner kept "giving up" on phones.
- **`npm run mp` for Go Fish** uses the quick ending, 6 minutes a hand, and 11 + 8 hands. At 5 minutes a hand, room A ran out of time
  on its last hand.
  - The whole run takes about 105 minutes: room A about 55, room B about 50.
  - Don't wrap it in a `timeout` under 3 hours. A timeout stops `npm` and Chrome, but leaves `mp.mjs` and its Docker container
    running. Clean up with `pkill -INT -f shared/tools/play/mp.mjs` and
    `docker ps -q --filter name=card-mp | xargs -r docker rm -f`.
- Spider's baked deals come from `tools/bake-seeds.mjs` (`COUNT`, `BUDGET`, `WORKERS`). `balance` re-checks every baked deal.

## Standing rules

CLAUDE.md:

- don't commit or push;
- one session works in this checkout, with no worktree;
- plans and summaries go in `ai/`.

Also:

- Deploys are yours: stop at `npm run deploy -- --dry-run`.
- `npm run live` only reads.
