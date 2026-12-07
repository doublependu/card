# Plan 0: Seven card games on one carpet

This plan answers `ai/prompt_0.md` and follows the Spec in `CLAUDE.md`.

Nothing is implemented yet. This file is the only change to the repo.

## Where things stand

- **This repo is still the static web game template.** It holds `README.md` (the template's own), `CLAUDE.md`, a Node `.gitignore`,
  the GPL-3.0 `LICENSE` and `ai/prompt_0.md`. There is no code and no `package.json`. The remote is `github.com/doublependu/card`.
- **The reference is Home Poker** in `~/Repos/mine/public/poker`, at plan 1 ("itr 1, take 3"). Its numbers below come from
  `ai/next_1.md` there. Here's what it has that this plan reuses:
  - **The build.**
    - Vite 8 with `three` 0.187.0, pinned.
    - `vite-plugin-singlefile` builds the one-file download.
    - `wrangler.jsonc` is an assets-only Worker named `poker`, with `"preview_urls": false`.
    - `v.abcd` comes from `git rev-parse HEAD`.
    - `public/_headers` sets caching and the CSP.
    - `tools/predeploy.mjs` warns about a dirty tree.
    - `tools/check-budget.mjs` fails the build above 260 KB gzip loaded before play. Poker sits at 206 KB.
    - `tools/check-dist.mjs` checks that the single file fetches nothing.
  - **The look.**
    - A cream carpet drawn in code (`src/table/carpet.js`).
    - 16 pillows of four kinds in a ring (`src/table/pillows.js`), with a cushion in each player's colour at each seat.
    - Soft blob shadows on Low (`src/table/blobs.js`).
    - Warm lights. The mouse tilts nothing.
  - **The cards.**
    - All cards are one `InstancedMesh` with a bend shader (`src/cards/deck-view.js`). It takes a `count`, which defaults to 52.
    - Faces and back are drawn in code into a texture array. There are 52 face layers, and the back is layer 52.
    - A close-up array is sized for 2 + 5 + 10 cards.
    - The faces have jumbo corner indices and a four-colour option. There are no jokers.
  - **The motion.**
    - Five shuffle shows: riffle, wash, strip, helix and pack (`src/cards/shuffle.js`, 477 lines). They assume 52 cards in places,
      for example `fresh[k % 52]`.
    - Trails, sparks, a ripple through the carpet, and the spring-and-path toolkit in `choreo.js`.
  - **Graphics levels** (`src/quality.js`):
    - Auto, Low, Medium and High, with a device probe.
    - Auto steps down by itself from measured frame times.
    - Frames are drawn only while something moves.
  - **The shell.**
    - The loading screen is painted by inline CSS before any JS runs. It carries the fork, Maize.Live, download and version links.
    - There's a menu, a pause screen and settings.
    - The zoom controls are in `src/render/view-control.js`.
    - Sounds are synthesized (`src/audio/sound.js`). Saves are versioned (`src/save.js`).
  - **Learning.**
    - A lesson engine with stacked decks and scripted robots.
    - Pip the coach, as a speech bubble.
    - Hints, and a "Why?" that explains each showdown (`src/poker/explain.js`).
    - The engine imports poker's table and dealer directly, so it needs generalizing rather than copying.
  - **The checks** in `tools/play/`:
    - `lib.mjs` is a Playwright harness with device profiles. It reads the screen through `?test=1` (`window.__poker`).
    - Scripts: `run`, `balance`, `viewports`, `lessons`, `look` and `reel`, plus `perf.mjs` and `loadtime.mjs`.
    - Recordings go to `recordings/`, which is git-ignored.
  - **Measured.**
    - Interactive in 0.26 s on a laptop and 1.25 s on the Spec's slow phone (Fast 4G, 4× CPU).
    - 60 fps on this PC at every level.
    - Software rendering (SwiftShader) runs Low at about 20 fps.
- **Poker's open issue carries over.** Poker's `ai/prompt_2.md` reports that "in learning mode, sometimes Pip's words can block cards"
  on phones. Hands of 13 to 33 cards make that worse, so this plan places the coach clear of cards from the start.
- **What poker doesn't have**, and these games need:
  - Jokers.
  - Two decks at once (108 cards).
  - A hand of up to 33 cards that you can read and tap on a phone held upright.
  - Selecting several cards at once.
  - Sorting the hand.
  - Tricks, and a pile of plays to beat.
  - Partners.
  - Bidding.
  - Solitaire's drag and drop.

  Part 2 builds these once, in the shared code.
- **The rules come from pagat.com**, as read for this plan:
  - `climbing/bigtwo.html`, `climbing/doudizhu.html` and `climbing/guan_dan.html`;
  - `kt5/tractor.html` for Shengji;
  - `eights/crazy8s.html`;
  - the Minibridge section of `auctionwhist/bridge.html`.

  The defaults below follow Pagat's main text. Where Pagat lists alternatives, the common ones become settings.
- **`board` has the same prompt.** The sibling repo `~/Repos/mine/public/board` is at prompt 0, with the same "own folder, own
  Worker, deploy one or all" request for board games. Nothing here depends on it, but the plain layout below would serve it too.
- **Tools on this PC**: Node 24.18, npm 11.16, Chrome and Docker. As in poker, weak hardware can only be estimated here, with CPU
  throttling and SwiftShader.

## Prompt items

| Prompt item | How | Part |
|---|---|---|
| Big Two, a free-for-all shedding game | 4 players, each for themselves (3 as an option). Pagat's main rules | 4 |
| Crazy Eights | 2-5 players. Classic rules, with "party" action cards as an option | 3 |
| Solitaire | Klondike, draw 1 or draw 3, with winnable deals by default (Decision 6) | 5 |
| Doudizhu (Fight the Landlord) | 3 players, 54 cards, bids of 1-3, bombs and the rocket double the score | 7 |
| Guandan (Throwing Eggs) | 4 players in two teams, two decks, levels 2 to A, the wild heart, tribute | 8 |
| Shengji (Tractor) | 4 players in two teams, two decks, trump declared during the deal, the kitty, levels | 9 |
| Contract Bridge, with MiniBridge for learning and fun | Bridge with Chicago scoring and robots bidding a compact Standard American. MiniBridge is its own mode and the first lesson track | 6 |
| Each game in its own folder, with its own Cloudflare Worker name | `games/<id>/`, each with its own `wrangler.jsonc` naming its Worker (Decision 2) | 1 |
| `npm run deploy` in a game's folder, and all games together | The same script in each folder; `npm run deploy` at the root builds and checks every game, then deploys each in turn | 1 |
| The reference: carpet, pillows, cards, shuffle, etc. | Poker's carpet, pillows, cards, shuffle shows, quality levels, shell and checks are ported into `shared/` and grown for jokers, two decks and big hands | 1, 2 |
| A tutorial mode in each game, like the reference | A Learn track per game, with Pip, stacked deals, highlights and a play script that finishes every lesson. Hints and "Why?" in normal play too | 2-9 |
| Loading and pause screens: "Fork me on GitHub" and "More games on Maize.Live" | On both screens in every game. The fork link opens that game's folder on GitHub | 1 |
| A static site; Cloudflare via wrangler; preview URLs off | Assets-only Workers, `"preview_urls": false` | 1 |
| `v.<first 4 of commit>` in an unused corner | Shared. Each game names the corner its layout leaves free, and `viewports` checks nothing covers it | 1 |
| Full screen and responsive; rotation mid-game; no stuck zoom | Poker's viewport handling, plus hand layouts that re-flow when the phone turns. Checked by `viewports` in every game, turning the phone mid-hand | 1, 2, 10 |
| Scripts that play as a human; balance and fun; recordings not committed | Per-game strategies driving real Chrome, headless sims and balance targets. `recordings/` stays git-ignored | 3-10 |
| Download the whole game as one HTML file | Each game builds `dist/<id>.html`, linked from its loading and pause screens | 1 |
| three.js | `WebGLRenderer` on WebGL2, as in poker | 1 |
| p3p2 | Not used in plan 0. The rules are built so a later plan can add rooms (Decision 1) | - |
| A physics engine | None. Every move is choreographed, as in poker | - |
| Spec: interactive in 2-3 s, 4 s at most | Each game loads about 200-220 KB gzip before play (estimated). The budget check (260 KB) and the load-time check (4 s) run per game | 1, 10 |
| Spec: iGPU PCs and entry-level phones; probe the device; options up and down | Poker's Auto/Low/Medium/High and on-demand rendering. Up to 108 cards are still one draw call | 1, 2, 10 |

## Decisions

Tell me if you want any of these changed. Decisions 1, 2, 4 and 5 are the ones I most want you to confirm.

1. **Plan 0 is offline: you against robots, with no p3p2 rooms.** The prompt asks for p3p2 only "if multiplayer is needed", and
   seven games is already the largest scope so far.
   - **Rooms can come later without a rewrite.** Every game's rules are a pure reducer with a `view(state, seat)` that shows only what
     that seat may see. Robots already play only from that view, and the deal goes through a `Dealer` interface, as in poker.
   - **A later plan can add rooms game by game**, reusing poker's `commit.js` (hash commitments) and `seal.js` (hands sealed with
     ECDH + AES-GCM). Big Two, Dou Dizhu and Guandan are the obvious first ones.
   - Tell me if you want multiplayer in plan 0 anyway. It adds roughly one part per game.
