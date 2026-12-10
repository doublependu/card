# Plan 1: Analytics, poker's updates, rooms, Tractor's names and three new games

This plan answers `ai/prompt_1.md` and follows the Spec in `CLAUDE.md`.

Nothing is implemented yet. This file is the only change to the repo.

## Where things stand

- **Plan 0 is built and live.** All seven games answer at `ca0` to `ca6.maize.live`, and each shows `v.b695` (checked 2026-12-10).
  `ai/next_0.md` has the numbers:
  - 263 tests;
  - 205-223 KB gzip before play, against a 260 KB budget;
  - interactive in about 1.2 s on the Spec's slow phone.
- **The analytics script is refused.** I checked the live sites for this plan.
  - **Cloudflare Web Analytics is on for the whole `maize.live` zone.** Cloudflare adds the same beacon, with the same token, before
    `</body>` on `ca0`, `ca1`, `ca6` and `maize.live` itself:
    `<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/v…" integrity="…" data-cf-beacon='{…"spa":2}'>`.
  - **Every game's CSP blocks it.** The CSP comes from `headersFor()` in `shared/vite.js`. It allows only `script-src 'self'
    'unsafe-inline'` and `connect-src 'self'`, so the browser refuses the script. That refusal is the console error you were told
    about.
- **A second problem turned up while checking: the offline download has the beacon in it too.**
  - The link is `./crazy-eights.html`. Workers assets answer it with a 307 to `/crazy-eights`, because the default `html_handling`
    (`auto-trailing-slash`) drops the `.html`.
  - `/crazy-eights` then serves the single file, with the beacon added. Its header is `max-age=0, must-revalidate`, not a day's
    cache, because the `_headers` rule for `/crazy-eights.html` only matches the redirect.
  - So the "offline" file a player saves carries a script tag that calls Cloudflare. `check-dist` can't see this, because it checks
    the build, not what's served.
  - The file is 762 KB, or 217 KB with brotli.
- **Poker has gained three commits since plan 0 ported it.** Plan 0 took poker at `1888be1` ("itr 1, take 3"). Poker is now at
  `843ec85`, after "prompt 2", "plan 2", "itr 2" and "table to player". From poker's `ai/next_2.md`:
  - **Shuffle shows in which no card passes through another.** `tests/crossings.mjs` checks every frame of every show and of the
    deal. Poker's air riffle had 9,229 cuts before and 0 after, and its helix 29,491 before and 0 after.
  - **How the shows avoid crossings.**
    - Cards lying flat keep one order wherever they overlap: the `Layers` helper in `choreo.js`.
    - A stream of cards keeps a card's thickness between each card and the next.
    - A packet moves as one rigid block.
    - Fins turning about one axis meet only on that axis.
  - **What changed in the shows.**
    - The helix is now a book of fins.
    - The new pack turns over as one block and shears into a ribbon.
    - The strip-and-spring cards rise into a pile held up in the air.
    - The riffle pushes its halves together before it bridges them.
  - **The deal.**
    - A card leaving the deck stays no lower than the top of the deck.
    - Every spin is a whole number of turns.
    - New helpers: `turnBlock`, `spreadFlat` and `takeUp`.
  - **Pip.**
    - He takes the spot that covers the fewest cards.
    - A compact bubble shows two lines, with More to open the rest.
    - A **–** shrinks the bubble to a tab.
    - He moves again whenever the table shows something new.
    - His buttons go once pressed.
    - **‹ and ›** page back and forward through the last 200 things he said.
  - **Low.** The blob shadows now draw after the carpet and before the cards. Before, every card lying on the carpet looked grey.
  - **Skipping.** `skipped(group)` lets a skipped show go straight to its end.
  - **The lessons check** now presses only a step it has measured. It saves a screenshot of any covered card, and it checks
    Previous.
  - **Rooms.** These parts matter for plan 1's multiplayer:
    - a status line ("Bo to act · 14 s");
    - catching up from the state after a page has been in the background;
    - channel names that must match `[A-Za-z0-9_.:$-]{1,32}` (a channel called `hole?` broke every room), now checked by a source
      test;
    - who deals: the table screen, else whoever pressed Deal from my page, else the player who opened the room, else anyone;
    - a table screen can now take a seat later;
    - `npm run mp`, the room check, on a local Docker p3p2 0.2.0.
  - **Poker's bundle** grew from 206.3 to 212.6 KB.
- **What card has of these today.**
  - **Its `shuffle.js` (528 lines) is plan 0's generalised port.** It handles any count from 5 to 108 cards, and gathers two packs
    into two halves.
    - Its helix "braids" the two packs. Plan 2 found exactly that kind of motion cutting cards in poker.
    - None of poker's no-crossing work is in it, and nothing checks for crossings.
  - **Its `blobs.js` still has poker's old transparent material.** Cards on Low will have the same grey.
  - **Its `coach.js` (181 lines) keeps Pip away from the hand,** the play area and the plates, using rectangles the game reports.
    When no spot is clear, the bubble shrinks to a Pip button, which hides his words. There is no Previous.
  - **Pip's position is checked only by `viewports`,** and only against the cards in your hand, at the moments it samples. Nothing
    checks him against cards on the table, or at every step of a lesson.
- **p3p2 is at 0.2.0.** `@p3p2/client` loads under 2 KB on every visit, and its room client and panel (under 15 KB) load only when a
  room opens. A card room needs these parts:
  - **The log**: ops in one order for everybody. It's kept, the host can snapshot it, and it's capped at 1 MB.
  - **`sendEach`**: one message carrying a separate part for each member, for sealed hands.
  - **Room and player values**: `offer` for a race's deal, `retain: 'player'` for what stays with a player.
  - **The host**, the members' states (here, away, lost) and the server's clock, `room.now()`.
  - **Limits**: 64 KB a frame.
  - **The hub**: `hub.p3p2.me` gives one room, for up to 5 people, for at most an hour. Its Turnstile check stops scripts, so poker
    tested on a local Docker server.
- **Tractor's names are all names for this game.**
  - **Pagat:** "This game is known in Chinese as tuo la ji (拖拉机) ('tractor') or bashi fen (八十分) ('80 points')". Sheng Ji (升级)
    is the name for "all these games".
  - **Wikipedia:** Sheng ji is "a family". Its two-deck names include bāshí fēn 八十分 and tuō lā jī 拖拉机, and its one-deck names
    are dǎ bǎi fēn 打百分 and sìshí fēn 四十分.
  - **So you're right.** Tuolaji, Shengji and 80 points all name our two-deck game. Strictly, Shengji is also the family's name.
  - **Today the game is called Tractor.** Its loading line says "Shengji 升级", and its rules page and description say "Tractor
    (Shengji, 升级)".
- **The new games' rules.**
  - I read Pagat's Go Fish (`quartet/gofish.html`) and Blackjack (`banking/blackjack.html`) for this plan.
  - Pagat's Spider page (`patience/spider.html`) returns 404. Spider therefore follows the standard rules, as Microsoft's Spider
    Solitaire plays them.

## Prompt items

| Prompt item | How | Part |
|---|---|---|
| The CSP refuses Cloudflare's analytics script; allow it | The CSP allows the beacon's script and its reporting address. The offline file is served so that Cloudflare adds nothing to it, and a live check runs after deploy (Decision 1) | 1 |
| Poker's updates: better shuffles | Poker's no-crossing rules applied to card's shows for any count and two packs, with poker's checker run every frame. The same rules apply to the deal and the gather. Poker's Low shadow fix too | 1 |
| Poker's updates: a Previous button in Pip's words | ‹ and › in Pip's bubble page through what he said. Poker's compact bubble and placement come too, and the lessons check measures every step | 1 |
| Poker's updates: "etc" | Skipped shows end at once. Then, for rooms, poker's status line, catch-up, who deals, the table screen, the sealing and commitments, the channel-name test and the room check | 1, 2 |
| Multiplayer with p3p2 | Rooms in all ten games. One page deals and referees; each hand is sealed to its player and checked at the end. Robots fill empty seats and stand in for players who are away (Decision 3) | 2, 4-8 |
| Solitaire and Spider: a race on the same hand, not started together | A room race: the same deal for everybody, a clock per player on the server's time, and every result replayed and checked. Ranked by time or score (Decision 4) | 3, 6 |
| Alternative names for Tractor: tuolaji, shengji, 80 points | On the loading screen, the rules page, the page's description, the README and Pip's welcome (Decision 5) | 1 |
| New games: Blackjack, Go Fish, Spider | Three new folders, each with its own Worker and domain (`ca7`-`ca9`), with lessons, robots, the checks and rooms | 4-6 |
| Spec: interactive in 2-3 s, 4 s at most | The p3p2 entry (under 2 KB) loads first and everything for rooms loads later. Every game stays under the 260 KB budget, and `loadtime` runs in all ten | 9 |
| Spec: iGPU PCs and entry-level phones | The new shows keep Low's cheap paths. `perf` runs in all ten, and Spider's 10 columns are checked on the small phone | 1, 6, 9 |

## Decisions

Tell me if you want any of these changed. Decisions 3, 4, 7 and 8 are the ones I most want you to confirm.

1. **Allow the beacon, and keep it out of the offline file.**
   - **The CSP for every game becomes:**
     `script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com`.
     - With automatic setup, the beacon reports to `/cdn-cgi/rum` on the game's own address, which `'self'` covers.
     - `cloudflareinsights.com` covers a manual setup.
     - From Part 2 on, `connect-src` becomes `'self' https: wss:` as in poker. A p3p2 server can be anyone's, at any address, and
       that also covers the beacon.
   - **The offline file gets `Cache-Control: public, max-age=86400, no-transform`** at the address it's actually served from
     (`/<id>`), as well as at `/<id>.html`. Cloudflare's docs say it adds no beacon to a response marked `public, no-transform`.
     - The link names the file (`download="<id>.html"`). After the redirect the address no longer ends in `.html`, so the saved
       name shouldn't depend on how each browser names a redirected download.
   - **The cost, as I read Cloudflare's docs:** a `no-transform` response isn't compressed either. The download would be about
     0.76 MB rather than 0.22 MB. It's a download, not the first load, so the Spec isn't touched.
   - **The alternative** is a Web Analytics rule in your dashboard that leaves out the `/<id>` paths. That keeps compression, but it
     lives outside the repo, and nothing here can check it. Say if you'd rather have that.
2. **Poker's updates come as ideas, applied to card's code, not as copied files.** Card's shows already differ from poker's: any count,
   two packs, and a different deck spot per game. Each show is rewritten here to poker's rules, and poker's checker is ported.
   - **Two packs stay visible.** The riffle still interleaves the green backs with the red, and the helix's fins alternate packs
     around the axis. The braid goes, because that's the motion that cuts cards.
   - **Poker's own code doesn't change.**
3. **Rooms in all ten games, with the dealing page as referee.**
   - **Why a referee.** In poker every page checks every op with public information alone. Card games can't do that: whether a move
     is legal, or what it does, often depends on cards nobody else can see.
     - Did you follow suit?
     - Does Shengji's throw fail?
     - Has Rivet any 7s?
     - Which card comes off the stock?
   - **So one page deals and rules on every move,** using the game's own pure reducer over the full state.
     - The dealing page is chosen as in poker: a table screen if there is one, else whoever pressed **Deal from my page**, else
       whoever opened the room, else anyone here.
     - Every other page holds only what its seat may see.
   - **The check against cheating.** The dealer commits to every card with a hash before the deal, as poker does. At the end of
     each hand it opens every card. Every page then replays the whole hand through the same reducer, with every card known, and
     checks it gets the same result.
     - So a dealing page can't change a card after the deal, rule wrongly, or let a revoke through, without every page seeing it.
     - What it can do, as in poker, is look at the deck through developer tools. A table screen is the answer when that matters.
4. **Solitaire and Spider rooms are races on one deal.**
   - Everybody plays the same deal, starting whenever they like.
   - **The time is the server's.** It runs from your Start to your finish, so a page can't claim a faster time. It doesn't stop
     for a pause, because it's a race.
   - **The results board** lists wins by time, then everyone else by score. The room's opener can rank by score instead.
   - **Each result carries its moves,** and every page replays them on the deal and drops a result that doesn't add up.
5. **Tractor keeps its English title, and shows its other names everywhere it's introduced:**
   "Tuolaji 拖拉机 · Shengji 升级 · 80 Points 八十分".
   - **The rules page explains them:** 拖拉机 and 八十分 name this game, and 升级 ("level up") also names the whole family of games
     like it.
   - **Left out:** Wikipedia's other two-deck names (双扣, 双升). 双扣 is better known as a different climbing game.
   - **Maize.Live's listing** is outside this repo. Change it there if you want the names to show up in its search.
6. **The new games' Workers, domains and dev ports.**

   | Game | Folder and Worker | Domain | Port |
   |---|---|---|---|
   | Blackjack | `blackjack` | `ca7.maize.live` | 5208 |
   | Go Fish | `go-fish` | `ca8.maize.live` | 5209 |
   | Spider | `spider` | `ca9.maize.live` | 5210 |

   `wrangler.jsonc` follows the others: a Custom Domain, with `"workers_dev": false` and `"preview_urls": false`.
7. **Blackjack scores points, not money (plan 0's Decision 8).**
   - **A hand is worth 1 point.**
     - A win scores +1 and a blackjack +1½.
     - A double makes it 2.
     - Each split hand counts on its own.
     - Insurance costs ½.
   - **There's no bankroll, no stake to choose and no chips.** The score is a running total in Stats.
   - **The default rules.**
     - Two decks in a shoe.
     - The dealer stands on soft 17 and peeks for blackjack.
     - Blackjack pays 3:2.
     - You may double on any first two cards, and after a split.
     - You may split to 4 hands. Split aces get one card each.
     - Insurance is offered. Surrender isn't.
   - **Settings:** one deck, the dealer hits soft 17, late surrender, and the European no-hole-card game.
   - **Why not a 6-deck shoe.** The deck view holds 108 cards in one draw call, and Low depends on that. Double-deck blackjack is a real
     casino game, and its basic strategy differs from 6 decks' only at the edges.
   - Say if you'd like a 1-5 point stake for practising a count. It's a small addition.
8. **Go Fish plays until all 13 books are made (my pick).**
   - **Pagat's main text** ends the game as soon as one player has no cards or the stock runs out. With a young player that often
     ends it after a few turns, with most books still unmade.
   - **Pagat lists playing on as a variant.** A player with no cards draws one on their turn, while the stock lasts.
   - **The rest is Pagat's.** Ask a player for a rank you hold. Go again when you're given cards, or when you fish the rank you asked
     for. A book goes down as soon as you have all four. Most books wins.
   - **Settings:** Pagat's quick ending, and whether the turn passes to the left or to the player who said "Go fish".
9. **Spider starts at one suit, and 2 and 4 suits are on the menu**, as Solitaire's draw 1 and 3 are.
   - **The rules.**
     - You can't deal from the stock while a column is empty.
     - The score is Microsoft's: 500, less 1 a move, plus 100 for each run of K to A.
     - Deals are random by default, as in Microsoft's game.
   - **Winnable deals** are a setting for 1 and 2 suits, from seeds the solver finished at build time. Checking 4-suit deals takes
     too long, so 4 suits are always random.
   - **A card's face comes from the game, not from its id.** One-suit Spider has eight A♠s, and an id only allows two. The deck view
     already shows any face on any card (`setFace`), so ids 0-103 are simply the 104 physical cards.
10. **The build order follows plan 0's: shared work first, then games side by side.**
    - **Parts 1-3** run one at a time in this checkout:
      - Part 1: the fixes and poker's updates;
      - Part 2: rooms, with Crazy Eights as the worked example;
      - Part 3: the shared patience pieces and the race, with Solitaire.
    - **Wave 1** builds the three new games side by side (Parts 4-6).
    - **Wave 2** adds rooms to the other five games: one session for the three climbing games and one for the two trick games
      (Parts 7-8).
    - **Part 9** is the final merge.
    - **Why this order.** Go Fish and Blackjack are new, so they're built with rooms from the start, and they harden the room layer
      before wave 2 fits it to the older games.
11. **Deploys stay yours,** as in plan 0. I stop at `npm run deploy -- --dry-run`.
    - `npm run live` (Part 1) checks the live sites after you deploy, read-only.
    - Before you deploy the new games, check that `ca7`-`ca9` have no DNS records and that the three Worker names are free.

## Design: the analytics fix (Part 1)

- **`headersFor(id)`** writes the new CSP (Decision 1) and the two rules for the single file.
  - `/<id>` and `/<id>.html` get `Cache-Control: public, max-age=86400, no-transform`.
  - `/` and `/index.html` keep `max-age=0, must-revalidate`, and Cloudflare goes on adding the beacon there.
- **The loading template's link** becomes `<a href="./%SINGLE_NAME%" download="%SINGLE_NAME%" data-download>`.
- **A test for `headersFor`** (`shared/tests/headers.test.mjs`) checks that:
  - `script-src` allows `https://static.cloudflareinsights.com`;
  - `connect-src` allows `'self'`;
  - both single-file rules carry `no-transform`.
