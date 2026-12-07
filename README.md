# card

Seven card games on one cream carpet, each its own small site: you against robots, with a coach (Pip) who teaches each game from the
first card.

| Game | Folder | Players | What it is |
|---|---|---|---|
| Crazy Eights | [`games/crazy-eights`](games/crazy-eights) | 2-5 | Match the suit or the rank; eights are wild |
| Big Two | [`games/big-two`](games/big-two) | 4 | Climb with singles, pairs and poker hands; 2s are high |
| Solitaire | [`games/solitaire`](games/solitaire) | 1 | Klondike |
| Bridge | [`games/bridge`](games/bridge) | 4 | Contract bridge, with MiniBridge to start |
| Fight the Landlord | [`games/doudizhu`](games/doudizhu) | 3 | Dou Dizhu 斗地主: two peasants against one |
| Throwing Eggs | [`games/guandan`](games/guandan) | 4 | Guandan 掼蛋: two decks, partners, climb through the levels |
| Tractor | [`games/shengji`](games/shengji) | 4 | Shengji 升级: trumps, points and levels |

Each game loads in about a second, runs on a five-year-old laptop without a graphics card and on an entry-level phone, picks its
graphics level from a quick look at the device (with Low, Medium and High in Settings), and comes as a single HTML file to download
and play offline.

## Layout

One npm workspace: `shared/` holds everything the games have in common (the table, the cards and their shuffles, your hand, the menus,
saving, the robots' plumbing, the lesson engine, the build and the tools; see [`shared/API.md`](shared/API.md)), and each folder in
`games/` adds one game's rules, robots, table flow and lessons. Each game deploys as its own assets-only Cloudflare Worker.

## Run

```sh
npm install
npm run dev -- crazy-eights    # one game at http://localhost:52xx (no name: the list)
npm test                       # every game's and the shared tests
npm run build                  # every game: dist/ and the single-file dist/<id>.html
```

In a game's folder (`cd games/crazy-eights`, or `-w games/crazy-eights` from here): `npm run dev`, `npm test`, `npm run sim`,
`npm run balance`, `npm run build`, then the browser checks against the build: `npm run play -- solid normal 5`, `npm run lessons`,
`npm run viewports`, `npm run look`, `npm run perf`, `npm run loadtime`. They drive the installed Chrome and write videos and
screenshots to `recordings/<id>/`, which git ignores.

## Deploy

```sh
npx wrangler login
npm run deploy -- --dry-run          # every game: build, then check what would upload
npm run deploy                       # every game with a wrangler.jsonc
npm run deploy -w games/bridge       # one game
```

`"preview_urls": false` in each `wrangler.jsonc` keeps the Worker to its one address.

## Fork a game

Each game's page links to its folder here. Fork the repo, keep `shared/` and the game you want, run `npm install` at the root, and
change the game's name in its `package.json`, `wrangler.jsonc` and `vite.config.js`. Each game's README says what's in it.

## Licence

GPL-3.0 (`LICENSE`). three.js (MIT) and the Overpass font (OFL) ship with each game: see `THIRD_PARTY_NOTICES.md`.

## Backed by

Man & Bot

Web games,
- browse and play on [Maize.Live](https://maize.live),
- watch on YouTube [@RadWebGame](https://www.youtube.com/@RadWebGame),
- latest on X [RadWebGame](https://x.com/RadWebGame).