2. **The layout is an npm workspace: one shared package and one folder per game.**
   - `shared/` (`@card/shared`) holds everything common:
     - the renderer, quality levels, carpet, pillows, cards, shuffle and deal;
     - the hand, seats and play areas;
     - the shell screens, lesson engine, robot host and sounds;
     - the checks and the Vite config.
   - `games/<id>/` holds that game's rules, robots, lessons, table layout, tests and play strategies, plus its own `package.json`,
     `wrangler.jsonc`, `vite.config.js` and `index.html`.
   - **Why shared, not copied.** Seven copies of the card renderer would drift. A fix to the hand on phones should land in every game
     at once.
   - **The cost.** A fork of one game is a fork of the repo, and needs a root `npm install`. Each game's README says so, and the fork
     link opens that game's folder.
   - **Worker names** match the folders: `big-two`, `crazy-eights`, `solitaire`, `doudizhu`, `guandan`, `shengji` and `bridge`.
     Poker's Worker is `poker`, so they share your Cloudflare account with it. Say if you'd rather prefix them (`card-bridge`, …).
     `bridge` and `solitaire` are generic enough to collide with something else in the account.
3. **Each game is its own site. There's no landing page for the set.** Maize.Live is where people find games, and every loading and
   pause screen links there. A "more card games" row could link the seven sites to each other once their URLs are known.
4. **The rule defaults are Pagat's main rules, with three exceptions marked "(my pick)".** In two places Pagat leaves the choice open:
   Crazy Eights' match scoring and Shengji's first starter. In one, I took Pagat's alternative: Guandan's jump after a 1-2 finish. The
   settings column covers the variants players argue about most.

   | Game | Default | Settings |
   |---|---|---|
   | Big Two | 4 players. 2 high, then A down to 3. Suits ♠ > ♥ > ♣ > ♦. Singles, pairs, triples and five-card hands (straight < flush < full house < four of a kind plus a card < straight flush). Straights run A-2-3-4-5 (lowest) to 10-J-Q-K-A, and may not turn the corner, so J-Q-K-A-2 isn't one. 3♦ opens. A pass doesn't stop you playing later in the round. Penalty of 1 a card for 1-9 cards left, 2 a card for 10-12, 3 a card for all 13 | 3 players (17 each, and the spare card to whoever holds 3♦). Passing is final for the round (the Indonesian rule). Match length |
   | Crazy Eights | 4 players (2-5). 5 cards each (7 for two players). Match rank or suit; an 8 plays on anything and names a suit. Draw one if you can't (or won't) play, play it if you can, else your turn ends. The stock is reshuffled from the discards. Cards left in hand count 50 for an 8, 10 for a court card, face value for the rest (ace 1). The hand's winner scores the others' cards, and first to 100 wins (my pick) | Draw until you can play. Party cards (Q skips, A reverses, 2 makes the next player draw two unless they play a 2). Target score |
   | Dou Dizhu | 3 players, 54 cards, 17 each and 3 for the landlord. Bids of 1, 2 or 3; a 3 or two passes in a row ends the bidding; all passing redeals. The combinations from Pagat, including airplanes with wings and four with two. Each bomb or rocket doubles the stake, and so do a spring and an anti-spring | Grab the landlord (call and rob, as in Chinese apps) instead of 1-2-3, in a later plan if wanted |
   | Guandan | Two decks with four jokers, 27 each, partners opposite. Levels 2 to A. The heart cards of the level are wild. Combinations: singles, pairs, triples, full houses, straights, tubes (3 pairs in a row) and plates (2 triples in a row). Bombs run 4-, 5-card, straight flush, then 6- to 10-card, then four jokers. Tribute and its return, cancelled by holding both red jokers. To win at A you need a 1-2 or 1-3 finish, and after three failures there you drop to 2. A 1-2 finish moves you up 3 levels (my pick), a 1-3 up 2, a 1-4 up 1 | Pagat's main text gives a 1-2 finish +4, and lists +3 as the alternative. I picked +3, which keeps a match from ending after a few lucky hands; you choose. Simple A (passing A wins) |
   | Shengji | Two decks with four jokers, 25 each, an 8-card kitty, partners opposite. Levels start at 2. Show a level card during the deal to name trumps; a pair overrules a single, and a pair of jokers makes no trumps. In the first hand, whoever declares first starts (my pick). Leads: single, pair, tractor, or a throw of top cards (a failed throw costs 10 points a card). Points are 5s, 10s and kings, 200 in all. The defenders' points set the level change, in steps of 40 at an 80-point threshold. If the defenders take the last trick, the kitty's points multiply | Skip no levels or must-play levels. Simple A |
   | Bridge | Standard bridge, Chicago scoring (four deals with set vulnerability). You sit South with a robot partner North | Rubber scoring. "You declare every contract your side wins" (on by default in lessons) |
   | MiniBridge | Pagat's rules. Each player announces high-card points (A4 K3 Q2 J1). The side with more declares, and its player with more points is declarer (a 20-20 split redeals). Dummy goes down, then declarer names game or part score and a suit or no trumps. Pagat's trick and bonus scoring | - |
   | Solitaire | Klondike, draw 1, unlimited passes, Windows-style standard scoring, timer and moves | Draw 3. Passes 1, 3 or unlimited. Random deals that may not be winnable |

   **The rules are kept as data and small functions per game**, so a house rule is a setting and a test, not a fork.
5. **The build order: a base first, then the games in parallel.**
   - **The base** is Parts 1-3, built in one session in this checkout:
     - the workspace and everything in `shared/`;
     - Crazy Eights, the smallest game, which proves the shared pieces work from deal to score.
   - **Then the games come in two waves**, one session per game, each in its own git worktree and branch:
     - wave 1 is Big Two, Solitaire and Bridge;
     - wave 2 is Dou Dizhu, Guandan and Shengji.

     A merge session in this checkout merges each wave. "Working in parallel" below has the details.
   - **Why two waves.** Wave 1 has one game from each family (the climbing engine, the trick engine, and Solitaire on its own), and
     each hardens the shared code it needs. Wave 2's games then extend the hardened engines: jokers, wild cards and bombs for the
     climbing engine; pairs, tractors and throws for the trick engine.
   - **An unfinished game is never merged.** A session that can't finish its game commits what it has to its branch and says what's
     left. That branch waits for a later session.
   - **One session at a time also works**, in the same order with no worktrees, if you'd rather not run sessions side by side.
