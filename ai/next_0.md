# Next 0: what plan 0 built, how it measures, and what to do next

Plan 0 is built: seven card games on one carpet, in one npm workspace. Each game deploys as its own assets-only Cloudflare Worker and
also comes as a single HTML file. Nothing is deployed for real; `npm run deploy -- --dry-run` passes for all seven.

## How it was built

1. **The base and Crazy Eights**, in this checkout (Parts 1-3): the workspace, the build and tools, the shared code, and the first
   game as the worked example. Summary: `ai/next_0/crazy-eights.md`.
2. **Wave 1**: Big Two, Solitaire, and Bridge with MiniBridge, built by three sessions side by side.
   - Each session worked in its own `games/<id>/` folder of this checkout, with no worktrees, since sessions may not commit.
   - Merge 1 applied their 20 shared requests. See `ai/next_0/merge-1.md`.
   - You committed it as 9f4e174.
3. **Wave 2**: Dou Dizhu, Guandan and Shengji, built the same way. Merge 2 applied 14 of their 16 shared requests, and the plates now
   space out by width. See `ai/next_0/merge-2.md`.

Each game's own summary (what's in, its numbers, what's weak, its shared requests) is `ai/next_0/<id>.md`, with a few screenshots in
`ai/next_0/<id>/`. The interfaces are in `shared/API.md`.

## Measured after the final merge (2026-12-07, this PC: RTX 3060; phones emulated)

- **`npm test` (root):** 263 tests, all pass. The shared tests are 61 of them.
- **`npm run build` (root):** all seven pass the 260 KB budget and the single-file check.
- **`npm run deploy -- --dry-run`:** all seven pass.
- **Browser checks:** every game passes every one:
  - `play -- solid normal 3 laptop` and `play -- clicker easy 2 phone`, with 0 page errors;
  - `lessons`: every lesson finishes;
  - `viewports`: 9 profiles, 0 problems.

| Game | Before play (gzip) | Single file | Lessons | Load: laptop | Load: phone | Load: slow phone |
|---|---|---|---|---|---|---|
| Crazy Eights | 205.0 KB | 0.73 MB | 6/6 | 227 ms | 741 ms | 1174 ms |
| Big Two | 210.3 KB | 0.74 MB | 7/7 | 240 ms | 724 ms | 1178 ms |
| Solitaire | 212.4 KB | 0.76 MB | 5/5 | 231 ms | 783 ms | 1204 ms |
| Bridge | 222.7 KB | 0.83 MB | 14/14 | 243 ms | 765 ms | 1211 ms |
| Dou Dizhu | 218.7 KB | 0.77 MB | 8/8 | 244 ms | 785 ms | 1232 ms |
| Guandan | 215.0 KB | 0.78 MB | 9/9 | 243 ms | 788 ms | 1236 ms |
| Shengji | 219.5 KB | 0.78 MB | 9/9 | 248 ms | 821 ms | 1244 ms |

Load times are the time until you can interact, the median of 3. "Slow phone" is Fast 4G with the CPU slowed 4×. The Spec asks for
2-3 s, and 4 s at most; every game is interactive in about 1.2 s on the slow phone.

**`perf`** (one game at a time; the shuffle, the deal and play at each graphics level):

- **On the GPU,** every game runs at 56-60 fps at every level, with the CPU slowed 1× and 6×. The p95 frame is 16.8 ms, or 33 ms in
  3 of the 42 runs.
- **In software (SwiftShader,** the stand-in for a weak integrated GPU, and pessimistic):

  | Level | Games | fps |
  |---|---|---|
  | Low | 52-card games | 17-19 |
  | Low | Guandan and Shengji (108 cards) | 15 |
  | Low | Solitaire (its near-top-down view draws more of the table) | 13 |
  | Medium and High | all | 4-8 |

- **Graphics memory:**

  | Level | Atlas | Draws | Triangles |
  |---|---|---|---|
  | Low | 6.5 MB | 6-7 | 4-7 k |
  | Medium and High | 26 MB | 6-12 | 24-55 k (52 cards), 83 k (108 cards) |

## Robots and balance

Each game's `npm run sim` shows no stuck hands and Hard > Normal > Easy. Its `npm run balance` plays the "Solid" test strategy (a fair
average player, written apart from the robots) against each level:

