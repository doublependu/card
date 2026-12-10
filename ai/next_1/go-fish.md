# Go Fish (Part 5): summary

`games/go-fish/`, port 5209, `ca8.maize.live`. Two to six players, you and robots; most books wins. Screenshots:
`go-fish/small-phone.png`, `go-fish/laptop.png`.

## What's in

- **Rules** (`src/rules/fish.js`): Pagat's Go Fish as a pure reducer with `mask`/`maskEvents`. Ask a player for a rank you hold; go
  again when you're given cards or fish the rank you asked for; a book goes down as soon as you have four. Played until all 13 books
  are down (a player with no cards draws on their turn while the pond lasts). Settings: Pagat's quick ending, and whether the turn
  passes left or to the player who said "Go fish".
- **Robots** (`src/bots/decide.js`): they remember the asks (Easy only the last couple, with slips; Normal most; Hard every one) and
  ask where a rank is known to be.
- **The table**: tap a card, then a player's plate or Ask; the pond in the middle; books laid by each plate; the asks list (a setting).
- **Words and Why?** (`src/words.js`, `src/explain.js`): every string in one place, and the game's Why?.
- **Lessons** (4): asking and books, Go fish!, remembering who asked, strategy.
- **Room** (`src/room.js`): 2-6 seats; hidden, the others' hands and the pond; shown, what's handed over, a lucky fish and the books.
- **Tools**: `sim`, `balance`, `strategies` (Novice, Solid, Clicker, Learner) with `MP` for `npm run mp`.

## Measured

- `npm test`: 10 pass (rules, invariants over random games, room masking for 2-6 players).
- Build: 216.9 KB gzip before play (budget 260). `deploy --dry-run` ok.
- `sim` (2,000 games, 4 players): Easy 2.8%, Normal 26.5%, Hard 44.3% (a fair share 25%); 0 stuck. Hard > Normal > Easy.
- `balance` (800 games each): Novice v Easy 22.3%; Solid v Easy 75.7%, v Normal 31.6%, v Hard 20.8%; Learner v Easy 83.3%, v Normal
  37.5%. Every target met. A game takes about 3.5-4 minutes.
- `viewports`, `lessons` (laptop, phone, small-phone, tablet) and `play` (Solid, Novice, Clicker, Learner): see Merge 1 below for the
  re-runs after the wave's shared changes.
- `npm run mp`: a hand is a whole game, so the run sets the quick ending, 6 minutes a hand, and 11 and 8 hands (as many as room A's
  scripted events need). The 11 + 8 run before this one: room B passed everything; room A only ran out of time at 10 of 11 hands with 5
  minutes a hand. See Merge 1 below for the final run.

## Shared changes (made directly)

- `tools/play/mp.mjs`: a game's strategies may set `MP = { rules, minutesPerHand, hands: { A, B } }`.

## Left

- `perf` and `loadtime` (Merge 1).
- The quick ending in a room makes the privacy check's control (cards never shown) depend on how a game ends; it usually leaves pond
  cards unseen, which is what the check needs.