- **`npm run live`** (`shared/tools/live.mjs`, at the root) checks each deployed game. It only reads.
  1. It fetches `/` and the download link with a browser's headers.
  2. Every script the served page loads from elsewhere must be allowed by its CSP.
  3. The single file must come back with no script from elsewhere, and with a day's cache.
  4. Chrome then opens each live page and counts `securitypolicyviolation` events and console errors. It expects none.
- **Run it after you deploy.** Part 1 can't verify the live fix before then (see "Not verified").

## Design: poker's updates (Part 1)

### The shuffle shows

- **The rules, from poker.**
  - Two cards never share space.
  - A card that overlaps another stays on its own side of it until the two no longer overlap.
  - A card turns over only where it has room.
- **Card's five shows, rewritten to keep those rules at any count:**
  - **Gather.** Cards that lie on others go last. Two packs still go to their own halves of the deck.
  - **Air riffle.** The halves rise clear of each other and tilt. Cards drop from the bottom of each half onto the pile, in one stream.
    The halves are pushed together, bridged, and turned lengthwise.
    - In the Charlier cut, the top packet closes before the bottom one swings over it, as a block.
    - With 108 cards, the green and red packs still interleave visibly.
  - **Wash.** The same paths as now, with their heights from `Layers`.
  - **Strip and spring.** Each packet rises above the other pile before it moves over it. The spring rises into a pile held 4.5 cm up.
  - **Helix.** The pack stands on its edge, curls into fins around one axis, opens, spins once and closes. With two packs, the fins
    alternate green and red, which replaces the braid.
  - **New pack.** It turns over as a block, shears into a ribbon (two ribbons for two packs), turns face down in a wave, and is swept
    up.
  - **Quick and Off** keep their lengths: about 1.2 s, and 1.3 s for 108 cards.
