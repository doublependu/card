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
  room: () => import('./room.js'),                     // optional: rooms (Play with friends); see Rooms below
  rulesPage: () => ({ sub, body: [nodes or strings] }),
  learnSub, leaveLabel, afterInteractive(app),
  noRobots, noShuffle                                  // hide the Robots or Shuffle row in Settings (Solitaire)
};
```

`boot(game)` (`boot.js`) probes the device, configures saving, sets the card size and the font, builds the table behind the loading
screen and opens the menu. Everything before the menu is in one chunk; robots' workers, Pip and the lessons load later.

## The app — `app.js`

`app.play(controller)` starts a game (`controller.run()`); `app.endGame()`, `app.startPlay()` (the menu's first item),
`app.openSheet()` (shows `controller.sheet() → { title, sub, body }`; opened from the table it pauses the game, and its Back resumes
it), `app.loadCoach()`, `app.adviceFor()` (calls
`controller.advice() → { text, show, hide }` for Pip's hint), `app.avoidRects()` (adds `controller.avoidRects()` for Pip to keep clear
of). Table taps go to `controller.onTableTap(x, y)` (return true when used). A first press on the table goes to
`controller.onTablePress(x, y, event)`, which may return `{ move(x, y), up(x, y), cancel() }` to own the gesture (a drag): the camera
then neither pans nor taps. A game's stylesheet loads after the shared one, so plain selectors override it. `app.table`, `app.actions`, `app.stage`, `app.sound`, `app.coach`, `app.game`,
`app.lesson`.

### The test hook

With `?test=1`, `window.__game` gives the play scripts what's on screen and nothing else: `state()` (screen, quality, version,
paused, interactiveMs, frames, viewport, hand { mode, cardH, indexPx, strip, minStrip, cards: rects }, buttons, info, plates, coach, result,
versionRect, cornerRects, game: `controller.visible()`, lesson, stats; `coach` has { text, rect, buttons, compact, page, history,
earlier }, and `coachTab` says Pip is folded to his tab; `actionBar` is the bar's mode or null, and `statusLine` a room's status
line), `net()` (in a room: what the page recorded since the last call, for `npm run mp`), `pip()` (Pip's box, whether compact, and the boxes of the cards on screen he
keeps clear of: `coach.boxes()`), `pipSpots()` (each spot's worst cover, for when he folds), `handPoint(c)`, `tableRect(c)`, `memory()`, `grab()`,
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

Given: `check()` (throws `Stopped` once left), `gate()` (waits while paused; a pause with the table showing and no pause screen or
panel to end it resumes itself, with an error logged), `wait(seconds)` (scaled by the speed setting; skipped in
fast mode), `think(seat, hardness)` (a robot's thinking time, with the plate's thinking dots), `levelFor(seat, partnerOfMe)`,
`scripted(seat, state)` (the lesson's next scripted move for a robot), `script.robots = { seat: [move | (state) => move] }`, `fast`,
`mode` ('play' | 'lesson'), `seed`.

Lesson hooks a game's controller should offer (Crazy Eights' `play.js` shows them): `beforeHuman(state)` before each of your turns,
`vet(move, state)` to refuse a legal move with a reason, `afterEvents(events, state)` after each move is shown, and
`playHand({ deck, prepare })` with a stacked deck.

## The table — `table/table.js`

`new Table(stage, quality, options)` holds `atlas`, `deck` (the DeckView), `carpet`, `pillows`, `hand`, `plates`, `seating`.
`deck.move(i, pose, opts)` flies card `i`; a later `move` or a `deck.set(i, { pos })` stops a flight in progress (the last word wins:
re-placing cards when the screen turns lands them in their new places), and `deck.stop(i)` stops it where it is. `move` options
beyond `duration`, `delay`, `lift`, `easing`, `group`: `spin` (whole turns about the vertical, rounded), `leave` (a card coming off a
pile stays no lower than the top of the cards it leaves until it's clear of them, then comes down to its path over 2 cm), and `clear`
(its lowest point stays this much higher at the middle of the way: a card turning over as it crosses the table passes over the piles).

- Seats: `setSeats(n, { direction, me, hand })`; `seating.place(seat)`, `seating.spot(seat, inset, side)`. Offline seat 0 is you; in
  a room `me` is the seat drawn at the bottom and `hand` (`table.handSeat`) the seat whose cards go to your hand (-1 for a page
  watching: every seat holds a fan). `deal`, `give` and `play` send `handSeat`'s cards to and from your hand.
- `swapCards(a, b)`: two cards change places unseen (both face down where you can't tell them apart): each instance takes the other's
  pose, and the fans and your hand swap the ids. A room swaps a stand-in for the card it stood for when the card is named.
- Poses (`{ pos, quat, scale, bend, peel }`): `stackPose(n, { spot, up, yaw })`, `fanPose(seat, k, count)`, `playSpot(seat)`,
  `playPose(seat, k, count, { raise, gap, scale })`, `trickPose(seat, k, count, { inset })`, `centrePose(k, count, { z, up, gap })`.
- Moves (all awaitable): `reset(cards)`, `setFace(card, face | null)`, `shuffle(cards, rng, { show })`, `skipShuffle()`,
  `deal(order: [[seat, card]], { gap, mine })` (your cards fly up into your hand each in its turn of the deal; every card leaves the
  deck from its top), `layFan(seat)`, `give(seat, cards)`, `play(seat, cards, poses, { face, duration, stagger, lift })` (every card
  ends exactly in its pose, landing in the order the poses' heights say, the lowest first; from a fan a card comes off the top, and
  several leave as one packet, put in order unseen before it lifts, that turns over in the air: `playPacket`; with two packs' backs in
  the fan they're pulled out from under it first, `slideOut`), `move(cards, poses | (k, n) =>
  pose, { duration, stagger, lift, flip: 'down' })` (each card on its own: for cards that can't meet), `glow(cards, amount)`.
- Moves as one block, so no card passes through another (deal.test.mjs checks them every frame): `collect(cards, poses | (k, n) =>
  pose, { duration, flip: 'down' })` (a trick to its winner, plays cleared to the middle, the discards made a new stock: up clear of
  what's near, into a squared block, over as one, down into the poses; cards showing the same back each end in their own pose, so a
  stock is drawn from its top), `turnBlock(cards, { pivot, axis, angle, duration, lift })`, `spreadFlat([{ i, to }], { duration })`
  (lying cards slide, each above the ones it lay on while they overlap: choreo.js's `Layers`), `fromTop(fan, leaving)`,
  `placeInFan(fan, wanted)` (cards change places unseen, each only with one showing the same back).
- `cardsChanged` (a Set of callbacks) and `changed()`: the table shows something new (a deal, a play, a collect, a glow). Pip looks
  for his spot again.
- Screen: `project(vec3)`, `cardRect(card) → { x, y, w, h }` (centre), `cardAt(x, y, cards)`.
- Layout: `applyLayout()` frames the camera on the table, the seats and the play area, leaving room for your hand and (on an upright
  phone) the plates' band; `band()`, `fitPoints()`, `defaultFitPoints()`. Options `fitPoints(table)`, `reserve` (a typical hand size,
  so the camera leaves room for it from the start) and `band(stage)` (a game's own band, for a table with no hand); `setBand(fn)`,
  `setReserveTop(px)` (room under the plates' band on an upright phone, for a game's label there: Guandan's score badge),
  `setRing(ring, { threshold })`, `setSeats(n)` (the pillows follow). Option `seatAt(seat, seating) → t` places the seats round the
  ring yourself (a ring parameter, 0 nearest the camera, 0.25 on the left) instead of evenly: Blackjack's arc at the near side with
  the dealer far. The pillows sit at those places, and the nearest one is left out unless the ring closes; `seatAt` is read each time
  a spot is asked for, so it may depend on the screen's shape (then rebuild the pillows on `stage.onResize`:
  `rebuildPillows(seating.n)` when `seating.ringPlaces()` changed). On an upright phone `playSpot()` moves in towards the middle:
  cards already played at a seat don't move by themselves, so re-place them on `stage.onResize` (Big Two's controller does).

`table/layout.js`: `FELT_Y`, `CARD_W`, `CARD_H`, `CARD_T` (live bindings: `setCardSize('bridge' | 'poker')` changes them), `RING`,
`edge(t, ring)`, `placeSpot(place, n, inset, side, ring)`, `Seating`, `pileY(n)`, `BACK_LAYERS`, `ATLAS_LAYERS`.

## Shows and motion — `cards/`, `render/anim.js`

`cards/shuffle.js`: `shuffleShow(deck, cards, { mode: 'full' | 'quick', show, rng, quality, stage, fx, spot })` for 5-108 cards, one
pack or two; `show` is `riffle`, `charlier`, `wash`, `strip` (strip and spring), `helix` or `pack` (a new pack's ribbon). Each follows poker's no-crossing rules: cards lying flat keep
one order wherever they overlap (`choreo.js`'s `Layers`), streams of cards drop by equal distances, blocks move rigidly, and fins about
one axis meet only on it. Face-up piles turn over as blocks in the gather. `tests/crossings.mjs` is the checker: it models each card as
a thin box (a bent one as three), and counts cuts, pairs closer than 90% of a card's thickness, and pass-throughs, every frame of a
stepped clock; `crossings-*.test.mjs` run every show at 52, 54 and 108 cards from squared, rotated and end-of-hand starts, and a skip
part-way. `node shared/tools/crossings.mjs <show> <count> <start> [mode] [seed]` prints one run.

`render/anim.js`: `tween`, `wait`, `finish(group)`, `resume(group)`, and `skipped(group)`: a skipped show checks it between its steps and
goes straight to its end.

## Your hand — `hand/`

`layout.js`: `layoutHand({ count, width, height, aspect, touch, mode, columns, keys }) → { mode, rows, cardH, cardW, strip, minStrip,
cards: [{ x, y, rot, depth, col?, row? }], top }`. Modes: `arc` (one row), `rows2`, `rows3`, `columns` (by rank key). Columns that
don't fit fall back to rows. The corner index is at least
12 CSS px and each card shows a strip at least 28 px wide on touch (18 with a mouse); rows are added before either gives.
`liftsFor(result, selected) → px`: how far each card rises. A selected card rises by `LIFT`; in Columns the cards above it in its
column rise with it (a column's top at most one `LIFT`), so no selected card covers another's corner (hand-cover.test.mjs).

`hand.js`: `new Hand(stage, deck, root, { columns, sortKeys, columnKey })`. `set(cards)`, `add(cards, { stagger, delays, duration,
sort, leave })` (`delays`: each card's own, as the deal's turns give them),
`remove(cards)`, `clear()`, `setSort('rank' | 'suit' | 'none' | key)`, `setMode(mode)`, `setGroups(groups)` (kept by card, so a play
leaves the rest in their groups), `select(cards)`,
`toggle(card)`, `clearSelection()`, `selectedCards()`, `setDim(cards)`, `setGlow(cards)`, `setEnabled(on)`, `setVisible(on)`,
`bandTop()`, `rects()`, `tapPoint(c)`. Input: tap to select (or `tapToPlay` with `onTap(card)`), swipe across to select a run, double
tap, drag to reorder when the sort is 'none', ← → Space Enter. Callbacks `onSelect(cards)`, `onDoubleTap(card)`, `onEnter()`.

## The interface — `ui/`

- `actions.js`: `app.actions.ask([{ id, label, sub, kind: 'primary' | 'pass' | 'ghost' | 'suit', disabled, key, onClick }], { info, mode })
  → Promise<id | null>`, `update(id, patch)`, `setInfo(text)`, `cancel()`, `hide()`, `setStatus(text, { screen })` (a room's status
  line, above the bar; on an upright phone it hides on your turn; larger and centred on a table screen). Buttons carry `data-act="<id>"`. The bar sits
  above your hand, above `avoidBelow()` (the shell's: your plate on an upright phone) and above every function in the set `avoid`
  (screen y or Infinity): a game adds its own (Shengji's HUD) and deletes it on leaving.
- `plates.js`: `table.plates.set(seat, { name, color, count, warnAt, role, tag, note, thinking, acting, out, winner })`, `clearNotes()`,
  `setActing(seat)`, `hideAll()`. A count at or under `warnAt` gives the plate the class `warn` (an amber pulse). `set(seat, null)`
  hides a plate, and it stays hidden through partial updates (thinking, notes) until a `set` with a `name`. Plates keep clear of the
  corner buttons (hidden ones too). `plates.onPlace` is a set of functions called after each placing (a game's label under the band);
  `plates.band.bottom` is the band's foot on an upright phone (0 otherwise), and toasts sit there (`--toast-top` on `#ui`).