| Game | Solid v Easy | Solid v Normal | Solid v Hard | Targets |
|---|---|---|---|---|
| Crazy Eights | 36.7% of matches | 31.3% | 20.7% | met |
| Big Two | 41.8% | 28.8% | 22.5% | met |
| Solitaire | draw 1: 62.5% of winnable deals | | | met (draw 3: 17.3%, no target) |
| Bridge | +184 a Chicago | +50 | -435 | met |
| Dou Dizhu | +0.61 points a hand | -0.11 | -0.30 | met |
| Guandan | 75.0% of short matches | 52.7% | 32.0% | met in short matches; full matches 79.0% / 53.3% / **26.0%**, under Hard's 30-45% |
| Shengji | 70% of matches | 47% | 30% | met; Hard is on its lower edge, and a 60-match run moves about ±6 points |

## Open questions for you

1. **Shengji's failed throw.** A throw is withdrawn if any other player, partner included, could beat part of it (Pagat). The plan
   says "an opponent". To change it: the `others` list where `apply` calls `throwCheck` in `games/shengji/src/rules/shengji.js`, plus
   the robots' `isTop` and the playouts.
2. **Guandan at Hard over full matches** is a little hard (Solid wins 26%). Options:
   - leave it, since short matches hit every target;
   - make your partner one notch stronger than Hard at Hard;
   - teach the robots to help a partner out of last place.
3. **House rules.** Every Chinese game defaults to Pagat. Check them with the people who'll play:
   - Guandan's tribute and level jumps;
   - Dou Dizhu's bidding;
   - Shengji's declaring and kitty.
4. **Before the first real deploy:**
   - is `github.com/doublependu/card` public (the fork links point there)?
   - are the seven Worker names free in your Cloudflare account?
   - is the `maize.live` zone in that same account, with no DNS records yet on `ca0` to `ca6`? Each game is served only at its
     Custom Domain (Crazy Eights `ca0.maize.live`, then Big Two, Solitaire, Bridge, Dou Dizhu, Guandan, Shengji to `ca6`), with the
     workers.dev address turned off.

## What to work on next

In my order of value:

1. **Real devices.**
   - Play each game on an entry-level Android phone, an iPhone (Safari: swiping across cards, pinch, `file://` for the single file)
     and an integrated-GPU laptop.
   - The perf numbers here are emulated. Software rendering is a pessimistic floor, and touch swiping can't be scripted.
   - If a real weak GPU is near the software numbers, the first lever is Low's pixel ratio. Solitaire's Low view is the slowest.
2. **Your feedback round on feel and look.** Plan 0 expected this (Risk 9):
   - the jokers;
   - the pillows' palettes;
   - the hand's feel with 27-33 cards on a small phone;
   - the pace of each game (Bridge and Shengji play faster than the plan's estimate).
3. **Robot depth where it shows:**
   - Dou Dizhu's Hard is only modestly ahead of Normal (its search starts late);
   - Guandan's Hard playouts know only simple plays;
   - Bridge's Hard samples fewer deals than planned (6-40 against 20-50);
   - Solitaire's hint is weak at draw 3.
4. **Small layout items:**
   - **Dou Dizhu on a 360×640 phone:** the right seat's play sits about 20 px under Pip's "?" button. A camera fit that leaves the
     button column out, off-centre, would fix it here and anywhere else. Add a shared viewports check for table cards under corner
     buttons at the same time.
   - **Upright tablets:** in Dou Dizhu and Big Two the middle of the table is mostly empty.
   - **Big Two on a laptop:** your own play touches the top of your hand.
   - **Guandan:** on an upright phone the score badge covers the partner's fan, and the wild star is covered in a fan. Guandan sorts
     wilds last to keep it visible; moving the star is the shared fix.
5. **Code consolidation:** shared pieces the games still carry their own copies of:
   - Shengji's own trick loop, which could move onto the new `valid`/`replace` hooks in `shared/src/rules/tricks.js`;
   - Bridge's claim, which handles dummy;
   - Big Two's own five-card search and planner.

   Each works; moving them is only worth it when someone touches that game again.
6. **More games on the same base.** A new game is now a folder with rules, robots, a controller, lessons and tools; Crazy Eights is
   the shortest example. Hearts and Spades would reuse the trick engine as it is.

## Files

- Every game: `games/<id>/` (README, `src/`, `tests/`, `tools/`, `wrangler.jsonc`).
- Shared code: `shared/`.
- Root: `README.md` and `THIRD_PARTY_NOTICES.md`.
- Summaries and screenshots: `ai/next_0/`.
- Recordings (videos and screenshots from the checks) are in `recordings/<id>/`, which git ignores.
