# @card/shared

Everything the seven games share: the table (carpet, pillows, cards, shuffle), your hand, the shell (loading screen, menu, settings,
rules, stats, pause, the corner buttons), saving, the rules kit, the robots' plumbing, the lesson engine and Pip, the build config and
the tools. A game is a folder in `games/` that adds its rules, robots, controller and lessons. Imports look like
`import { Hand } from '@card/shared/hand/hand.js'` (the package maps `@card/shared/*` to `shared/src/*`).

Card ids, the rules shape and the controller hooks are the contract between a game and this package: keep to them and the hand, the
table, the play scripts and the lessons work without changes here.

## A game's folder

```
games/<id>/
  package.json        name @card/<id>; scripts point at ../../shared/tools
  vite.config.js      makeConfig({ id, title, pinyin, chinese, tagline, accent, port, versionCorner })
  wrangler.jsonc      an assets-only Worker serving ./dist at its Custom Domain caN.maize.live; "workers_dev" and "preview_urls" false
  index.html          <!--card:shell--> and <script type="module" src="./src/main.js">
  src/main.js         boot(game)
  src/game.js         the definition (below)
  src/rules/          pure functions: create, legal, check, apply, view, score
  src/bots/           decide(view, ctx) and worker.js
  src/play.js         the controller (extends Controller)
  src/lessons.js      export const LESSONS (loaded lazily)
  tools/              strategies.mjs (browser), policies.mjs (headless), sim.mjs, balance.mjs
  tests/              node --test
```

Ports: crazy-eights 5201, big-two 5202, solitaire 5203, bridge 5204, doudizhu 5205, guandan 5206, shengji 5207.

## Card ids — `cards/ids.js`

A card is a number: `deck * 54 + face`. Faces 0-51 are `rank * 4 + suit`, ranks 0-12 for 2…A, suits ♣ ♦ ♥ ♠ = 0-3; 52 is the black
joker and 53 the red. Two decks with jokers are ids 0-107. The deck view's instance index is the card id.

`rankOf(c)` (-1 for jokers), `suitOf(c)` (-1 for jokers), `faceOf`, `deckOf`, `isJoker`, `isRed`, `makeCard(rank, suit, deck)`,
`packs(decks, { jokers })`, `cardText(c)` ('10♥'), `cardName(c)` ('ten of hearts'), `parseCard('As' | 'A♠' | '10h' | 'Th' | 'BJ' |
'RJ' | 'Qd#1')`, `parseCards('As Kd 3c')`, `cardsText(cards)`. RANKS, RANK_NAMES, RANK_PLURALS, SUITS, SUIT_LETTERS, SUIT_NAMES.

A game's own rank order (Big Two's 3 low, 2 high; level ranks; trumps) lives in its rules as a key function, never in the ids.

## The rules kit — `rules/`

Every game's rules are pure functions over plain state, so the robots, the sims, the tests and the lessons all run the same code:

```js
create(options, rng, { deck, dealer }) → state     // deck: a stacked deck for lessons and tests
legal(state, seat) → [move]                         // every move the seat may make now
check(state, move) → null | 'why not'                // in words a player understands
apply(state, move, rng) → { state, events } | { error }
view(state, seat) → what that seat can see           // the robots decide from this only
score(state) → per seat
```

- `deck.js`: `cryptoRng()`, `seededRng(seed)` (rng() returns a uint32), `randomInt(rng, n)`, `shuffle(array, rng)`,
  `shuffledPacks(rng, decks, { jokers })`, `deal(deck, players, each, first) → { hands, rest }`,
  `deckForHands(hands, all, rng, { first, extra })` (a deck that deals these hands, then `extra` on top of the rest),
  `stackedDeck(order, all, rng)` (nulls filled at random).
- `combos.js`: `sameRank(cards, k, { key, wilds, all, order, allWild })`, `runs(cards, { key, length, width, ranks, wilds, order, suit, all })` (`all`: every suit choice, width 1),
  `choose(array, k)` (a generator), `groupBy`, `countBy`, `without(cards, take)`, `holds(cards, need)`, `sameCards(a, b)`.