- **`choreo.js`** gains poker's `Layers` and `footprintsOverlap`. `anim.js` gains `skipped(group)`, so a skipped show goes straight
  to the squared deck.
- **The checker:** poker's `tests/crossings.mjs`, ported to `shared/tests/crossings.mjs`. It runs on a stand-in deck in Node and
  fails on any cut, any card passing through another, or any two parallel cards closer than 90% of a card's thickness.
  `shared/tests/shuffle.test.mjs` runs it:
  - every show at 52, 54 and 108 cards, at High and Low, with and without the stage;
  - from a squared deck, and from a table at the end of a hand (cards in a hand, fans, piles, a trick);
  - with two seeds;
  - Quick and Off with three seeds each;
  - every show skipped at four moments.

### The deal and the table's moves

- **`deck.move(…, { leave })`**: a card leaving the deck or the stock stays no lower than its top until it's clear. Every spin is a
  whole number of turns.
- **The spray and the paced deal** use `leave`. `shared/tests/deal.test.mjs` runs both, for 2-5 seats and 52, 54 and 108 cards,
  through the checker.
- **Plays, tricks and the pile, checked by the same tests:**
  - cards played to the pile or the trick fly above what's already there;
  - a trick slides to its winner as one block;
  - a new lead's clear-away takes the top card first.