6. **"Solitaire" means Klondike**, the game most people mean.
   - **Winnable deals** come from a baked list of seeds, each one checked by a solver at build time. That's about 2,000 per draw mode,
     roughly 8 KB.
   - **A random deal** is an option.
   - **The same solver gives hints.**
   - FreeCell and Spider would be cheap later on the same table, but they aren't in this plan.
7. **The same six robots from poker** (Rivet, Sprocket, Dial-Up, Gasket, Widget, Volt) sit at every game. In each game they have
   personalities set by that game's parameters: how readily they bomb, bid, trump in or hold back control cards.
   - **Difficulty** comes in Easy, Normal and Hard, and sets how many mistakes they make.
   - **In team games, your partner is a robot.** On Easy and Normal, your partner plays a little better than the opponents, so you're
     not blamed for its mistakes.
8. **Scores are points, not money.** No game has chips, coins or beans. Dou Dizhu's "each opponent pays" becomes points on a score
   sheet, so nothing in the code even looks like a currency.
   - **No terms screen.** Poker's existed because of its chips, and these games have nothing to buy or win.
   - **Saved per game.** Each game keeps its stats and settings in its own `localStorage` keys.
9. **Card size.** Every game uses bridge-size cards, 57 × 89 mm rather than poker's 63.5 mm.
   - **Why.** Narrower cards let more of them show in a fanned hand. Most two-deck Chinese packs are bridge or poker size, so either is
     authentic.
   - **Solitaire** keeps poker size, for wide tableau columns that are easy to tap.
10. **English throughout, with the Chinese names next to the Chinese games' titles**: 斗地主, 掼蛋 and 升级 (Tractor). Each game keeps
    its strings in one file, so a translation is a later, separate job. Chinese text is DOM text in system fonts, so the font subset
    doesn't grow.
11. **The shared pieces are ported from poker, not linked to it.** Poker keeps its own copy and nothing in it changes. The port
    generalizes as it goes:
    - 52 cards become up to 108;
    - one seat layout becomes 1-5 seats;
    - `window.__poker` becomes `window.__game`.
12. **Deploys.** Running the deploy commands is yours. I stop at `wrangler deploy --dry-run`, which validates each Worker's config and
    assets without publishing, and leave the real `npm run deploy` (one game or all) to you, like commits and pushes.

## Design: what every game shares

### The workspace and the build (Part 1)

- **The root `package.json`** sets `"workspaces": ["shared", "games/*"]` and holds the dev tools once:
  - `vite`, `vite-plugin-singlefile`, `playwright-core` and `wrangler`;
  - `three` 0.187.0, pinned in `shared/`, so one copy is hoisted and every game uses it.
- **The root scripts.**

  | Script | What it does |
  |---|---|
  | `npm run dev -- guandan` | Starts one game's dev server |
  | `npm run build` | Builds every game, with its budget and dist checks |
  | `npm test` | The shared tests and every game's tests |
  | `npm run deploy` | All games (below) |
  | `npm run deploy -- bridge guandan` | Only those |

- **A game's folder** has the same script names, which call the shared tools: `dev`, `build`, `test`, `deploy`, `sim`, `balance`,
  `play`, `lessons`, `viewports`, `perf`, `loadtime`, `look` and `reel`.
  - `npm run deploy` runs `predeploy`, then `build`, then `wrangler deploy`, using that folder's `wrangler.jsonc`.
  - npm puts the root's `node_modules/.bin` on the path in a workspace folder, so `wrangler` and `vite` resolve without a per-game
    install.