- `climbing.js`: `climbing(spec)` runs a climbing round for Big Two, Dou Dizhu and Guandan. The spec gives `classify(cards)`,
  `beats(a, b)`, `plays(hand, top, state, seat)`, and optionally `passFinal`, `leadAfterOut`, `handOver`, `mustLead`, `mustLeadReason`,
  `notAPlay`, `doesNotBeat`. State: `turn, top, passes, passed, out, last, leads, over`. Events: `play`, `pass`, `round { winner,
  leader }`, `out`, `over`. Also `findPlay(moves, cards)`.
- `tricks.js`: `trickTaking(spec)` runs tricks for Bridge and Shengji: `plays(state, seat)`, `winner(trick, state)`, and optionally
  `trickSize`, `nextTo`, `handOver`, `onTrick`, `whyNot`, `valid(state, move) → null | reason` (checks a play directly, instead of
  looking it up in `plays`, for games with too many legal plays to list: Shengji's follows and throws) and `replace(state, move, events)
  → cards` (the cards actually played, say a failed throw's smallest part; the rest stay in the hand). State: `turn, leader, trick, tricks, won, over`. Events: `play { lead }`,
  `trick { winner, plays, number }`, `over`. `claim(state, { seat, tricks, side })` ends the play early (a claim or concession: the
  trick in progress goes back, the claimer's side takes `tricks`, the other side the rest; the game checks the claim first). Helpers `followSuit(state, seat, suitOf)`, `trickWinner(trick, { suit, rank, trump })`.
- `match.js`: `newMatch({ players, target, dealer, teams, names, lowWins })`, `addHand(m, { scores, note, extra, nextDealer })`,
  `matchOver(m)`, `endMatch(m)`. `m.totals`, `m.hands`, `m.dealer`, `m.over`, `m.winner`.

## The game definition — `src/game.js`

```js
export const game = {
  tagline, cardSize: 'bridge' | 'poker',
  table: { count, seats, direction: 'cw' | 'ccw', palette: 'poker' | 'brocade' | 'club' | 'knit', deckSpot, sortKeys, columns, columnKey, closed },
  hand: { dim },                                       // dim unplayable cards (a setting)
  settings: {}, ruleDefaults: {}, ruleSettings: [{ key, label, options: [[value, label]], note }],
  settingsRows: [{ key, label, options: [[value, label]], note }],  // the game's own (not rules) rows in Settings: they apply at once,
                                                       // saved at the top level of the settings, and passed to controller.onSetting(key, value)
  stats: {}, statsRows: (stats) => [[label, value]],
  menu: (app) => [{ id, title, sub, right, onClick }], // the first is the primary button; Learn, Settings, Rules, Stats follow
  lessons: () => import('./lessons.js'),
  rulesPage: () => ({ sub, body: [nodes or strings] }),
  learnSub, leaveLabel, afterInteractive(app),
  noRobots, noShuffle                                  // hide the Robots or Shuffle row in Settings (Solitaire)
};
```

`boot(game)` (`boot.js`) probes the device, configures saving, sets the card size and the font, builds the table behind the loading
screen and opens the menu. Everything before the menu is in one chunk; robots' workers, Pip and the lessons load later.

## The app — `app.js`

`app.play(controller)` starts a game (`controller.run()`); `app.endGame()`, `app.startPlay()` (the menu's first item),
`app.openSheet()` (shows `controller.sheet() → { title, sub, body }`), `app.loadCoach()`, `app.adviceFor()` (calls
`controller.advice() → { text, show, hide }` for Pip's hint), `app.avoidRects()` (adds `controller.avoidRects()` for Pip to keep clear
of). Table taps go to `controller.onTableTap(x, y)` (return true when used). A first press on the table goes to
`controller.onTablePress(x, y, event)`, which may return `{ move(x, y), up(x, y), cancel() }` to own the gesture (a drag): the camera
then neither pans nor taps. A game's stylesheet loads after the shared one, so plain selectors override it. `app.table`, `app.actions`, `app.stage`, `app.sound`, `app.coach`, `app.game`,
`app.lesson`.

### The test hook

With `?test=1`, `window.__game` gives the play scripts what's on screen and nothing else: `state()` (screen, quality, version,
interactiveMs, frames, viewport, hand { mode, cardH, indexPx, strip, minStrip, cards: rects }, buttons, info, plates, coach, result,
versionRect, cornerRects, game: `controller.visible()`, lesson, stats), `handPoint(c)`, `tableRect(c)`, `memory()`, `grab()`,
`fast(on)`, `settings(patch)`, `tablePoint(c)` (from `controller.tablePoint(c)` if the game has one, for a card whose centre is
covered, else the card's centre). `controller.visible()` must never include another seat's hidden cards.

## The controller — `game/controller.js`

```js
class MyGame extends Controller {
  async run() { … }            // the match: deal, turns, results; every await is followed by this.check()
  onLeave() { … }              // tidy up listeners and DOM you added
  visible() { … }              // for the play scripts: phase, turn, myTurn, your hand, legal (on your turn), what's face up
  sheet() / advice() / avoidRects() / onTableTap(x, y)
}
```

Given: `check()` (throws `Stopped` once left), `gate()` (waits while paused), `wait(seconds)` (scaled by the speed setting; skipped in
fast mode), `think(seat, hardness)` (a robot's thinking time, with the plate's thinking dots), `levelFor(seat, partnerOfMe)`,
`scripted(seat, state)` (the lesson's next scripted move for a robot), `script.robots = { seat: [move | (state) => move] }`, `fast`,
`mode` ('play' | 'lesson'), `seed`.

Lesson hooks a game's controller should offer (Crazy Eights' `play.js` shows them): `beforeHuman(state)` before each of your turns,
`vet(move, state)` to refuse a legal move with a reason, `afterEvents(events, state)` after each move is shown, and
`playHand({ deck, prepare })` with a stacked deck.

## The table — `table/table.js`

`new Table(stage, quality, options)` holds `atlas`, `deck` (the DeckView), `carpet`, `pillows`, `hand`, `plates`, `seating`.
`deck.move(i, pose, opts)` flies card `i`; a later `move` or a `deck.set(i, { pos })` stops a flight in progress (the last word wins:
re-placing cards when the screen turns lands them in their new places), and `deck.stop(i)` stops it where it is.

- Seats: `setSeats(n, { direction })`; `seating.place(seat)`, `seating.spot(seat, inset, side)`; seat 0 is you.
- Poses (`{ pos, quat, scale, bend, peel }`): `stackPose(n, { spot, up, yaw })`, `fanPose(seat, k, count)`, `playSpot(seat)`,
  `playPose(seat, k, count, { raise, gap, scale })`, `trickPose(seat, k, count, { inset })`, `centrePose(k, count, { z, up, gap })`.
- Moves (all awaitable): `reset(cards)`, `setFace(card, face | null)`, `shuffle(cards, rng, { show })`, `skipShuffle()`,
  `deal(order: [[seat, card]], { gap, mine })`, `layFan(seat)`, `give(seat, cards)`, `play(seat, cards, poses, { face, duration,
  stagger, lift })`, `move(cards, poses | (k, n) => pose, { duration, stagger, lift, flip: 'down' })`, `glow(cards, amount)`.
- Screen: `project(vec3)`, `cardRect(card) → { x, y, w, h }` (centre), `cardAt(x, y, cards)`.
- Layout: `applyLayout()` frames the camera on the table, the seats and the play area, leaving room for your hand and (on an upright
  phone) the plates' band; `band()`, `fitPoints()`, `defaultFitPoints()`. Options `fitPoints(table)`, `reserve` (a typical hand size,
  so the camera leaves room for it from the start) and `band(stage)` (a game's own band, for a table with no hand); `setBand(fn)`,
  `setReserveTop(px)` (room under the plates' band on an upright phone, for a game's label there: Guandan's score badge),
  `setRing(ring, { threshold })`, `setSeats(n)` (the pillows follow). On an upright phone `playSpot()` moves in towards the middle:
  cards already played at a seat don't move by themselves, so re-place them on `stage.onResize` (Big Two's controller does).

`table/layout.js`: `FELT_Y`, `CARD_W`, `CARD_H`, `CARD_T` (live bindings: `setCardSize('bridge' | 'poker')` changes them), `RING`,
`edge(t, ring)`, `placeSpot(place, n, inset, side, ring)`, `Seating`, `pileY(n)`, `BACK_LAYERS`, `ATLAS_LAYERS`.

## Your hand — `hand/`

`layout.js`: `layoutHand({ count, width, height, aspect, touch, mode, columns, keys }) → { mode, rows, cardH, cardW, strip, minStrip,
cards: [{ x, y, rot, depth }], top }`. Modes: `arc` (one row), `rows2`, `rows3`, `columns` (by rank key). Columns that don't fit
fall back to rows. The corner index is at least
12 CSS px and each card shows a strip at least 28 px wide on touch (18 with a mouse); rows are added before either gives.

`hand.js`: `new Hand(stage, deck, root, { columns, sortKeys, columnKey })`. `set(cards)`, `add(cards, { stagger, duration, sort })`,
`remove(cards)`, `clear()`, `setSort('rank' | 'suit' | 'none' | key)`, `setMode(mode)`, `setGroups(groups)` (kept by card, so a play
leaves the rest in their groups), `select(cards)`,
`toggle(card)`, `clearSelection()`, `selectedCards()`, `setDim(cards)`, `setGlow(cards)`, `setEnabled(on)`, `setVisible(on)`,
`bandTop()`, `rects()`, `tapPoint(c)`. Input: tap to select (or `tapToPlay` with `onTap(card)`), swipe across to select a run, double
tap, drag to reorder when the sort is 'none', ← → Space Enter. Callbacks `onSelect(cards)`, `onDoubleTap(card)`, `onEnter()`.

## The interface — `ui/`

- `actions.js`: `app.actions.ask([{ id, label, sub, kind: 'primary' | 'pass' | 'ghost' | 'suit', disabled, key, onClick }], { info })
  → Promise<id | null>`, `update(id, patch)`, `setInfo(text)`, `cancel()`, `hide()`. Buttons carry `data-act="<id>"`. The bar sits
  above your hand, above `avoidBelow()` (the shell's: your plate on an upright phone) and above every function in the set `avoid`
  (screen y or Infinity): a game adds its own (Shengji's HUD) and deletes it on leaving.
- `plates.js`: `table.plates.set(seat, { name, color, count, warnAt, role, tag, note, thinking, acting, out, winner })`, `clearNotes()`,
  `setActing(seat)`, `hideAll()`. A count at or under `warnAt` gives the plate the class `warn` (an amber pulse). `set(seat, null)`
  hides a plate, and it stays hidden through partial updates (thinking, notes) until a `set` with a `name`. Plates keep clear of the
  corner buttons (hidden ones too). `plates.onPlace` is a set of functions called after each placing (a game's label under the band);
  `plates.band.bottom` is the band's foot on an upright phone (0 otherwise), and toasts sit there (`--toast-top` on `#ui`).
- `result.js`: `showResult(app, { title, sub, rows, why, next, sheet, extra }) → Promise<'next' | 'hidden'>`, `sheetBox({ columns, rows,
  totals, note })`.
- `dom.js`: `h(tag, attrs, ...children)`, `toast(text, seconds)`, `announce(text)` (screen readers), `suitHtml`, `GAME`, `SINGLE`,
  `linkRow()`.

## Saving — `save.js`

`configureSave({ id, settings, rules, stats })` (done by boot). `loadSettings()`, `saveSettings(patch)` (`patch.rules` merges into the
game's rules), `ruleSettings()`, `speedScale()`, `loadSave()`, `storeSave(save)`, `bumpStats(patch)` (`best*` keeps the maximum,
`fast*` the minimum, the rest add), `markLesson(id)`, `saveMatch(match | null)`. Keys `<id>-save` and `<id>-settings`; a memory
fallback when storage is blocked.

## Robots — `bots/`

- `robots.js`: `ROBOTS` (Rivet, Sprocket, Dial-Up, Gasket, Widget, Volt, each with `look` and traits `bold`, `patient`, `tricky`,
  `careful`, `bidder`), `YOU`, `COACH`, `DIFFICULTIES` (easy, normal, hard: `{ mistakes, memory, search }`), `partnerLevel(level)`,
  `seatRobots(n, rng)`.
- `host.js`: `createRobotHost({ decide, worker, seeded, limitMs }) → { decide(view, ctx), inWorker, dispose }`. In a worker on the site;
  on the main thread in the single file and in seeded games. A game's `bots/worker.js` is `serveRobots(decide)` (`serve.js`).
- `tools.js`: `rngFrom(seed)`, `pick(rng, array)`, `decompose(hand, plays, { budget, cost, key, memo })`, `unseen(...)`,
  `determinize(cards, counts, rng, fits)`.

`decide(view, { level, persona, seed })` returns a legal move with a one-line `reason` (Pip's hints show it). Budgets are counted in
iterations, never milliseconds, so a seed always plays the same game.

## Lessons and Pip — `tutorial/`

`engine.js`: a lesson is `{ id, title, sub, run: async (lesson) => {} }`. `lesson.say(text | [paragraphs], { buttons: [[label,
primary]] })`, `lesson.ask(text, options)`, `lesson.quiz(text, options, right, explain)`, `lesson.glow(cards)`, `lesson.unglow()`,
`lesson.coach`, `lesson.app`, `lesson.game` (set it to the controller the lesson runs). `openLessons(app, LESSONS | { groups: [{ title,
list }] })`. The lesson ends when `run` returns; throw `Stopped` to leave.

`coach.js`: Pip's bubble, which keeps clear of your hand, the plates, the action bar and `app.avoidRects()`, collapses to a small
button (placed clear of the same), and shows hints (`showHint(on)`).

## The build — `vite.js`

`makeConfig({ id, title, pinyin, chinese, tagline, accent, port, versionCorner: 'top-left' | 'bottom-left' })`: injects the loading
screen (`loading.html`) with the title (the English name: Fight the Landlord, not Dou Dizhu), the line under it (`pinyin chinese ·
tagline`, or the tagline alone; the menu shows the same), the fork and Maize.Live links and the `v.<4-char commit>` tag, defines
`__SINGLE__` and `__GAME__`, splits `tutorial`, `bots` and `lessons` into lazy chunks, writes `dist/_headers`, and with `--mode single`
builds the one-file download into `dist/<id>.html`.

## Tools — `tools/`

Run from a game's folder through its `package.json` scripts: `check-budget` (260 KB gzip before play), `check-dist` (the single file,
the version, no outside requests, the links), `predeploy`, `perf`, `loadtime`, and `play/`: `run` (`npm run play -- <strategy> <level>
<hands> [profile]`), `lessons`, `viewports`, `look`, `reel`. `play/lib.mjs` serves `dist/` as Cloudflare would and drives Chrome;
recordings go to the main checkout's `recordings/<id>/` (git ignores it). From the root: `npm run dev -- <id>`, `npm run build`
(every game), `npm test`, `npm run deploy` (every game with a `wrangler.jsonc`; `-- --dry-run` to check).

### A game's tools

`tools/strategies.mjs` is what the browser scripts drive (Crazy Eights' is the example):

```js
export const SETTINGS = {};                              // optional: settings for every run (e.g. a rule)
export const STRATEGIES = { novice, solid, clicker, learner }; // async (game, s, rng, lib) => what it did; called on your turn
export async function lessonMove(game, s, lib) {}        // in a lesson, when it's your move: make one (Pip refuses wrong ones)
export async function start(game, lib) {}                // optional: from the menu into a game (default: press [data-go="play"])
export function myTurn(s) {}                             // optional: when to call a strategy (default: s.game.myTurn)
export function dealt(s) {}                              // optional: the deal is down (viewports and look wait for it; default: cards in your hand)
export async function viewportProblems(game, s, lib) {}  // optional: the game's own layout checks, as a list of problems
```

`s` is `window.__game.state()`; `lib` is `shared/tools/play/lib.mjs`: `tapCard(game, c)`, `tapTableCard(game, c)`, `tapAt(game, x,
y)`, `act(game, id)` (an action-bar button), `press(game, selector)`, `state(game)`, `until(game, fn)`, `screenshot(game, path)`.
The harness can't swipe on a touch screen yet, so swipe selection is checked by hand.
`tools/policies.mjs` holds the same strategies as plain functions of a view for `balance.mjs`, which plays them headless against each
difficulty; `sim.mjs` plays robots against robots and checks Hard > Normal > Easy.
