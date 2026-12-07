# Merge 2: wave 2 (Dou Dizhu, Guandan, Shengji)

The three games were built side by side in this checkout, each in its own `games/<id>/`, on top of the wave 1 commit (9f4e174). Each
session's summary is `ai/next_0/<id>.md`.

## Shared requests applied

| From | Request | Change |
|---|---|---|
| Dou Dizhu 1 | Groups pointed at the wrong cards after a play | `hand/hand.js` `setGroups` keeps groups by card, not by position. Cards added later form a group of their own. Dou Dizhu's regroup after a play stays; it's now harmless. |
| Dou Dizhu 2 | A game can't add rows to Settings | `app.js`: `game.settingsRows: [{ key, label, options, note }]`, shown after Sound, saved at the top level of the settings, and passed to `controller.onSetting(key, value)`. Dou Dizhu now has Card counter (Auto, On, Off) and Group my hand there, as well as at the table. |
| Dou Dizhu 3 | Long toasts shrank to half the screen | `ui/style.css`: `.toast` has `width: max-content` (under its `max-width`) |
| Dou Dizhu 4 | On a landscape phone the hint button covered a plate | `ui/style.css`: on landscape phones the hint button joins the top row of corner buttons. `ui/plates.js`: plates keep clear of the corner buttons' real places (hidden ones included, so a plate doesn't move when the hint button appears), to their left or else below them. Dou Dizhu's CSS move is removed. |
| Guandan 1 | The toast covered the plates on an upright phone | `ui/plates.js` sets `--toast-top` on `#ui` to the foot of the plates' band, and `.toast` uses it. Guandan still pushes it below its badge with its own rule. |
| Guandan 2 | `setBand` replaced the whole default band | `table.js`: `setReserveTop(px)` leaves room under the plates' band on an upright phone. Guandan uses it instead of its copy of the default band. |
| Guandan 3 | Nothing told a game when the plates moved | `ui/plates.js`: `plates.onPlace`, a set of functions called after each placing. Guandan's wrapper around `place()` is replaced by it. |
| Guandan 4 | The wild star is covered in a fanned hand | **Not changed.** Guandan sorts wilds last, so theirs shows. Moving the star means a shader change I'd want to check by eye. |
| Guandan 5 | Pip's small button sat under a game's badge | `tutorial/coach.js`: the small button picks the first of a few spots that's clear of your hand, the plates, the action bar and the game's `avoidRects()`. Guandan's CSS move is removed. |
| Guandan 6 | Columns never fell back | `hand/layout.js`: Columns that don't fit try two rows, then three |
| Shengji 1 | The trick engine can't check Shengji's follows and throws | `rules/tricks.js`: optional `valid(state, move)` (check a play directly) and `replace(state, move, events)` (the cards actually played). There's a new test. Shengji keeps its own trick loop, which already works. |
| Shengji 2 | Dealt cards jumped into the hand | `hand/hand.js` `add()` marks the new cards as flying before it lays the hand out. Shengji's own marking is removed. |
| Shengji 3 | A card in flight when the screen turned landed at the old spot | `cards/deck-view.js`: each `move()` has a token; a later `move()` or a `set()` with a position stops the flight, and `stop(i)` stops it where it is. Shengji's re-snap after a turn stays (it's how it re-places its cards). |
| Shengji 4 | Pip's bubble covered the button it asked you to press | `tutorial/coach.js`: the bubble keeps clear of the action bar. Shengji's own rect for it is removed. |
| Shengji 5 | `avoidBelow` had one owner | `ui/actions.js`: a set, `actions.avoid`, of functions the bar keeps above, alongside the shell's `avoidBelow`. Shengji adds its HUD rule and deletes it on leaving, instead of saving and restoring the shell's. |
| Shengji 6 | The throw check counts partner too | **A rules question for you, not changed.** Shengji follows Pagat (any other player, partner included, could beat part of a throw). The plan says "an opponent". |
| Shengji (layout note) | Wide plates overlapped in the top band on a 360 px phone | `ui/plates.js`: the band's plates are spaced evenly, then pushed apart where they would touch |

`shared/API.md` documents all of these.

## Also changed in the merge

- `ui/style.css`: on an upright phone, toasts keep clear of the corner buttons' column (Dou Dizhu's rule, now shared and removed from
  its CSS)
- Dou Dizhu uses `table.setReserveTop` for its HUD's row instead of its own copy of the camera band

## Checks after the merge

All pass. The numbers are in `ai/next_0.md`.
