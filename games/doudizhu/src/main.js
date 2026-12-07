// A placeholder until this game's session builds it: the shared shell over the carpet, with no Play yet. Replaced by the game's own
// definition (src/game.js) as its part of plan 0 lands.
import { boot } from '@card/shared/boot.js';

boot({
  tagline: 'Coming soon',
  cardSize: 'poker',
  table: { count: 52, seats: 4, direction: 'cw', palette: 'poker' },
  menu: () => [{ id: 'soon', title: 'Coming soon', sub: 'This game is still being built', onClick: () => {} }],
  rulesPage: () => ({ sub: 'Coming soon', body: ['The rules arrive with the game.'] })
});