- `result.js`: `showResult(app, { title, sub, rows, why, next, sheet, extra }) → Promise<'next' | 'hidden'>` (`app.closeResult()` takes
  the card away: a room does when the next hand starts), `sheetBox({ columns, rows, totals, note })`.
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
primary]], extra })`, `lesson.ask(text, options, { right })`, `lesson.quiz(text, options, right, explain)`, `lesson.glow(cards)`, `lesson.unglow()`,
`lesson.coach`, `lesson.app`, `lesson.game` (set it to the controller the lesson runs). `openLessons(app, LESSONS | { groups: [{ title,
list }] })`. The lesson ends when `run` returns; throw `Stopped` to leave.

`coach.js`: Pip's bubble. It takes the spot that covers the fewest cards: your hand, the table's cards (face up and glowing count as
cards, face down a little), and `app.avoidRects()` (`{ left, top, right, bottom, weight }`: weight 1 or more counts as a card); plates
and the corner buttons count a little, and the action bar is never covered. The spots are a few named ones for the screen's shape and
every 12 px down each column. When every spot covers a card the bubble goes compact (two lines, More, its buttons); when even that covers
more than a tenth of one it folds to the Pip tab until a spot comes clear. It's placed again on a resize, a camera move,
`table.cardsChanged`, and every 700 ms. His buttons go once pressed. ‹ › page through the last 200 things he said in the lesson
(`startLesson()` starts afresh; the table isn't rewound), and ← → do too while the lesson waits on his Next. The – folds him to the tab
until it's pressed. `showHint(on)` shows the ? button; `coverage(box, things)` is the score the lessons check uses too.

`npm run lessons` (PROFILE=phone, small-phone, phone-landscape, tablet; lesson ids to run only those) finishes every lesson and measures
Pip at each thing he says: he may cover no card (a tenth of one when compact), and a covered card is saved as a screenshot. In the
first lesson it checks Previous: ‹ back to his first words, › to now, ← → on a keyboard.

## Rooms — `net/`

Play with friends: each player on their own device, in a [p3p2](https://github.com/doublependu/p3p2) room that the server's owner made
for the game's address. `@p3p2/client` 0.2.0 (MIT). A game opts in with `room: () => import('./room.js')` in its definition; the menu
then has Play with friends, and the pause screen in a room has the room's items.

- `boot.js` (eager, with p3p2's 2 KB entry): `bootNet(app)` at start puts a reloaded page back in its room, or asks Join? for an invite
  link, and does nothing on an ordinary visit; `getP3P2(app)` (game id `card-<id>`, `OP_VERSION`, no corner button: the panel opens
  from the menu and the pause screen), `canRoom()` (a secure context, for WebCrypto), `roomSettings(app)`, `seatsOf(def)`.
- `friends.js`: the Play with friends page: the hub and setup links, a new room's settings (seats, the time to act, robots, hints, the
  game's own rules) saved as `settings.room`, and Open multiplayer.
- `state.js` (pure): the room as its log builds it, applied in the log's order on every page: `createNet(settings, game)`,
  `netApply(net, op, { pid, ts }, { count, game }) → { net, error }`. Ops: `seat`, `leave`, `go`/`stop` (Deal), `screen` (this screen is
  the table), `dealer` (Deal from my page), `start { no, commits }`, `move { no, k, seat, m }`, `rule { no, k, ev, shown, turn, over,
  scores, result, open }` (every shown card must open its commitment), `refuse`, `ready` (Next hand), `void` (the dealing page went
  quiet: the hand is dealt again with the same number), `new` (a match once one is over). The match is `game.newMatch(settings)` /
  `game.addHand(match, scores, result)` if the game gives them (`result`: the game's own record of the hand, `ROOM.result`), else
  `rules/match.js`'s, first to `rules.target`. An open phase (a ruling with `open`: Shengji's deal) takes a move from any seat's owner,
  and from the dealing page for a robot's seat or the table's own (seat -1); the deal's ruling's server time is the hand's `dealTs`.
  Also `live`, `seatOf`, `waitingFor`, `nextHandAt`, `nextNo`, `canDeal`, `waitingOnDealer`, `sanitize`.
- `commit.js`, `seal.js` (from poker): a salted SHA-256 commitment per deck place, checked as each card is shown; each page's P-256 key
  as a player value, and AES-GCM sealing of what each page may see.
- `alias.js`, `mask.js`, `diff.js` (pure): each page holds a masked state, the full state's shape with every card it can't see replaced
  by a stand-in (a real id of a hidden card from the same pack). `Aliases` keeps each viewer's stand-ins (`hide`, `reveal`, `of`,
  `list`, `take` → the swaps since the last update); `startViews`, `maskUpdate` → { swaps, events, ops, hash }, `applyUpdate(game,
  last, update)` (null if it doesn't hash as the dealing page's); `diff`, `patch`, `hashOf`.
- `referee.js` (pure): the dealing page's hand: `Referee.deal(game, { options, dealer, rng, no })` shuffles and commits, `first()` and
  `rule(move, { ts, start })` (the move's server time and the deal's, for a game whose rules run on the room's clock) give each ruling's
  public part and one update per viewer (each names its hand `no`, deal `c`, ruling `k` and viewer
  `v`), `whole(v)`, `view(seat)` (a robot's), `toJSON()` / `Referee.from()` (kept in sessionStorage, so a reloaded dealing page carries on).
- `status.js` (pure): `statusLine(x) → { text, key }`: what the table waits for.
- `room-page.js`: `RoomPage`, the controller `app.play` runs in a room. Every page applies the log, draws its own masked state through
  the game's controller, swaps stand-ins as cards are named, asks you on your turn, and skips to now when it's behind (in the background,
  more than six updates waiting, one 8 s late, or a state that doesn't hash). The dealing page (the table screen, else whoever pressed
  Deal from my page, else the p3p2 host, else anyone here) deals, rules on each move, plays the robots and any player whose clock ran
  out or who is away ("Robot playing for Ada"; their next move takes the seat back), and seals each page its update (`sendEach` on
  `upd`; a page that lacks its state asks on `catch`). A hand waiting 30 s on a quiet dealing page is cancelled and dealt again.

A game's `src/room.js` (Crazy Eights' is the example):

```js
export const ROOM = {
  seats: { min, max },
  cardKeys: new Set([...]),      // the state's and events' keys holding a card or a list of cards
  historyKeys: new Set([...]),   // keys holding a record of what happened (no stand-in is swapped there)
  cards(options), create(options, rng, { deck, dealer }), apply(state, move, rng), legal(state, seat), view(state, seat),
  turn(state), over(state), scores(state),   // over may be true at the deal (Blackjack's dealer blackjack): the deal's ruling is then the last
  holds(state, seat),            // the seat's own hand: all a seat may be shown beyond what everyone is
  faceUp(state),                 // the cards lying face up now: all everyone may be shown
  hidden(state, v),              // the cards viewer v can't see at the deal, in the deal's order
  see(event, v, aliases),        // aliases.reveal(v, card) for what the event shows v; aliases.hide(v, cards) for cards put face down again
  mask(state, v, aliases),       // the state as v's page holds it (aliases.list / aliases.of for what it can't see)
  maskEvent(event, v, aliases),  // the event as v's page is told it
  // optional:
  newMatch(settings), addHand(match, scores, result),   // the room's match, when it isn't points to a target (levels, rubbers)
  result(state),                 // the hand's own record for addHand (Bridge's contract and tricks)
  valid(state, move),            // whether the rules take a robot's move, when legal() lists a spread of moves, not every one
  open(state), openMove(full, { now, start, robots, persona }), tableMoves(state)
                                 // an open phase (anyone may move; apply gets { ts, start }); the table's or a robot's move when due,
                                 // on the dealing page; the table's moves, for the property tests (Shengji's deal)
};
export const options = (settings, match) => ({ ... });   // the game's options for a room's settings (and the match: the level, the vulnerability)
export async function controller(app, page) {}    // the game's controller in room mode (room-page.js lists what it gives)
export const verb = 'play';                       // optional: "Ada to play"
export const openText = '…';                      // optional: the status line in an open phase
```

The controller's optional room hooks beyond the required ones: `seatNames({ names, colors, hand })` (someone sat down or left; without
it the page sets the plates and the controller's `names`/`colors` arrays), `resultCard(…)`, `roomSheet({ match, names })` (a score sheet
for a match that isn't points), `matchCard({ match, names, me })` (a team's win), `drawnProblems()`.

`tests/room-props.mjs`'s `roomProperties(ROOM, { hands, options, seed })` checks a game's room.js over many random hands: nothing
leaks (renaming what a viewer can't tell apart changes nothing it's sent; what everyone is shown lies face up; what a seat is shown
beyond that is in its hand; a masked state names only cards face up or in your hand), your choices on your page are the moves the
dealing page accepts, and every page rebuilt from its updates is the dealing page's. `tests/room-state.test.mjs` plays the log and the
referee without a server; `npm run mp` plays two rooms on a real one and checks every page's drawing, hands and frames.

### Races — `net/race.js`, `net/race-page.js`

A patience game's room is a race: a game's `room.js` with `export const kind = 'race'` gets `RacePage` instead of `RoomPage`, and its
definition sets `race: true` (the menu says Race your friends). Everyone plays the same deal from its number, each pressing Start when
ready; the time is the server's, from your `begin` to your `result`, and doesn't stop for a pause.

- `race.js` (pure): `createRace(settings, game)`, `raceApply(net, op, { pid, ts }, game) → { net, error }`. Ops: `name`, `race { no,
  mode, seed }` (anyone starts the next one; the log's order settles two at once; a new room's host starts race 1), `begin { no }`,
  `result { no, won, score, moves }` (moves: the game's encoded trail, undos included), `rank { by: 'time' | 'score' }`, `hints { on }`.
  Every page replays each result on the deal (`checkResult`): a move that isn't legal, a win the moves don't reach, or a score above what
  the moves make at any time in the last `LATE_RESULT_S` (30 s, for a result a dropped connection held back) takes it off the board, with
  its reason. `board(net, race, { live, now, here })` orders it: wins by time, then the rest by score (or every finisher by score), racers
  still going (presence: `{ no, home, moves }`), then results taken off. The moves of races a dozen back leave the state.
- `race-page.js`: `RacePage`. The race card between races and at your end (the board, Start, the next race: any mode, the ranking); while
  you race, the status line carries the others' progress. A reload carries on from your moves (kept in sessionStorage). A result for your
  page from elsewhere stops your race there. The pause screen gives up the race or turns the room's hints on or off.

A race game's `src/room.js` (Solitaire's is the example):

```js
export const kind = 'race';
export const RACE = {
  modes: [{ id, label }], total,          // total: the cards that go home (52)
  optionsOf(mode), seedOk(mode, seed), pickSeed(mode, rng, recent), winnable(mode, seed),
  start(mode, seed) → state, apply(state, move) → { state, error }, won(state), home(state),
  score(state, seconds, won, trail),      // trail: every move and undo (Spider's undo costs a point)
  label(race),                            // "Race 3: draw 1, deal 48211"
  encode(trail) → text, decode(text) → trail   // about four characters a move: it goes in the room's log
};
export async function controller(app, page) {}   // the game's controller; RacePage calls its race(r) (below)
```

The game's definition names the rule setting whose values are the race's mode ids as `raceKey` (Spider: `'suits'`); without one it is
`'draw'` (Solitaire). The room page offers it as the first race's mode.

The controller's `race({ no, seed, mode, options, label, beginAt, now, hints, trail, onMove(trail, state), onEnd(out) })` plays the deal
on the server's clock, calls `onMove` after every move and undo, and `onEnd({ won, trail, score })` the moment the race ends (before any
win flourish), then resolves with the same; `command('abort')` ends it at once with `{ aborted: true }`.

## Patience — `patience/`

The pieces Klondike and Spider share. Every piece takes the game's `faceOf(card)` (one pack: the card; two packs: `card % 54`); the
rules, solver and deals stay in each game.

- `layout.js`: `tableau({ width, height, safe, columns, minDepth, gap })` → the region, `top[n]` and `cols[n]` (a row of places over the
  columns), `colTop`, `bottom`, the camera's `band` and `pitch`, `cardPx`; `gap` sets the columns closer (Spider's ten: 0.06 of a card's
  width against Klondike's 0.12); `spacing(down, up, top, bottom)` closes a column up so it never runs off the screen; `reserves`,
  `framePoints`, `ringFor`, the gaps, and `INDEX_SHARE` / `BIG_INDEX_SHARE` (the corner index's height as a share of a card's, to check a
  layout reads at 12 px).
- The big index: `table.atlas.setBigIndex(on, showing)` redraws the faces with the index only, large (`faces.js`: the rank and its suit
  side by side, 30% of the card's height), for a screen where the jumbo index would read under 12 px. Spider turns it on for a phone's ten
  columns and off when it leaves; any game can, as `setFourColor` does for the four-colour deck.
- `solver.js`: `solverHost(load, worker, { limitMs, budget, pageBudget })`: the game's `decide` in its worker, or on the page with
  `pageBudget` (no worker, or one that didn't answer within `limitMs`). The robots' host (`bots/host.js`) takes a third argument to
  `decide(view, ctx, localCtx)` for that.
- `view.js`: `PatienceView`, which a game subclasses with `layout(dims)`, `poses(state, L)`, `spot(L, name)` and `places(L, state, marks)`
  (outline marks `SLOT`: plain, ace, turn, done, king). It frames the camera, sizes the pillows, draws the outlines in one mesh, and gives
  `column(col, down, i)`, `columnLanding`, `slotRect(name)`, `sync(state, { moving, duration, stagger, lift, instant, order })`,
  `marks(state, { glow })`, `floorAt(x, y)`, `put()`, `jitter(c)`, `RAISE`.
- `input.js`: `pressOnTable(ctl, x, y, e)` (a press on a card is a tap or a drag: the controller's `hit`, `tap`, `dragStart`, `dragMove`,
  `dragEnd`, `dragCancel`), `bestPlace(moves, rank)` (a tap's move).
- `drag.js`: `new Drag(view, hit, x, y, moves)`, `move(x, y)`, `drop(place) → move | null` (the nearest legal place within 1.6 cards; a
  column takes a drop anywhere along it).
- `history.js`: `History` (`push(state, move)`, `undo()`, `moves`, `trail` with `UNDO`), `replay(state, trail, apply)`.
- `auto.js`: `autoComplete(ctl, next)`. `flourish.js`: `cascade(table, order, box)`, `skipCascade()`.
- `stats.js`: `recordGame(mode, { won, score, seconds, moves, deal, random, home })`, `recentGames()`, `modeStats(modes)`,
  `modeRows(stats, [[mode, label]], clock)`. `solverHost` (above) → `{ solve(state), dispose() }`.

## The build — `vite.js`

`makeConfig({ id, title, pinyin, chinese, tagline, accent, port, versionCorner: 'top-left' | 'bottom-left' })`: injects the loading
screen (`loading.html`) with the title (the English name: Fight the Landlord, not Dou Dizhu), the line under it (`pinyin chinese ·
tagline`, or the tagline alone; the menu shows the same), the fork and Maize.Live links and the `v.<4-char commit>` tag, defines
`__SINGLE__` and `__GAME__`, splits `tutorial`, `bots`, `lessons`, a room's code (`net/` but its boot, each game's `room.js`, and
p3p2's own lazy parts) into lazy chunks, serves every game with the CSP `cspFor()` (`connect-src 'self' https: wss:`, for anyone's p3p2
server), keeps `@p3p2/client` out of Vite's dependency optimising, writes `dist/_headers`, and with `--mode single`
builds the one-file download into `dist/<id>.html`.

## Tools — `tools/`

Run from a game's folder through its `package.json` scripts: `check-budget` (260 KB gzip before play), `check-dist` (the single file,
the version, no outside requests, the links), `predeploy`, `perf`, `loadtime`, and `play/`: `run` (`npm run play -- <strategy> <level>
<hands> [profile]`), `lessons`, `viewports`, `look`, `reel`, `mp` (`npm run mp -- [handsA] [handsB]`: two rooms on a local p3p2 server
in Docker, `p3p2/p3p2:0.2.0`, played through the interface with the game's Solid strategy; privacy over every frame: no salt of a card
never shown, and mid-hand no salt of a card not yet shown by the time its ruling's frame arrives; for a race game, `npm run mp -- [races]`:
three racers, a reload, giving up and a forged result; see Rooms), and `tamper(op)` in the test hook (an op sent as this page). `play/lib.mjs` serves `dist/` as Cloudflare would and drives Chrome;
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
export function handOver(s) {}                           // optional: a game with no result card between hands (Blackjack): the hand's
export async function nextHand(game, lib) {}             //   line when it's over, and how to go on (npm run play counts hands by them)
export const MP = { rules: {}, minutesPerHand: 1, hands: { A: 20, B: 12 } };  // optional: npm run mp's room rules, time a hand and the
                                                         //   rooms' hands when none are given (Go Fish: the quick ending, 6, 11 and 8)
```

`s` is `window.__game.state()`; `lib` is `shared/tools/play/lib.mjs`: `tapCard(game, c)`, `tapTableCard(game, c)`, `tapAt(game, x,
y)`, `act(game, id)` (an action-bar button), `press(game, selector)`, `state(game)`, `until(game, fn)`, `screenshot(game, path)`.
The harness can't swipe on a touch screen yet, so swipe selection is checked by hand.
`tools/policies.mjs` holds the same strategies as plain functions of a view for `balance.mjs`, which plays them headless against each
difficulty; `sim.mjs` plays robots against robots and checks Hard > Normal > Easy.