- **`shared/vite.js` exports `makeConfig({ id, title, accent, port })`.** Each game's `vite.config.js` is a call to it. It carries poker's
  pieces:
  - the version tag, put into the HTML so it paints with the loading screen;
  - `--mode single` with the single-file plugin, copied to `dist/<id>.html`;
  - one script before play and lazy chunks after (the lessons, the robot worker, Bridge's bidding tables and solver).

  It adds three of its own:
  - **The loading screen** comes from one shared template, filled with the game's title, so seven copies of the markup can't drift.
  - **`dist/_headers`** is written for the game, with its single file's name in it.
  - **A dev server port per game**, so dev servers in sessions running side by side don't collide.
- **`wrangler.jsonc` per game** has `name`, `compatibility_date`, `"preview_urls": false`, and
  `"assets": { "directory": "./dist", "not_found_handling": "none" }`.
- **`npm run deploy` at the root** runs `shared/tools/deploy-all.mjs`:
  1. **It warns once** if the tree has uncommitted changes, since the version would show the last commit.
  2. **It builds and checks every game first.** If any build fails, nothing is deployed, so the live set never mixes versions
     because of a broken build.
  3. **Then it deploys each game in turn** and prints each URL. A failed upload doesn't stop the rest. The summary names it, the exit
     code is 1, and `npm run deploy` in that game's folder retries just that one.
  - **It deploys only game folders that have a `wrangler.jsonc`.** A stub folder (Part 1) has none, so it's skipped until its game is
     built.
- **The version** is the same `v.abcd` for every game, from the monorepo's commit.
- **`.gitignore`** adds `recordings/`, `.wrangler/` and `dist-single/`.
- **Recordings always go to this checkout's `recordings/<id>/`**, even from a worktree. The harness finds this checkout with
  `git rev-parse --git-common-dir`, so the recordings survive `git worktree remove`.

### The shell (Part 1)

- **Ported from poker**:
  - the loading screen, painted before JS, with a progress bar;
  - "Fork me on GitHub" (to `github.com/doublependu/card/tree/main/games/<id>`), "More games on Maize.Live", "Download the offline
    version" and the version;
  - the pause screen with the same links;
  - the device probe, the WebGL 2 check and its message, the font loading, and the on-demand render loop.
- **The menu, in every game**: Play, Learn, Settings, Rules (a short illustrated page), Stats, and the links. Some games add their
  own modes: MiniBridge in Bridge, and draw 1 or 3 in Solitaire.
- **The settings, in every game**:
  - graphics level and resolution;
  - animation speed (Normal or Fast);
  - shuffle (Full, Quick or Off);
  - hints, difficulty and sound;
  - four-colour deck;
  - hand layout (Auto, Arc, Two rows or Columns) and sort order;
  - the game's own rule settings (Decision 4).
- **The corners.** Pause sits top-right. The version goes in the corner the game's layout leaves free: top-left in the games with a
  hand along the bottom, bottom-left in Solitaire.
- **No stuck zoom, and rotation.** This is poker's handling:
  - the viewport meta;
  - `touch-action` on the canvas and the UI;
  - `gesturestart` and double-tap blocked for iOS;
  - `overscroll-behavior: none`;
  - `100dvh` with safe areas;
  - one resize handler for `resize`, `visualViewport` and `orientationchange`, which refits the camera and re-lays-out the hand on
    the next frame.

### Cards for every game (Part 2)

- **Card ids.** A card is an integer: `deck * 54 + face`. A face is 0-51 for `rank * 4 + suit`, 52 for the black joker and 53 for
  the red joker.
  - **Rules work in faces.** A pair in Guandan is two cards with the same face, whichever deck they came from.
  - **Instances are physical cards.** As in poker, an instance's face is only set once that card is known to this page.
- **The deck view holds up to 108 instances** in one `InstancedMesh`: still one draw call, about 32 k vertices with the bend grid.
- **The atlas has 54 faces and two backs**, so 56 layers. Two-deck games deal from two packs with different backs, the house green
  and a deep red, as real Guandan and Shengji tables do. You can see the two packs interleave in the shuffle.
  - The close-up array becomes a per-face layer set sized from how large a card in your hand is on screen.
  - At most 54 faces ever need close-up detail, since cards are drawn per face.
  - Texture memory is checked per level in `perf`. The aim is to stay under poker's Medium figure of 3.4 MB on Low phones, by sizing
    the layers from the screen and the capped pixel ratio.
- **Jokers are original designs**: a jester-like robot after "Man & Bot".
  - **The red joker** is in full colour, with "JOKER" running down the index in red. **The black joker** is drawn in ink only.
  - **They have to be told apart at index size**, from the colour alone and from a large or small star under the word.
- **Marks on the face, drawn by the shader** from a per-instance flag, so no extra texture is needed:
  - a gold corner badge for Guandan's wild cards;
  - a soft tint band on trumps in Shengji;
  - a dim on cards you can't play.
- **The shuffle shows take any count.** The five shows are parameterized by count, and the hard-coded 52s go.
  - With 108 cards, the riffle interleaves the two packs and the wash scatters both.
  - Low keeps the quick shows.
- **The deal comes in two kinds.**
  - **A spray** pitches cards to each seat in quick succession: about 2 s, and a tap skips it.
  - **A paced deal**, one card at a time, for Shengji, whose trump declaration happens during the deal. It takes about 6 s with a
    Declare button live throughout.

### Your hand (Part 2)

This is the largest new piece. A hand runs from 5 cards in Crazy Eights to 33 for Shengji's starter holding the kitty.

- **The cards are 3D, laid out in screen space.**
  - Your cards hang from the camera rig, as poker's hole cards do. Their positions are worked out in CSS pixels first, then
    unprojected.
  - That way a card's visible strip and its index size are exactly what the layout asked for, on any screen.
  - Cards still fly in from the deal and out to the table in 3D.
- **Three layouts**. Auto picks the first that fits, and Settings can force one.
  1. **Arc**: one row in a gentle arc. It's chosen when every card's visible strip is at least 28 CSS px on touch screens, or 18 px
     with a mouse.
  2. **Two rows**: the back row sits higher by 45% of a card, so its indices show above the front row. The sort order splits across
     the rows.
  3. **Columns**: one column per rank, with that rank's cards stacked downwards. This is how Chinese apps show a 27-card Guandan hand
     on a phone. It's used only in the climbing games, where grouping by rank is what you want.
- **What has to hold.** A corner index at least 12 CSS px tall, on every viewport, for every hand size the game can deal.
  `npm run viewports` checks this in every game.
- **Selecting cards.**
  - A tap toggles a card, and a selected card lifts.
  - A swipe across cards toggles each one it crosses.
  - A tap on the empty table clears the selection.
  - **In the climbing games**, the Play button names what's selected ("Full house, 8s over 4s") or says why it can't be played.
  - **Hint** cycles through the legal plays that beat the table, as Chinese apps' 提示 does.
  - **A double tap** plays the smallest legal play that contains the card.
- **Sorting.**
  - By the game's rank order, which for Guandan puts the level cards and wilds in their place, and for Shengji puts all trumps
    together.
  - By suit.
  - By hand: drag a card to move it.
  - **Group** (in Dou Dizhu and Guandan) arranges the hand into the plays a robot would make from it: bombs, then straights, then
    triples.
- **Cards you can't play** are dimmed in trick games. This is on by default, and can be turned off in Settings.
- **The keyboard.**
  - ← → move a cursor through your hand, and Space selects.
  - Enter plays, P passes, H gives a hint and S sorts.
  - Esc pauses.
- **Turning the phone** re-runs the layout, and the cards glide to their new places. Nothing is rescaled in a jump.

### The table, seats and play areas (Part 2)

- **The same cream carpet in every game.** The pillow ring follows the seats:
  - a triangle for three players;
  - the four compass points for four;
  - spaced evenly for two to five in Crazy Eights;
  - a closed ring for Solitaire.

  Each game has its own pillow palette, drawn in code:
  - red, gold and jade brocade for the three Chinese games;
  - club-room greens and tweed for Bridge;
  - soft knits for Solitaire;
  - poker's mix for Big Two and Crazy Eights.
- **The camera.**
  - Steeper than poker's, about 55-65°, because these games put many cards in the middle.
  - Solitaire looks almost straight down.
  - Poker's zoom is kept: the wheel, a pinch, a drag, and a tap to frame part of the table.
- **Seats.**
  - **Name plates** are DOM, as in poker. Each shows the name, the number of cards left (in a warning colour at 1 or 2 in the
    shedding games), the role (landlord, declarer, team), and a thinking state.
  - **Opponents' hands** are small fans of backs at their seats.
  - **On an upright phone** the other seats move into a band across the top, and the middle of the screen is the play area.
- **The play areas**, in shared components:
  - **The pile** (the climbing games). Each player's last play lies in front of their seat, and the play to beat is raised and lit.
    A new lead clears them.
  - **The trick** (the trick games). Cards are played to the four compass spots, and the trick slides to its winner. Bridge keeps each
    side's tricks face down in a row, as in duplicate. In Shengji, captured points show on the winning side's tally.
  - **The discard and stock** (Crazy Eights). The suit an 8 named shows as a large suit sign on the pile.
  - **Dummy** (Bridge). It lies face up in four suit columns facing declarer.
- **The result card** comes from poker. After each hand it shows who went out, the scores, and the team levels in Guandan and
  Shengji. It waits for **Next hand** (Enter, Space or N), with **Why?** when Hints are on.
- **The score sheet** is shared, opened from the HUD: rows per hand and totals. Bridge's version is a Chicago sheet; Guandan and
  Shengji show a level track for each team.

### Rules kit (Part 2)

- **Every game's rules have the same shape**, as poker's do:
  - `create(options, rng)`;
  - `legal(state, seat)`;
  - `apply(state, move) → { state, events }`, which refuses an illegal move with a reason and never throws;
  - `view(state, seat)`, holding only what that seat may see;
  - `score(state)`.

  One reducer serves play, lessons with stacked decks, headless sims and tests. A later multiplayer plan would use it too.
- **The shared parts.**
  - **`deck.js`**: poker's unbiased Fisher-Yates over 52, 54 or 108 cards, with `?seed=` for tests and recordings.
  - **`climbing.js`**: a round of leading and following. A play must beat the last one, or you pass. The round ends when everyone
    else has passed in a row, and the lead passes on when the leader is out (Guandan's jiefeng). Each game plugs in its own
    classifier, which says what a set of cards is (`{ type, length, rank }` or nothing), and its own comparator.
  - **`tricks.js`**: leading, following, the trick's winner and who leads next. Each game plugs in its follow rule and trick-winner
    rule. Shengji's pairs, tractors and throws are a richer follow rule over the same loop.
  - **`match.js`**: hands into a match, the dealer's turn, and the score sheet.
- **Combination search** is shared too: every play in a hand that beats a given play, with wild cards. Robots, hints, Play-button
  labels and tests all use it.

### Robots (Part 2, then each game)

- **They decide from `view(state, seat)` only**, in a Web Worker loaded after the menu shows, so a robot can't cheat by accident.
- **Every decision has a time limit**: 150 ms on a CPU slowed 4×. The robot then waits a human-looking 0.4-1.5 s (scaled by the speed
  setting): quick for an obvious play, longer for a hard one.
- **Search effort is counted in iterations, not milliseconds.** Each difficulty's iteration budget is sized to fit the time limit on a
  phone, and the time limit stays as a safety net in the browser.
  - **Why.** The same seed then gives the same game, and `sim` and `balance` give the same results however busy the PC is, for
    example with three sessions at work side by side.
- **Shared tools.**
  - **Hand decomposition**: the fewest plays a hand can be cleared in. It's the core of every climbing-game robot and of Group.
  - **Determinization**: deal the unseen cards at random, consistent with what's been seen (voids shown by not following suit, cards
    played, the kitty, bids). Then try each move over many such deals.
  - **Card memory** per difficulty: Easy forgets, and Hard remembers every card.
- **Difficulty.**
  - **Easy** plays heuristics with noise and mis-steps.
  - **Normal** plays sound heuristics and counts the key cards (2s, jokers, trumps and aces).
  - **Hard** adds determinized search near the end of a hand, when few enough cards are left to search within the time limit.

### Learning, hints and Why? (Part 2, then each game)

- **The lesson engine is generalized from poker.** A lesson is a short async script:
  - set the table and stack the deck;
  - let the robots play their scripted moves;
  - ask for a move;
  - glow cards;
  - have Pip say something.

  Every game's reducer plays the hand as it would anywhere else.
- **Pip never covers cards.** The bubble picks its spot from the free bands the layout reports: never over your hand, the play area or
  a glowing card.
  - On an upright phone it docks to the top band, under the seat plates.
  - It collapses to a small Pip button if there's no room, and a tap opens it.
  - `viewports` checks the bubble against every card's rectangle in every lesson step.
- **Hint** (the ? button, or H) shows the Hard robot's move with a one-line reason, for example "Lead your low clubs: you want the lead
  back when your partner is out".
- **Why?** explains what just happened, from each game's `explain.js`:
  - which play beat which, and why ("a straight flush is a bomb");
  - why a trick went the way it did ("East trumped in: void in hearts");
  - how the score or levels came out.

  In lessons Pip says it out loud. In normal play it's on the result card when Hints are on.
- **The play script finishes every lesson** through the interface (`npm run lessons`) in every game.

### Graphics levels and load (Parts 1, 2 and 10)

- **`quality.js` is poker's**, with its save keys per game. Every level keeps 108 cards in one draw call.
- **What changes for these games.**
  - Trails draw only for cards in motion, so 108 cards cost no more than poker's 52 while they're still.
  - The paced deal and the shows keep poker's per-level effects (bend, edge light, trails, sparks).
- **Before play**, each game loads three, the shared code and its own rules and view in one script. The estimate is 200-220 KB gzip
  (poker's 206 KB less its p3p2 entry and chips, plus the hand and jokers).
- **After the menu**: the robot worker, the lessons, and the bigger extras (Bridge's bidding tables and solver, Solitaire's seed list).
- **The same targets as poker.**
  - About 1 s on desktop broadband.
  - 2 s or less on Fast 4G with the CPU slowed 4×.
  - `loadtime` fails above 4 s, and `check-budget` fails above 260 KB.

### Checks (every part)

These are shared scripts, run from a game's folder, and recordings go to `recordings/<game>/…`.

| Script | Checks |
|---|---|
| `npm test` | Rules (every combination type, comparisons, edge cases), the reducer's invariants (cards conserved, every hand ends), robots never making an illegal move, scoring and levels, `explain` |
| `npm run sim` | Robots against robots headless, thousands of hands: no stuck hands, Hard > Normal > Easy, personalities distinct |
| `npm run balance` | The play strategies against each difficulty, headless, against the game's targets |
| `npm run play -- solid normal 10` | A strategy playing through the real buttons in Chrome, with video, trace and console errors |
| `npm run lessons` | Every lesson finished through the interface |
| `npm run viewports` | Small phone to ultrawide, both orientations, turning the phone mid-hand: canvas fills the screen, buttons on screen, index ≥ 12 px, Pip clear of cards, version tag uncovered |
| `npm run perf` | Frame times in the shuffle, deal and play at each level, CPU slowed 4× and 6×, and SwiftShader; texture memory and draw calls |
| `npm run loadtime` | Time to interactive on laptop, phone and slow phone; fails above 4 s |
| `npm run look` / `reel` | Screenshots and videos per level, for review |

In the waves, game sessions run every check except `perf` and `loadtime`. The merge sessions run those one game at a time, because
Chrome with a slowed CPU, run side by side on one PC, would skew every session's timings.

Each game has the same play strategies:

- **Novice**: plays the first legal move.
- **Solid**: a sensible heuristic of its own, written apart from the robots, so a robot weakness can't hide.
- **Clicker**: random taps and swipes, including illegal selections, to shake out bugs in the interface.
- **Learner**: follows the hints.

## Design: each game

### Crazy Eights (Part 3)

- **The table.** You and 1-4 robots. The stock and the discard pile are in the middle, and the named suit shows large on the pile.
- **Controls.** Tap a card to play it. A playable card lifts a little when hints are on, and Easy dims the unplayable ones. Tap the
  stock to draw. An 8 opens a four-suit picker.
- **The robots** name the suit they hold most of, keep their 8s for when they're stuck, remember which suits each player has drawn
  on, and race a player with one card left. Hard looks ahead over determinized deals.
- **Lessons** (5):
  1. Matching rank or suit.
  2. Eights are wild and name a suit.
  3. Drawing when you're stuck.
  4. Going out and scoring.
  5. Strategy: keep an 8 for when you need it, and change the suit to one your neighbour lacks.

  Plus a lesson on the party cards if they're on.
- **Balance and pace.**
  - At four players, an even share of wins is 25%. Solid should win 35-45% on Easy, 25-32% on Normal and 18-26% on Hard.
  - Novice should win at least 20% on Easy.
  - A hand takes 1-3 minutes, and a match to 100 about 10.

### Big Two (Part 4)

- **The table.** Four seats, each for themselves. Each player's last play lies in front of them. A player down to one card glows
  amber.
- **Controls.**
  - Select, then Play, or Pass.
  - The Play button names the hand ("Flush, ♥ K high").
  - Hint cycles through the plays that beat the table.
  - The 3♦ is pre-selected on the opening lead.
- **The robots.**
  - They decompose the hand into plays and keep control cards (2s, ♠A, top five-card hands) for when they can win the lead back.
  - They lead the weakest five-card hand first, and stop a player on one card by playing their highest single.
  - They count 2s and aces.
  - Hard searches the endgame over determinized deals.
- **Lessons** (7):
  1. Ranks and suits: 2 is high, ♠ is high.
  2. The opening 3♦.
  3. Singles, pairs and triples.
  4. Five-card hands and their order.
  5. Passing, and winning the lead.
  6. Scoring the cards left.
  7. Strategy: plan your hand as plays, save your 2s, and block a player on one card.
- **Balance and pace.** The same win-share targets as Crazy Eights. A hand takes 2-4 minutes. Pagat's penalty scoring shows on the
  sheet.

### Dou Dizhu (Part 7)

- **The table.** Three seats. The landlord's plate wears a hat badge, and the three landlord cards are turned up for all to see.
- **Bidding.** Buttons for 1, 2, 3 and Pass. A robot's bid shows on its plate.
- **Controls.**
  - The climbing controls.
  - Group arranges the hand.
  - A card counter (on by default on Easy and in lessons, as in Chinese apps) shows how many 2s, jokers and aces are still out.
- **The robots.**
  - **Bidding** is scored by how fast the hand clears, plus its control cards: bombs, the rocket, 2s and jokers.
  - **The two peasants work together.** The peasant after the landlord plays to stop the landlord, and the other helps his partner
    out.
  - **Bombs** are held for the moments that win.
  - Hard searches the endgame.
- **Lessons** (8):
  1. Ranks, with the jokers.
  2. Bidding and the landlord.
  3. Singles, pairs, triples and their attachments.
  4. Sequences, pair sequences and airplanes with wings.
  5. Bombs and the rocket.
  6. Doubling, the spring and the anti-spring.
  7. Playing as peasants together.
  8. Playing as the landlord, and counting the 2s and jokers.
- **Balance and pace.**
  - Among the robots, the landlord should win 40-50% of hands.
  - Solid's score should go up on Easy, sit near even on Normal, and go down on Hard.
  - A hand takes 2-4 minutes.

### Guandan (Part 8)

- **The table.** Four seats, with your partner opposite. Each team's level shows on its side of the score badge, and the level being
  played shows large at the start of each hand. The two wild ♥ level cards wear the gold badge.
- **Controls.**
  - The climbing controls, plus Group.
  - **When the selection uses a wild**, the Play button names the result ("Straight flush, 9 high, using ♥7"). If the wild could make
    more than one play, a small chooser asks which.
  - **Tribute** gets its own screen. Your highest card is pre-selected (you can't keep it), you pick the card to return when you
    receive one, and both cards fly across the table.
- **The robots.**
  - They decompose with wilds, and they work with their partner: they don't beat the partner's play unless they need to, and they
    help the partner out.
  - They bomb when an opponent is about to go out, and keep bombs while the partner is winning.
  - They choose tribute returns that hurt least.
  - Hard searches the endgame.
- **Lessons** (9):
  1. Two decks and the level.
  2. Level cards and the wild heart.
  3. Singles to full houses.
  4. Straights, tubes and plates.
  5. Bombs and their order.
  6. Teams and finishing order.
  7. Going up levels.
  8. Tribute.
  9. The A level, and playing for your partner (jiefeng).
- **Balance and pace.**
  - Solid with a robot partner should win 65-80% of matches on Easy, 45-55% on Normal and 30-45% on Hard.
  - A hand takes 5-8 minutes. A full match from 2 to A is long, so it saves and resumes, and a "short match" setting starts both
    teams at 10.

### Solitaire: Klondike (Part 5)

- **The table.** Seven tableau columns, the stock and waste top-left, and four foundations top-right. It's seen almost from above, on
  the carpet inside a closed ring of pillows.
  - **The layout fits portrait phones**: 7 columns at about 50 px on a 390 px screen.
  - **Long columns close up their spacing** so they never run off the screen.
  - The version tag sits bottom-left.
- **Controls.**
  - **Drag and drop.** A card or a run follows the pointer, raised and casting a shadow, and drops onto the nearest legal place.
  - **A tap** sends a card to its best legal place: a foundation first, then a tableau column.
  - **Undo**, with no limit.
  - **Hint** asks the solver for the next move.
  - **Auto-complete** offers itself when every card is face up.
  - **Statistics** per draw mode: games, wins, streaks and best times.
- **A win ends with a flourish**: the foundations rise and cascade, a nod to the classic.
- **The solver**, a depth-first search with move pruning and a transposition table, runs in the worker. It does two jobs:
  - it checks the baked seeds at build time (`tools/bake-seeds.mjs`, run once and committed);
  - it gives hints, with a time limit, falling back to a simple heuristic when time runs out.
- **Lessons** (5):
  1. The layout and the goal.
  2. Building down in alternating colours.
  3. The foundations.
  4. The stock, and draw 3.
  5. Strategy: turn over face-down cards first, save empty columns for kings, and don't rush cards to the foundations.
- **Balance.** There are no opponents to tune. The targets are about the deals:
  - Solid should win most winnable draw-1 deals;
  - Novice should win sometimes;
  - the solver should check every baked seed.

### Bridge and MiniBridge (Part 6)

- **The table.**
  - You're South, with your partner North across.
  - The trick goes to the compass spots, and each side's tricks lie in a row.
  - Dummy lies in suit columns.
  - The contract and the tricks still needed show in the HUD.
- **When you're declarer**, you play dummy's cards too, by tapping them on the table.
- **When your partner declares**, you watch with a "speed up" option. "You declare every contract your side wins" swaps the seats
  so you play the hand instead. It's on by default in lessons.
- **Bidding.**
  - A bidding box: levels 1-7, five strains, Pass, Double and Redouble.
  - The auction so far, as a grid.
  - With hints on, tapping a robot's bid explains what it means.
- **The robots' bidding system is one table of rules** ("Robot Standard"), a compact Standard American:
  - 1-level suit openings with five-card majors, 1NT on 15-17, strong 2♣ and weak twos;
  - raises, new suits and notrump responses;
  - Stayman and Jacoby transfers, and Blackwood;
  - simple overcalls and takeout doubles.

  Each rule holds a condition on points, suit lengths and the auction so far, the bid, and its meaning in plain words. The same table
  does three jobs:
  - the robots choose bids from it;
  - hints explain bids from it;
  - the robots read each other's bids from it, which narrows the deals they imagine for the card play.
- **The robots' card play.**
  - Easy and Normal play by heuristics:
    - second hand low, third hand high, cover an honour with an honour;
    - lead from sequences and fourth best;
    - count winners, draw trumps and take finesses.
  - Hard samples 20-50 deals consistent with the bidding and the cards played. It solves each with a double-dummy solver in
    JavaScript (alpha-beta with a transposition table), and plays the card that wins most often.
  - All within the time limit. Early in a hand, when a full solve is too slow on a phone, Hard samples fewer deals or falls back to
    Normal's play.
- **After each deal**, the same solver shows the par result ("4♠ by South makes 10 tricks double dummy"). That's a good lesson in
  itself, and it runs while you play.
- **Claiming.** As declarer you may claim the rest. The solver checks it against every possible lie of the cards, and a claim that
  doesn't hold is refused with a reason.
- **MiniBridge** is a menu mode and the first lesson track. Points are announced round the table, dummy goes down, the declarer names
  the contract, and the scoring is Pagat's. It's quicker and good fun on its own.
- **Lessons.**
  - **MiniBridge** (7):
    1. Tricks and following suit.
    2. Trumps.
    3. Partners and dummy.
    4. Counting points, and who declares.
    5. Choosing the contract.
    6. Declarer play: count your winners, draw trumps, finesse.
    7. Defence: the opening lead.
  - **Bridge** (7):
    1. Opening the bidding.
    2. Responding.
    3. Finding a fit.
    4. Game and slam.
    5. Stayman and transfers.
    6. Competing.
    7. Chicago scoring and vulnerability.
- **Balance and pace.**
  - Solid with a robot partner should come out ahead on the Chicago sheet against Easy, and about level against Normal.
  - Hard's card play should average within half a trick of double-dummy par over a sim.
  - A deal takes 3-6 minutes, and a MiniBridge deal 3-5.

### Shengji: Tractor (Part 9)

- **The table.** Four seats, partners opposite. The level and the trump suit show large. Captured points show on the defenders'
  tally, with a bar at 80. The kitty lies by the starter.
- **The deal.** The paced deal, with a **Declare** button that lights when you hold a level card, and offers the pair or the jokers
  when you have them. The robots declare by the same rules, and an overruled declaration shows on the table.
- **The kitty.** The starter picks up 8 cards and chooses 8 to bury, with Group suggesting the burial a robot would make.
- **Controls.**
  - The selection picks your play, and the Play button names it ("Tractor, ♠ 7-7-8-8").
  - Cards you can't follow with are dimmed, which matters with pairs and tractors.
  - **A throw is checked when you play it.** If an opponent could beat part of it, the reducer withdraws it as the rules say: the
    smallest beatable part is played instead, and the 10-a-card penalty moves points.
- **The robots.**
  - They feed points to a trick the partner is winning, and hold the jokers and top trumps.
  - They trump in when void, keep pairs for following pairs, and bury points in the kitty only when it's safe.
  - Hard searches over determinized deals late in the hand.
- **Lessons** (9):
  1. Teams and the point cards.
  2. The trump order.
  3. Declaring trumps in the deal.
  4. The kitty.
  5. Following suit.
  6. Pairs and tractors.
  7. Throws.
  8. Scoring and levels.
  9. The kitty bonus on the last trick.
- **Balance and pace.**
  - The same team targets as Guandan.
  - A hand takes 6-10 minutes.
  - A match saves and resumes, and has the same "short match" setting.

## Working in parallel

After the base, each game lives in its own folder, so the games can be built side by side. Each game gets one Claude session, in its
own git worktree and branch. Commits stay local, and nothing is pushed.

**`CLAUDE.md` needs a change first.** Its rule 1 ("Do not commit or push") stops every session from committing, and it outranks what
a session is told in chat. That change is yours to make. Until then, you commit each worktree's work yourself. One possible wording:

> Do not push. In a game worktree, commit to that worktree's branch only, and never merge. Only the session in the main checkout
> merges branches into main, and only when asked.

### Who does what

| Session | Where | Builds | Commits | Merges |
|---|---|---|---|---|
| The base | This checkout, on `main` | Parts 1-3 | You do, or the session if `CLAUDE.md` allows it | - |
| A game | `../card-<id>`, on branch `game/<id>` | Its part | To its own branch | Never |
| A merge | This checkout, on `main` | Merge 1, and Part 10 | The merges | When asked |

Git won't check out `main` in two worktrees at once, so merges can only happen in this checkout.

### Starting a game session

```bash
git worktree add ../card-big-two -b game/big-two
cd ../card-big-two && npm install && claude
```

Then tell the session: "Implement Part 4 (Big Two) of `ai/plan_0.md` in this worktree." Each worktree needs its own `node_modules`,
which takes a few hundred MB.

### The rules for a game session

1. **Work in `games/<id>/`.**
2. **Only add to `shared/`**: new files, new exports, and new options whose defaults keep today's behaviour. Never change what
   existing shared code does. If the game needs that, it works around it inside its own folder and writes the change down as a
   shared request.
3. **Leave alone**:
   - every dependency, so `package-lock.json` never conflicts;
   - the root `README.md`, `THIRD_PARTY_NOTICES.md` and `ai/plan_0.md`.
4. **Commit to `game/<id>` only.** Never push, and never merge.
5. **Write the summary to `ai/next_0/<id>.md`**: what's in, what was measured, what's left, and a "Shared requests" list.
   Screenshots go in `ai/next_0/<id>/`.
6. **Run every check except `perf` and `loadtime`**, which the merge sessions run one game at a time.
7. **If the game can't be finished**, commit what's there, with the summary saying what's left. The merge session doesn't merge an
   unfinished game, and the next session picks up its branch.

### Two waves

- **Wave 1 (Parts 4-6): Big Two, Solitaire, Bridge.** Each is the first game to use a shared piece:
  - Big Two, the climbing engine;
  - Bridge, the trick engine;
  - Solitaire, drag and drop and the top-down camera.

  Their shared requests harden that code.
- **Wave 2 (Parts 7-9): Dou Dizhu, Guandan, Shengji.** They branch from `main` after merge 1 and build on the hardened engines. Dou
  Dizhu and Guandan push the climbing engine with jokers, wild cards and bombs. Shengji extends the trick engine with pairs, tractors
  and throws.
- **All six at once would also work.** It's faster, but two or three sessions would then want the same engine changed in different
  ways, and the merges would be harder.

### A merge

In this checkout, when asked:

1. **Merge each branch** with `git merge --no-ff game/<id>`, in part order. With the add-only rule, conflicts should be rare. In
   `shared/`, they're resolved by keeping both additions.
2. **Apply the shared requests** from each `ai/next_0/<id>.md`, and remove the workarounds they replace.
3. **Run `npm test` and `npm run build` at the root.** They cover every game, so a shared change that breaks another game shows up
   here.
4. **Run `perf` and `loadtime`** in each game, one at a time.
5. **Commit**, and remove the merged worktrees (`git worktree remove ../card-<id>`).

### What the base sets up for this

- **All seven game folders as stubs** (Part 1), so the workspace list and `package-lock.json` are final before any branch starts.
- **Every dependency any game needs** (Part 2).
- **A dev server port per game** in `makeConfig` (Part 1).
- **Recordings in this checkout's `recordings/`**, from any worktree (Part 1).
- **`shared/API.md`** (Part 2): the interfaces every game session reads first.
- **Robot search budgets in iterations** (Part 2), so `sim` and `balance` don't depend on how busy the PC is.

## Parts

Every part ends with something that builds, passes its checks and passes `wrangler deploy --dry-run`.

### The base: one session, in this checkout

#### Part 1: The workspace and the shell

- The npm workspace, `shared/vite.js` with a dev port per game, and the shared loading-screen template. Also the per-game
  `wrangler.jsonc` and `_headers`.
- `deploy-all.mjs`, the predeploy warning and the single-file build.
- Poker's shell ported into `shared/`: menu, pause, settings, the links, the version, quality levels, the render loop, carpet,
  pillows, cards (52 for now), sounds and saves.
- The budget, dist and load-time checks, run per game. Recordings go to this checkout's `recordings/<id>/`.
- **All seven game folders, as stubs**: `package.json`, `vite.config.js` and an `index.html` showing the carpet. That fixes the
  workspace list and `package-lock.json` before any branch starts. A stub has no `wrangler.jsonc`, so deploys skip it.
- `games/crazy-eights` with its `wrangler.jsonc`, showing the carpet and a squared deck.

**Done when**:

- `npm run build` and `npm run deploy -- --dry-run` work both from the root and from `games/crazy-eights`;
- `v.abcd` shows;
- the single file opens from disk;
- the measured bundle confirms or corrects the 200-220 KB estimate.

#### Part 2: Pieces for every card game

- Card ids with jokers and two decks, an atlas of 54 faces and 2 backs, the joker art, and the shader's marks.
- The deck view at 108, the shuffle shows at any count, the spray and paced deals.
- The hand with its three layouts, selection, sorting and keyboard.
- **Drag and drop**: a card or a run follows the pointer, raised and casting a shadow, and drops onto the nearest legal place. It's
  used by Solitaire and by moving cards in your hand.
- **The near-top-down camera** for Solitaire.
- Seats for 1-5, the pile, the trick, the discard, dummy, the result card and the score sheet.
- The rules kit: deck, climbing, tricks, match and combination search.
- The robot worker host, decomposition, determinization, and search budgets counted in iterations.
- The lesson engine and Pip's placement, Hint and Why?, and `window.__game`.
- The generalized play harness.
- A dev-only sandbox (`?sandbox`) that deals any hand size from one or two decks.
- **Every dependency any game will need**, installed, so `package-lock.json` is final.
- **`shared/API.md`**, with a short example of each interface the game sessions build on:
  - the rules shape and the climbing and trick engines;
  - the hand, seats and play areas;
  - the robot host and the lesson engine;
  - the test hook and the play harness.

**Done when** the sandbox's 27-card and 33-card hands pass `viewports` at every profile, in every layout Auto picks, turning the phone
mid-hand. And when `perf` with all 108 cards moving holds poker's frame rates at each level.

#### Part 3: Crazy Eights

Rules, robots, lessons, Why?, the strategies, balance and the checks.

**Done when**:

- a match plays through by hand and by `npm run play`;
- `npm run lessons` finishes every lesson;
- balance is inside its targets;
- `viewports`, `perf` and `loadtime` pass.

In the waves, the same holds for every game part, except that `perf` and `loadtime` move to the merge.

Then the base is committed, and wave 1 branches from that commit.

### Wave 1: three sessions, one worktree each

#### Part 4: Big Two

The climbing engine in full: the Play button's labels, Hint cycling, and the five-card hand comparisons.

#### Part 5: Solitaire

The top-down layout, tap-to-move, undo, the solver, the baked seeds and auto-complete.

#### Part 6: Bridge and MiniBridge

The trick engine in full, the bidding box, Robot Standard, the double-dummy solver, claims, Chicago scoring, MiniBridge and both
lesson tracks.

### Merge 1, in this checkout

- Merge Parts 4-6 as described in "A merge".
- Apply their shared requests.
- Run every game's checks, with `perf` and `loadtime` one game at a time.
- Commit. Wave 2 branches from that commit.

### Wave 2: three sessions, one worktree each

#### Part 7: Dou Dizhu

Bidding, jokers, three seats, Group and the card counter.

#### Part 8: Guandan

Two decks, wild cards and the chooser, bombs, tribute, levels, partners, and a match that saves and resumes.

#### Part 9: Shengji

The paced deal and declaring, the kitty, pairs, tractors and throws, points and levels.

### Part 10: The final merge, in this checkout

- Merge Parts 7-9 and apply their shared requests, as in merge 1.
- `npm run build` and `npm test` across all seven games, and `npm run deploy -- --dry-run` for all.
- `perf` and `loadtime` in each game, one at a time, with recordings for review.
- Tuning against what they find.
- The README for the set and `THIRD_PARTY_NOTICES.md`.
- Then `ai/next_0.md`, drawn from the seven summaries in `ai/next_0/`.

## Not verified

- **Real weak hardware.** An Intel UHD 620 laptop, a Mali-G52 phone or an older iPhone can only be stood in for here, by CPU throttling
  and SwiftShader.
- **iOS Safari**: its zoom gestures, swiping across cards in a hand, and `file://` for the single file.
- **Whether `github.com/doublependu/card` is public.** The fork links depend on it.
- **Whether the seven Worker names are free in your Cloudflare account.**
- **Which house rules your players expect.** The Chinese games have strong regional variants, especially Guandan's level jumps and
  tribute, and Dou Dizhu's bidding. The defaults follow Pagat.
- **Every size, time and frame rate in this plan is an estimate** until Part 1 measures the real bundle and Part 2 the 108-card deck.
- **A double-dummy solver in JavaScript on a phone.** Its speed decides how much of Hard's bridge play can search (Risk 4).
- **Vite and the single-file plugin in an npm workspace**, with a robot worker inlined into each game's single file. Poker does it
  in one package; Part 1 confirms it here.

## Risks

1. **Scope.** Seven games, each with rules, robots, lessons and checks.
   - **Mitigation.** The shared pieces carry most of the work, and after the base the games are built three at a time (Decision 5).
     An unfinished game isn't merged.
   - Expect nine sessions in all: the base, six games and two merges.
2. **Big hands on small phones.** A 27- to 33-card hand on a 360 px screen is the hardest layout here.
   - Part 2 tests it with the sandbox before any game depends on it. Columns are the fallback that real Chinese apps use.
   - If no layout meets 12 px indices and 28 px strips, the hand scrolls sideways as a last resort, rather than shrinking.
3. **Robots in deep games.** Bridge bidding and Shengji play are deep. The robots are meant to be fair and fun for learners, and Hard a
   good challenge for a club player, not an expert. The sims and play scripts keep the difficulty spread honest, and expect a round of
   tuning with your feedback.
4. **Bridge's solver may be slow on phones.** Hard then searches only late in the hand. Normal's heuristics are the floor, and they're
   respectable.
5. **A change in `shared/` reaches every game.** The root `npm test` and `npm run build` run every game's tests and budget, so a change
   that breaks one game fails at once. In the waves, game sessions only add to `shared/`, and each merge runs every game's checks
   before it's committed.
6. **Merges in `shared/`.** Sessions that keep to the add-only rule rarely conflict, but a session might not, or a workaround might
   grow into a second copy of a shared piece.
   - The merge reads each branch's `shared/` diff and its shared requests before merging.
   - Wave 1 has one session per engine, so no two sessions in it work on the same engine.
7. **Rule disputes.** House rules are settings, with tests, and lessons teach the defaults. A player who expects another variant can
   switch it.
8. **Two backs and 108 cards on Low.** Texture memory is sized from the screen and measured per level. If it's too much, Low uses one
   back colour and smaller face layers.
9. **Taste.** The jokers, the pillow palettes and the hand's feel will want a round of your feedback, as poker's look did.

## Files

```
package.json                  workspaces; build, test and deploy for every game; the dev tools
README.md                     the set: what each game is, how to run, test and deploy one or all
THIRD_PARTY_NOTICES.md        three (MIT), the OFL font
.gitignore                    + recordings/, .wrangler/, dist-single/
shared/
  package.json                @card/shared; three 0.187.0
  vite.js                     makeConfig(): version tag, loading-screen template, single file, code splitting, _headers,
                              dev port
  API.md                      the interfaces game sessions build on, with examples
  loading.html                the loading screen template: links, progress, version
  src/
    boot.js                   probe, font, loading → menu (from poker's main.js)
    quality.js                levels and Auto (from poker), keys per game
    save.js                   versioned saves, keys per game
    render/                   stage, camera fit (per-game pitch), lights, anim, view-control (zoom)
    cards/                    ids, geometry, material, atlas (54 faces, 2 backs), faces (+ jokers), deck-view (≤ 108),
                              choreo, shuffle (any count), deal (spray, paced), trails, sparks
    table/                    carpet, pillows (palettes, 1-5 seats), blobs, seats, pile, trick, discard, dummy
    hand/                     hand.js (arc, rows, columns; select, swipe, sort, group, keyboard), pick.js (screen-space hits)
    rules/                    deck.js, climbing.js, tricks.js, match.js, combos.js (search with wilds)
    bots/                     worker host, robots (the six), decompose.js, determinize.js, pacing
    tutorial/                 engine (stacked decks, scripts), coach (Pip, placed clear of cards), hints, why
    ui/                       dom, shell (menu, pause, settings, rules page, stats), action bar, result card, score sheet,
                              labels, style.css
    audio/                    synthesized sounds (from poker)
    fonts/                    the Overpass subset (from poker)
  tools/
    predeploy.mjs, deploy-all.mjs, check-budget.mjs, check-dist.mjs, loadtime.mjs, perf.mjs
    play/                     lib.mjs (harness), run.mjs, balance.mjs, lessons.mjs, viewports.mjs, look.mjs, reel.mjs, sandbox
  tests/                      deck, combos, climbing, tricks, hand layout, quality
games/
  crazy-eights/ big-two/ doudizhu/ guandan/ solitaire/ bridge/ shengji/
    package.json              dev, build, test, deploy, sim, balance, play, lessons, viewports, perf, loadtime, look, reel
    wrangler.jsonc            name: "<id>", "preview_urls": false, assets from ./dist (stubs have none)
    vite.config.js            makeConfig({ id, title, accent, port })
    index.html                title and description; the loading screen comes from the shared template
    public/favicon.svg
    src/
      main.js                 registers the game: rules, view, robots, lessons, settings, strings
      rules/                  the game's pure rules: classifier, comparator or follow rule, reducer, scoring
      view.js                 the game's table layout and HUD extras
      bots/                   the game's decisions (bridge: robot-standard.js, dds.js)
      lessons.js              the lesson scripts
      explain.js              Why?
      strings.js              every string the game shows
    tests/
    tools/strategies.mjs      novice, solid, clicker, learner
    README.md                 the game, its rules and settings, and how to fork it
  solitaire/tools/bake-seeds.mjs   the winnable seeds, checked by the solver
ai/next_0/<id>.md             each game session's summary and shared requests (screenshots in ai/next_0/<id>/)
ai/next_0.md                  written by the final merge
recordings/<id>/              git-ignored; written here from every worktree
```