- **Not checked here:** cards in your hand overlap by design, and Solitaire's drag lifts its run clear by itself. The tests don't
  cover either.

### Low's shadows

- **Poker's fix:** the blobs are blended, but drawn with the opaque things, after the carpet (render order −2 on Low) and before the
  cards. A card lying on the carpet then no longer wears its own blob.
- **`look -- phone low`** in each game, before and after, shows the difference.

### Pip

- **His rule stays card's: never over a card.** The spot is now scored the way poker scores it.
  - The bubble takes the spot that covers the fewest cards. Your hand, the play area, dummy, piles and glowing cards each count.
  - Plates count a little against a spot. The action bar may never be covered.
- **If every spot covers a card,** the bubble goes **compact**: the first two lines, More in its header, and its buttons. It shrinks
  to the Pip button only when even compact covers a card. Today it shrinks straight away, which hides his words.
- **He moves again when the table changes:** on a resize, on a camera move, when the table shows something new (a `cardsChanged`
  signal from the table when a deal, a play or a turn-over ends), and every 700 ms.
- **His buttons go once pressed.** His words stay while the lesson moves on.
- **Previous.**
  - **‹ and ›** in the bubble page through the last 200 things Pip said in this lesson.
  - **A picture comes back as it was** (a combination, a hand chart). A quiz shows its right answer and yours.
  - **The table isn't rewound.**
  - **The keyboard.** ← → page Pip only while the lesson is waiting on his Next. Otherwise they keep moving the cursor through your
    hand, as now.
- **The ? hint** keeps its corner button.

### The lessons check

- **What it checks, at every Pip step, in every game:**
  - the bubble against every card on screen: your hand, plus the table's cards (`tableRect`);
  - the bubble against the action bar.
- **How it presses.** It reads Pip's words and buttons together, and presses only a step it has measured.
- **What it saves:** a screenshot of any covered card, with the card's kind and its box.
- **Previous** is checked in each game's first lesson: page back to a given bubble, then forward again.
- **Where it runs:** laptop, phone, small phone (360 × 640), phone on its side, and tablet.

## Design: rooms (Part 2, then every game)

### What a room is here

- **What players get.**
  - Each player plays on their own phone, tablet or computer, in a p3p2 room that the server's owner made for that game's address.
  - Robots fill the empty seats if the room wants them.
  - A table screen (a TV or laptop) can deal, and show the table without sitting down.
- **The offline game doesn't change.** Play alone, Learn, the single file and every check work as now. Rooms are a new menu item,
  **Play with friends**, and a section in the pause screen.
- **The shared code goes in `shared/src/net/`**, each game adds a small `src/room.js`, and Crazy Eights is the worked example.

### Who deals, and who rules

- **The dealing page is chosen as in poker:** the table screen, else whoever pressed Deal from my page, else the p3p2 host (usually
  whoever opened the room), else anyone here. It changes only between hands.
- **What the dealing page does.**
  - **It shuffles with `cryptoRng` and logs a commitment for each card.** Each commitment is a salted SHA-256 hash: 52, 54, 104 or
    108 of them, from poker's `commit.js`.
  - **It deals.** Each player's cards are sealed to that player alone (ECDH + AES-GCM, from poker's `seal.js`) and sent with
    `sendEach`.
  - **It rules on each move** with the game's reducer over the full state.
  - **It runs the robots** in its worker, which sees only each robot's view, as offline.
  - **At the end of the hand it opens every card.**
- **The log holds:**
  - the seats and the room's settings;
  - each player's moves;
  - each ruling's public part: who did what, and the cards it showed, with their salts;
  - the score sheet.

  **After every hand**, the host snapshots the match so that the log stays well under its 1 MB cap. A long Guandan or Shengji match
  can then go on in the same room another day, on a server that keeps rooms.
- **A move takes two hops,** player → server → dealing page → server → everyone. That's about two round trips, around 0.1-0.3 s,
  which is fine for cards. Your own page shows your play at once, and corrects itself if the ruling differs (a failed throw, say).

### What each page holds

- **Today's controllers draw from the full state.** On a page that isn't dealing, that would leak other players' cards. Rewriting
  every game's drawing around `view()` would be a large change.
- **So each page holds a masked state instead:** the same shape as the full state, with every card it can't see replaced by a
  stand-in.
  - **A stand-in is a real card id** that this page hasn't seen yet, from the same pack, so the back colour is right in two-deck
    games. It stays the same for the whole hand.
  - **When a card shows** (played, turned up, handed over), the dealing page names it. The page's table swaps the two instances,
    which can't be seen, since both are face down at that moment. The card then flies face up as usual.
  - **So the table and most of each controller don't change.** They know cards by id, as now.
- **The dealing page sends each seat its update after every ruling:** its events and the change to its masked state, as a structural
  diff. Each member's part is sealed for it, and they all go in one `sendEach`. An update is usually well under 1 KB.
- **The full masked state** is sent when a page joins, reloads or falls behind. That's an estimated 5-15 KB for 108 cards, well
  under the 64 KB frame limit.
- **Each game writes two functions:** `mask(state, seat, alias)` and `maskEvents(events, seat, alias)`. They use a shared helper,
  and two shared property tests check them over thousands of sim states:
  - **Nothing leaks.** Two deals that differ only in cards a seat can't see give that seat the same masked state.
  - **Your choices are the same.** `legal(masked, seat)` equals `legal(full, seat)`, so your page offers exactly the moves the
    dealing page will accept. Outcomes that depend on others' cards are left to the ruling: a Shengji throw, a Go Fish answer.

