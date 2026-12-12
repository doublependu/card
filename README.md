# card

Ten card games on one cream carpet, each its own small site: you against robots or friends, with a coach (Pip) who teaches each game
from the first card.

| Game | Play | Folder | Players | What it is |
|---|---|---|---|---|
| Crazy Eights | [ca0.maize.live](https://ca0.maize.live) | [`games/crazy-eights`](games/crazy-eights) | 2-5 | Match the suit or the rank; eights are wild |
| Big Two | [ca1.maize.live](https://ca1.maize.live) | [`games/big-two`](games/big-two) | 4 | Climb with singles, pairs and poker hands; 2s are high |
| Solitaire | [ca2.maize.live](https://ca2.maize.live) | [`games/solitaire`](games/solitaire) | 1 | Klondike |
| Bridge | [ca3.maize.live](https://ca3.maize.live) | [`games/bridge`](games/bridge) | 4 | Contract bridge, with MiniBridge to start |
| Fight the Landlord | [ca4.maize.live](https://ca4.maize.live) | [`games/doudizhu`](games/doudizhu) | 3 | Dou Dizhu 斗地主: two peasants against one |
| Throwing Eggs | [ca5.maize.live](https://ca5.maize.live) | [`games/guandan`](games/guandan) | 4 | Guandan 掼蛋: two decks, partners, climb through the levels |
| Tractor | [ca6.maize.live](https://ca6.maize.live) | [`games/shengji`](games/shengji) | 4 | Tuolaji 拖拉机, Shengji 升级, 80 Points 八十分: trumps, points and levels |
| Blackjack | [ca7.maize.live](https://ca7.maize.live) | [`games/blackjack`](games/blackjack) | 1-5 | Twenty-one against the house, for points; Pip knows the basic strategy |
| Go Fish | [ca8.maize.live](https://ca8.maize.live) | [`games/go-fish`](games/go-fish) | 2-6 | Ask for the cards you need, or go fish; most books wins |
| Spider | [ca9.maize.live](https://ca9.maize.live) | [`games/spider`](games/spider) | 1 | Spider solitaire in one, two or four suits |

Each game loads in about a second, runs on a five-year-old laptop without a graphics card and on an entry-level phone, picks its
graphics level from a quick look at the device (with Low, Medium and High in Settings), and comes as a single HTML file to download
and play offline.

## Layout

One npm workspace: `shared/` holds everything the games have in common (the table, the cards and their shuffles, your hand, the menus,
saving, the robots' plumbing, the lesson engine, the build and the tools; see [`shared/API.md`](shared/API.md)), and each folder in
`games/` adds one game's rules, robots, table flow and lessons. Each game deploys as its own assets-only Cloudflare Worker at its own
subdomain of maize.live.

## Run

```sh
npm install
npm run dev -- crazy-eights    # one game at http://localhost:52xx (no name: the list)
npm test                       # every game's and the shared tests
npm run build                  # every game: dist/ and the single-file dist/<id>.html
```

In a game's folder (`cd games/crazy-eights`, or `-w games/crazy-eights` from here): `npm run dev`, `npm test`, `npm run sim`,
`npm run balance`, `npm run build`, then the browser checks against the build: `npm run play -- solid normal 5`, `npm run lessons`,
`npm run viewports`, `npm run look`, `npm run perf`, `npm run loadtime`, and `npm run mp` for rooms. They drive the installed Chrome
and write videos and screenshots to `recordings/<id>/`, which git ignores.

## Multiplayer

**Play with friends** (**Race your friends** in the solitaires) opens a room on a p3p2 server: a free temporary one at
[hub.p3p2.me](https://hub.p3p2.me) (one room, up to 5 people, an hour), or [your own](https://maize.live/setup-p3p2.html). Its owner
makes a room for the game's address and shares the invite link or QR code; each player plays on their own phone, tablet or computer.

- **Card games** (Crazy Eights, Big Two, Bridge, Fight the Landlord, Throwing Eggs, Tractor, Blackjack and Go Fish): one page deals
  each hand. That's the table screen if there is one (**This screen is the table**, in the pause menu of a page that hasn't sat down),
  else the player who pressed **Deal from my page**, else whoever opened the room, else anyone who's here. Nobody needs a second
  screen. The dealing page commits to every card before the deal, seals each hand to its player, rules on each move and opens each
  card as it's shown, so the deal can be checked; but its browser's developer tools could see the deck, so use a table screen when it
  matters. Every other page holds only what its seat may see. Robots fill the empty seats if the room wants them, and play for anyone
  whose time runs out or whose page goes away, until their next move. A status line says what the table is waiting for ("Sprocket to
  play · 14 s"); a page that was in the background catches up at once. If the dealing page goes quiet for 30 s, the hand is dealt
  again from another page and the score stands. In Bridge the declarer plays dummy's cards (a human dummy watches), and a claim is
  checked against every lie of the cards before it's accepted. In Tractor the deal runs on the room's clock, so everyone may declare
  trumps as their cards come.
- **Races** (Solitaire and Spider): everyone plays the same deal, each from their own Start. Every page replays each result's moves
  from the seed and drops one that doesn't add up, and the results board stays in the room: wins by time, then the rest by score.

Pages on another version of the game's room code can't join a room together. The single-file download can't play in a room: sealing
cards needs a secure (https) page.

## Deploy

```sh
npx wrangler login
npm run deploy -- --dry-run          # every game: build, then check what would upload
npm run deploy                       # every game with a wrangler.jsonc
npm run deploy -w games/bridge       # one game
```

Each `wrangler.jsonc` serves its game at one address only: a Custom Domain, `ca0.maize.live` to `ca9.maize.live` (the Play column
above). `"workers_dev": false` turns off the `<name>.<account>.workers.dev` address and `"preview_urls": false` turns off preview
URLs. The `maize.live` zone has to be in the Cloudflare account you deploy from; the first deploy creates each subdomain's DNS record
and certificate (keep the `caN` names free of other DNS records, or the deploy stops).

## Fork a game

Each game's page links to its folder here. Fork the repo, keep `shared/` and the game you want, run `npm install` at the root, and
change the game's name in its `package.json`, `wrangler.jsonc` and `vite.config.js`. Point the `routes` in `wrangler.jsonc` at a
domain of yours, or delete them and set `"workers_dev": true` for a workers.dev address. Each game's README says what's in it.

## Licence

GPL-3.0 (`LICENSE`). three.js (MIT), the p3p2 client with lean-qr (both MIT) and the Overpass font (OFL) ship with each game: see
`THIRD_PARTY_NOTICES.md`.

## Backed by

Man & Bot

Web games,
- browse and play on [Maize.Live](https://maize.live),
- watch on YouTube [@RadWebGame](https://www.youtube.com/@RadWebGame),
- latest on X [RadWebGame](https://x.com/RadWebGame).