### Seats, robots, the clock and away players

- **Seats.** Sit in any empty seat, which in the team games is how you pick a partner. A page without a seat watches the public
  table.
- **The room's settings** are chosen by whoever opens it:
  - the game's own rule settings;
  - the time to act (20, 30 or 60 s, or off);
  - robots in empty seats (yes or no);
  - hints (on or off).
- **When a player's time runs out, or they're away or lost:**
  - the dealing page plays that turn with a Normal robot;
  - their plate says "Robot playing for Ada";
  - their next move takes the seat back.

  So nobody waits on a phone that locked mid-hand.
- **If the dealing page goes quiet mid-hand:**
  - **It comes back.** It keeps its hand in its own storage, so a reload carries on.
  - **It doesn't come back within 30 s.** Anyone may void the hand, the next page deals it again, and the match score stands.
- **No lessons in rooms.** Pip's ? hint works there when the room allows it. It runs on your own page, from your own view.

### The status line and catching up

- **Poker's `status.js`, made general.** A line above the action bar says what the table is waiting for, for example:
  - "Sprocket to play · 14 s";
  - "Waiting for Ada to deal: her page is in the background";
  - "Reconnecting…".
  - On an upright phone it hides on your own turn.
- **Catching up.** A page that falls behind lays the table out from its masked state instead of playing a queue of old moves, as
  poker's `catchUp()` does. That happens when it was in the background, or has more than 6 updates waiting, or an update is more than
  8 s late.

### The menu, Friends and the pause screen

- **The Play with friends page** says what a room needs. It links the hub (one room, up to 5 people, an hour) and
  `maize.live/setup-p3p2.html`. It sets the room's settings and opens p3p2's panel.
- **The panel opens from the menu and the pause screen** (`ui: { button: false }`), so it takes no corner from the version tag, the
  pause button or Pip.
- **The pause screen in a room:**
  - Deal from my page;
  - This screen is the table;
  - Take a seat or Leave the seat;
  - Leave the room.

  A pause in a room doesn't stop the table.
- **No secure context, no room.** A page that isn't on https (the single file opened from disk) can't seal cards. It says so and
  links the game's site.

### Load and the CSP

- **Before play:** the p3p2 entry (under 2 KB) and a small boot that puts a reloaded page back in its room.
- **Once a room opens:** `shared/src/net/` and the game's `room.js`, then p3p2's room client and panel.
- **Estimate:** about 3 KB more before play in each game.
- **The CSP:** `connect-src 'self' https: wss:` from Part 2 on (Decision 1).
- **`@p3p2/client` is MIT**, with lean-qr (MIT) bundled in, so it goes into `THIRD_PARTY_NOTICES.md`.

### The room check: `npm run mp`

- **A shared harness,** ported from poker's `tools/play/mp.mjs`. It uses a local Docker p3p2 (`p3p2/p3p2:0.2.0`), and every game
  runs it from its own folder.
- **Room A:** three players (one on an upright phone) and a robot. Over 20 hands:
  - a page goes to the background and catches up;
  - a player takes the deal with Deal from my page;
  - the dealing page closes, its hand is voided, and the next page deals it again;
  - a player reloads mid-hand.
- **Room B:** a table screen, three players and the rest robots, through a dropped connection and a frozen table screen.
- **What it requires:**
  - every page draws what its masked state says, at every update;
  - no page ever receives a card it may not see (it decodes every part sent to it);
  - every hand's replay agrees on every page;
  - the status line is never empty;
  - the next hand starts within 2 s of the last Next hand.
- **Poker's `source.test.mjs`** comes too, checking every channel name in `shared/src/net/` and in each game's `room.js` against the
  server's rule.

## Design: the race (Part 3)

### Shared patience pieces first

These come out of Solitaire into `shared/src/patience/`, so Spider doesn't need a second copy of each:

- the tableau layout, with columns closing up their spacing (any number of columns);
- dragging a card or a run, and dropping it on the nearest legal place;
- tap to send a card to its best place;
- undo;
- auto-complete;
- the win flourish;
- stats per mode;
- the solver's worker host, with a node budget.

Klondike's rules, solver and seeds stay in `games/solitaire/`. **Every piece takes `faceOf(card)` from the game** (Decision 9).

### The race itself

- **A race:** `race { no, mode, seed }` goes into the room's log, for example "Race 3: draw 1, deal 48211".
  - Anyone may start the next race. The log's order decides if two players start one at once.
  - A new room starts with race 1 on a winnable deal.
- **Playing.** Each player presses **Start** when ready, which logs `begin { no }`. They play the same deal from the seed, with the
  normal table, undo and drag.
- **Finishing, or giving up,** logs `result { no, won, score, moves }`. `moves` is the move list: about 1-2 KB for Klondike.
- **The time** is the result's server time minus the begin's server time. A page can't claim a faster time, and the clock doesn't
  stop for a pause (Decision 4).
- **Checking.** Every page replays each result's moves on the seed with the pure rules. It drops a result whose replay doesn't reach
  the claimed win and score, and says so on the board.
- **Progress while racing.** Presence carries `{ no, home, moves }`, so a small bar on each player's line shows how many cards they
  have home.
- **The results board,** in the HUD and at your end:
  - **The order:** wins by time, then everyone else by score; the room can rank by score first. The columns are time, score and
    moves.
  - **What stays:** the board stays in the room's log. A friend can come back tomorrow, on a server that keeps rooms, and race the
    same deal.
- **Hints in a race** are off unless the room turns them on. Undo is always allowed, and counts as a move.

## Design: Tractor's names (Part 1)

- **`makeConfig` takes `aka`:** a list of `{ pinyin, chinese, english }`. The loading line shows them before the tagline.
  - Tractor's line: "Tuolaji 拖拉机 · Shengji 升级 · 80 Points 八十分".
  - Guandan and Dou Dizhu keep their one name each.
- **On a phone,** the names get a line of their own above the tagline. `viewports` checks the loading screen on the small phone.
- **The meta description** becomes "Tractor (Tuolaji 拖拉机, Shengji 升级, 80 Points 八十分): trumps, points and levels with a
  partner. …".
  - It's what search engines and link previews show.
  - `<title>` stays "Tractor".
- **The rules page** gains an "Also called" paragraph, as in Decision 5.
- **Pip's welcome** names them once.
- **The READMEs:** the root README's row and `games/shengji/README.md`.

## Design: each new game

Each new game gets the same parts as plan 0's games:

- its rules as a pure reducer, with `mask` and `maskEvents`;
- robots;
- a controller;
- lessons;
- Why?;
- strings in one file;
- the four strategies (Novice, Solid, Clicker, Learner);
- `sim` and `balance`;
- the browser checks;
- rooms;
- a README.

### Blackjack (Part 4)

- **The table.**
  - **The dealer** stands at the top: a robot from the six (Volt, in a waistcoat badge), with a shoe at its right and a discard tray
    at its left.
  - **The seats** sit round the near side in an arc: you, and 0-4 robots (2 by default).
  - **No chips.** Each spot has a small marker with the points at stake: 1, or 2 after a double.
  - **The cut card** is placed at about 75% of the shoe. When it comes out, the dealer reshuffles after the hand, with a shuffle show.
- **Controls.**
  - **Buttons:** Hit, Stand, Double, Split, and Surrender when it's on.
  - **Insurance:** Yes or No, when the dealer shows an ace.
  - **Keys:** H, S, D, P and R. A tap on your own cards hits.
- **Hint** gives the basic-strategy play for the rules in play. Why? gives a reason, for example "Stand on 13 against a 6: the dealer
  busts from a 6 about 42% of the time".
  - **The strategy is computed, not typed in.** A small combinatorial calculator in `src/rules/strategy.js` works out the dealer's
    odds and each play's expected value for the rule set. Its chart is checked against a published chart for the same rules.
- **The robots** play basic strategy, each with a habit of its own, so the table feels like people:
  - Gasket hits every 12;
  - Dial-Up takes insurance;
  - Widget never splits 10s, but Volt would.

  Their play changes only which cards you get, not the odds. **Difficulty** is replaced by **Robots at the table** (0-4).
- **Stats:**
  - hands, and wins, pushes and losses;
  - blackjacks;
  - points;
  - **basic-strategy accuracy:** how often you made the chart's play, as a learning score.
- **Lessons** (7):
  1. The goal and the card values.
  2. Hit or stand.
  3. Soft hands.
  4. Doubling.
  5. Splitting.
  6. Insurance, and why to say no.
  7. A basic-strategy drill: Pip deals the hands and quizzes the chart.
- **Balance checks the engine more than the robots,** since the house can't be tuned.
  - Solid plays basic strategy. Over 2 million hands, its sim result must match the calculator's house edge for the rules, within
    the sim's error.
  - Novice ("never bust") must lose noticeably more.
  - Pace: a hand takes 15-30 s.
- **In a room,** each player plays their own spot against the house. The dealing page runs the house and the shoe, and players act in
  seat order on the clock. Dealt cards are face up, so only the hole card and the shoe are hidden. Blackjack's masking is the
  simplest of the ten.
- **104 cards fit the deck view.** Two packs mean two back colours in the shoe, as in the other two-deck games.

### Go Fish (Part 5)

- **The table.**
  - **Players:** you and 1-5 robots (3 by default) round the carpet.
  - **The stock** is a loose spread in the middle, the way it's played at home.
  - **Books** lie in front of whoever made them.
  - **The palette** is the soft knits. **The text** is large and plain, since this is the game children play.
- **Controls.**
  - **Asking.** Tap a card: every card of its rank lifts. Then tap a player's plate, or the **Ask Rivet for 7s** button, which
    names the player you last asked about.
  - **Speech bubbles.** The ask shows on your plate ("Rivet, any 7s?"), and the answer on theirs ("Go fish!" or "Here you are").
- **The robots.**
  - **Easy** forgets.
  - **Normal** remembers recent asks: Sprocket asked for 7s, so Sprocket holds a 7.
  - **Hard**:
    - tracks every rank it can pin down;
    - counts what's left;
    - asks for ranks it knows are there;
    - prefers asks that give away little about its own hand.
- **The asks log,** a strip of the last few asks, is on by default on Easy and in lessons, like Dou Dizhu's card counter.
- **Lessons** (4):
  1. Asking, and making books.
  2. Go fish!
  3. Remembering who asked for what.
  4. Strategy: ask for what others asked for, and watch what you give away.
- **Balance and pace.**
  - At four players, an even share is 25%. Solid, which remembers the asks, should win 35-45% on Easy, 25-32% on Normal and 18-26%
    on Hard, as in Crazy Eights.
  - Novice should win at least 20% on Easy.
  - A game takes 3-6 minutes.
- **In a room.** Asks and answers are public, and so are the cards handed over. The dealing page answers for every hand, so nobody can
  say "Go fish" while holding the rank. Drawn cards are sealed to the drawer.
- **Up to 6 players,** but the hub's room holds 5 people, so a full table there is four players and a table screen.

### Spider (Part 6)

- **The rules (Decision 9).**
  - **104 cards** in 10 columns: 6, 6, 6, 6, 5, 5, 5, 5, 5, 5, with the top cards face up.
  - **The stock:** 50 cards, dealt 10 at a time, one onto each column.
  - **Building:** down, regardless of suit. Only a run in one suit moves together. Any card or run may go into an empty column.
  - **A run of K to A in one suit** goes off to the foundations by itself, and eight runs win.
  - **The suit modes:**
    - one suit is eight sets of spades;
    - two suits are four of spades and four of hearts;
    - four suits are two of each.
- **Mostly the shared patience pieces:**
  - drag, tap to send a card's run to its best place, and unlimited undo (an undo costs a move);
  - Hint from the solver;
  - the flourish when you win;
  - stats per suit mode.
- **The solver** is a best-first search with a node budget, in the worker. It works out hints and the baked winnable seeds for 1 and
  2 suits, and falls back to a heuristic when the budget runs out.
- **The layout is the tightest yet.**
  - **Ten columns on a 360 px upright phone** is about 34 px a column, against Solitaire's 7 at about 50 px.
  - **Bridge-size cards** with jumbo indices, and long columns close up their spacing.
  - **`viewports` must show a 12 px index** in every column on the small phone. If it can't, face-up cards in columns there show the
    index only, large, as a phone-only face.
  - **Turned sideways,** the phone has room to spare.
- **Lessons** (5):
  1. The layout and the goal.
  2. Building down, and moving runs in one suit.
  3. Empty columns.
  4. The stock.
  5. Strategy: free a column, build in suit when you can, deal only when you're stuck.
- **Balance.**
  - Solid should win most one-suit deals and some two-suit deals.
  - Novice should win some one-suit deals.
  - The solver should finish every baked seed.
- **In a room:** the race (Part 3), with the suit mode as part of the race.

## Design: rooms in the existing games (Parts 7 and 8)

The shared room layer does most of the work. Each game adds `room.js` (`mask`, `maskEvents`, and which seats a room may fill) and
moves its controller's `apply` behind the shared engine: local offline, the referee in a room. Each game's own points:

| Game | Hidden | Shown when | Its room's own points |
|---|---|---|---|
| Crazy Eights (Part 2) | Hands, the stock | A card is played. A drawn card is sealed to the drawer | 2-5 seats. The suit an 8 names is public |
| Big Two (Part 7) | Hands | Plays | 4 seats (3 as a setting). The 3♦ opening is checked by the referee |
| Dou Dizhu (Part 7) | Hands, the 3 landlord cards | Plays. The landlord cards are shown to everyone after the bid | Bids are public ops |
| Guandan (Part 7) | Hands | Plays. Tribute and its return are shown | 4 seats in two teams. A full match runs across sessions on a server that keeps rooms |
| Bridge (Part 8) | Hands | Plays. Dummy is shown after the opening lead | The declarer's page plays dummy's cards. A human dummy watches. Claims are checked by the referee. The auction is public |
| Shengji (Part 8) | Hands, the kitty | Plays. Declarations show their cards. The kitty is sealed to the starter, and the buried cards stay hidden until the end | The referee rules on throws. The paced deal runs on the room's clock: each player's 25 cards are sealed at the start with their deal times, and a declaration counts only if its card had been dealt by its server time. So the deal is one message, not a hundred |

- **Every game must keep passing its offline checks** unchanged: `play`, `lessons`, `viewports`, `sim` and `balance`.
- **Then `npm run mp`** must pass in every game.

## Working in parallel

As in plan 0, the waves run in this checkout, with no worktrees.

- **Each session works only in its own game folders** and doesn't commit (CLAUDE.md rule 1).
- **Worktrees wouldn't help.** Work could only move between them by commits, which sessions can't make.
- **You commit after each merge.**

### Who does what

| Session | Builds | Folders |
|---|---|---|
| Part 1 | The analytics fix, Tractor's names, the shows and the deal, Low's shadows, Pip and the lessons check | `shared/`, every game for checks and small fixes |
| Part 2 | Rooms, with Crazy Eights. Adds `@p3p2/client` and the three new game folders as stubs, so `package-lock.json` is final | `shared/`, `games/crazy-eights/`, the stubs |
| Part 3 | The patience pieces and the race, with Solitaire | `shared/src/patience/`, `games/solitaire/` |
| Wave 1 | Parts 4-6: Blackjack, Go Fish and Spider, side by side | `games/<id>/` |
| Merge 1 | The wave's shared requests, then every game's checks | Everywhere |
| Wave 2 | Part 7 (Big Two, Dou Dizhu, Guandan) and Part 8 (Bridge, Shengji), side by side | Those game folders |
| Part 9 | The final merge | Everywhere |

### The rules for a wave session

Plan 0's rules hold.

1. **Work only in your own folders.**
2. **Only add to `shared/`.** Add new files, new exports, and new options whose defaults keep today's behaviour. Write anything more
   as a shared request in `ai/next_1/<id>.md`.
3. **Leave alone:**
   - every dependency and `package-lock.json`;
   - the root README, `THIRD_PARTY_NOTICES.md` and `ai/plan_1.md`.
4. **Run every check except `perf` and `loadtime`.** The merges run those one game at a time.
5. **Write a summary to `ai/next_1/<id>.md`:** what's in, what was measured, what's left, and the shared requests. Screenshots go in
   `ai/next_1/<id>/`. A session on several games writes one file for each.
6. **An unfinished game isn't merged.** Its summary says what's left.

**Waves 1 and 2 could run together,** as five sessions, if you'd rather. That's faster, but wave 2 would then fit the older games to a
room layer that Go Fish and Blackjack are still changing.

## Parts

Every part ends with something that builds, passes its checks and passes `npm run deploy -- --dry-run`.

### Part 1: Fixes and poker's updates, across the seven games

- The analytics fix: `headersFor`, the download link, the headers test and `npm run live`.
- Tractor's names: `aka` in `makeConfig`, and the rules page, description, README and Pip.
- The shows rewritten to the no-crossing rules, plus `Layers`, `skipped`, the deal's `leave`, and the crossing checker with its
  shuffle and deal tests.
- Low's shadow fix.
- Pip: placement, compact, re-placing when the table changes, buttons that go once pressed, and Previous.
- The lessons check.

**Done when:**

- `npm test` passes, and the crossing tests count 0 cuts, 0 cards too close and 0 passing through in every case.
- In every game, `lessons` finishes every lesson on all five profiles. Pip covers no card at any step, and Previous passes.
- `viewports` has 0 problems in every game, the loading screen included, with Tractor's names.
- Every game is still under 260 KB, and `perf` is no worse than `ai/next_0.md`.
- `reel -- laptop` has recordings of the new shows in one 52-card game and one 108-card game, for you to review.
- After you deploy: `npm run live` reports no CSP violations, and an offline file with no beacon in it.

### Part 2: Rooms, with Crazy Eights

- **The shared room layer in `shared/src/net/`:**
  - boot;
  - friends;
  - commit and seal (from poker);
  - the referee engine and the masked engine;
  - mask helpers;
  - the status line;
  - catch-up;
  - stand-ins in the table.
- **Shared tests and tools:**
  - the property tests (nothing leaks; your choices are the same);
  - the channel-name test;
  - `npm run mp`.
- **Crazy Eights:** its `room.js` and the controller split.
- **Setup:** `@p3p2/client` 0.2.0 in `shared/`, and the stub folders `games/blackjack`, `games/go-fish` and `games/spider`, with no
  `wrangler.jsonc` yet.
- **The CSP's** `connect-src 'self' https: wss:`.

**Done when:**

- `npm run mp` passes in Crazy Eights, as described above.
- Crazy Eights' offline checks pass as before.
- Every game is still under budget.
- `shared/API.md` documents the room interfaces, with Crazy Eights' `room.js` as the example.

### Part 3: The patience pieces and the race, with Solitaire

- `shared/src/patience/`, with Solitaire moved onto it.
- The race: ops, replay checks, presence, the results board, and the race's own room check.

**Done when:**

- Solitaire's `play`, `lessons`, `viewports` and `balance` pass as before.
- `npm run mp` in Solitaire passes with:
  - three racers starting at different times;
  - one who reloads mid-race;
  - one who gives up;
  - one tampered result, which every page drops.
- Every page shows the same results board.

### Wave 1: three sessions side by side

- **Part 4: Blackjack.** The shoe and the house, the strategy calculator, the seven lessons, rooms, and `ca7`.
- **Part 5: Go Fish.** Asking, the asks log, robots with memory, the four lessons, rooms, and `ca8`.
- **Part 6: Spider.** Its rules on the patience pieces, the solver and baked seeds, the 10-column layout, the five lessons, the race,
  and `ca9`.

**Done when,** in each game:

- a game plays through by hand and by `npm run play`;
- `lessons` finishes every lesson with Pip clear of every card;
- `balance` meets its targets;
- `viewports` passes, Spider's small phone included;
- `npm run mp` passes.

### Merge 1, in this checkout

- Apply the wave's shared requests.
- Run every game's checks, with `perf` and `loadtime` one game at a time.
- You commit. Wave 2 starts from that commit.

### Wave 2: two sessions side by side

- **Part 7: rooms for Big Two, Dou Dizhu and Guandan.**
- **Part 8: rooms for Bridge and Shengji.**

**Done when,** in each game, the offline checks pass unchanged and `npm run mp` passes.

### Part 9: The final merge, in this checkout

- Apply wave 2's shared requests.
- Run `npm test`, `npm run build` and `npm run deploy -- --dry-run` across all ten games.
- Run `perf` and `loadtime` in each game, one at a time.
- Update the root README: ten games, a Multiplayer section as in poker's README, and the race.
- Add `@p3p2/client` and lean-qr to `THIRD_PARTY_NOTICES.md`.
- Write `ai/next_1.md` from the summaries in `ai/next_1/`.

## Not verified

- **The live fix,** until you deploy.
  - Cloudflare's docs say the beacon isn't added to a `public, no-transform` response. I haven't seen that on Workers static
    assets.
  - I haven't checked that `_headers` rules match `/crazy-eights` after the redirect. The `max-age=0` seen today suggests they match
    the requested path.
  - The 0.76 MB uncompressed download is my reading of the docs.

  `npm run live` settles all three.
- **hub.p3p2.me.** Its Turnstile check stops scripts, so rooms are tested on the local Docker server, as in poker. A few hands on two
  phones and a laptop would cover what `npm run mp` can't: real background timers, a phone locking mid-hand, and the status line on a
  real small screen.
- **Message sizes.** The 5-15 KB estimate for a 108-card masked state, and the sub-KB updates, are estimates. Part 2 measures them,
  and Part 8 measures Shengji's.
- **How much of each controller survives on a masked state.** Crazy Eights proves the approach in Part 2. Each wave 2 session finds
  out for its games, and the most likely trouble is code that reads another seat's hand to draw something.
- **Spider on a 360 px upright phone,** until Part 6's `viewports` runs.
- **Real weak hardware and iOS Safari,** as in plan 0.
- **House rules** for Blackjack and Go Fish, which families and casinos vary.

## Risks

1. **Scope.** Three new games, rooms in ten, and a rewrite of the shows. That's about ten sessions.
   - **Mitigation.** Worked examples come first (Crazy Eights for rooms, Solitaire for races), the games are built in waves, and an
     unfinished game isn't merged.
   - **If time runs short, wave 2 can move to plan 2.** The order of value is rooms in the climbing games, then the trick games.
2. **A leak in a masked state.** The property tests run in every game, and `npm run mp` decodes every part each page receives. A leak
   found late means a game's room stays off until it's fixed.
3. **The dealing page sees every hand.** It's poker's trade-off, and its answer is the same: a table screen. The end-of-hand replay
   catches a tampered dealing page, but only after the hand.
4. **A long hand is lost if its dealing page leaves for good.** A Shengji or Bridge hand that's voided is played again from a new deal.
   A reload keeps it, and the match score is never lost.
5. **The new shows change the look.** Some shows will look different once the cards are solid, as in poker. The reel is there for your
   review.
6. **Blackjack can look like gambling.** There are no chips, no stake to choose, no bankroll and no terms. It scores points, as the
   other games do, and the lessons teach the strategy.
7. **Spider's layout on small phones** (above). The index-only face is the fallback.
8. **Pip's keys.** ← → already move the hand's cursor. They page Pip only while the lesson waits on Next, and the lessons check
   presses both.

## Files

```
ai/plan_1.md                    this plan
ai/next_1/<id>.md, <id>/        each session's summary and screenshots
ai/next_1.md                    written by the final merge
README.md                       ten games; multiplayer; the race
THIRD_PARTY_NOTICES.md          + @p3p2/client (MIT) with lean-qr (MIT)
shared/
  package.json                  + @p3p2/client 0.2.0
  vite.js                       the CSP; the single file's no-transform rules; aka names; ports to 5210
  loading.html                  download="%SINGLE_NAME%"; the aka line
  API.md                        + rooms, races, patience, stand-ins
  src/
    cards/shuffle.js            the shows rewritten to the no-crossing rules, any count, two packs
    cards/choreo.js             + Layers, footprintsOverlap
    cards/deck-view.js          + move(…, { leave }); stand-in swaps
    render/anim.js              + skipped(group)
    table/blobs.js, carpet.js   Low's shadows drawn under the cards
    table/table.js              + cardsChanged; stand-ins for unseen cards in rooms
    tutorial/coach.js           fewest-cards placement, compact, re-placing, Previous (‹ ›)
    net/                        boot, friends, commit, seal, engine (local, referee, masked), mask helpers, status, catch-up, race
    patience/                   tableau layout, drag, tap-to-place, undo, auto-complete, flourish, stats, solver host, race board
  tools/
    live.mjs                    npm run live: the deployed sites' CSP, beacon and offline file
    play/lessons.mjs            measures Pip at every step; Previous
    play/mp.mjs                 npm run mp: rooms on a local Docker p3p2
  tests/
    crossings.mjs, shuffle.test.mjs, deal.test.mjs, headers.test.mjs, source.test.mjs, mask.test.mjs (helpers for each game's property tests)
games/
  crazy-eights/ big-two/ doudizhu/ guandan/ bridge/ shengji/
    src/room.js                 mask, maskEvents, seats
    src/play.js                 apply behind the shared engine
    tests/room.test.mjs         nothing leaks; your choices are the same
  solitaire/                    onto shared/src/patience; the race
  shengji/                      aka names in vite.config.js, rules page, index.html, lessons, README
  blackjack/ go-fish/ spider/   new: package.json, wrangler.jsonc (ca7, ca8, ca9), vite.config.js, index.html, src/, tests/, tools/, README.md
recordings/<id>/                git-ignored, as before
```
