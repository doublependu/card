// Go Fish's definition for the shared shell: the table, the menu, the rule settings, the rules page and the stats.
import './style.css';
import { h } from '@card/shared/ui/dom.js';
import { ruleSettings } from '@card/shared/save.js';
import { rankOf, suitOf } from '@card/shared/cards/ids.js';
import { FishGame, POND, fishFit } from './play.js';

export const game = {
  tagline: 'Ask for the cards you need, or go fish',
  cardSize: 'bridge',
  table: {
    count: 52, seats: 4, direction: 'cw', palette: 'knit', deckSpot: POND, fitPoints: fishFit, reserve: 5,
    sortKeys: { rank: (c) => rankOf(c) * 4 + suitOf(c), suit: (c) => suitOf(c) * 13 + rankOf(c) }
  },
  hand: { dim: false },
  // Not a rule: the asks log ('auto' opens it on Easy and in lessons)
  settings: { asksLog: 'auto' },
  settingsRows: [
    { key: 'asksLog', label: 'Asks list', options: [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], note: 'The last few asks and their answers, top left. Auto shows it on Easy and in lessons.' }
  ],
  ruleDefaults: { players: 4, ending: 'all', after: 'left' },
  ruleSettings: [
    { key: 'players', label: 'Players', options: [[2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']], note: 'With 2 or 3 players each gets 7 cards; with more, 5.' },
    { key: 'ending', label: 'The game ends', options: [['all', 'When all 13 books are made'], ['quick', 'When anyone runs out']], note: 'Pagat’s quick ending: the game stops as soon as a player has no cards or the pond is empty.' },
    { key: 'after', label: 'After “Go fish”', options: [['left', 'The turn passes left'], ['fisher', 'The one who said it goes next']], note: 'Some families pass the turn to the player who said “Go fish”.' }
  ],
  stats: { books: 0, ties: 0 },
  statsRows: (s) => [['Games played', s.played], ['Games won', s.won], ['Ties', s.ties], ['Books made', s.books], ['Books a game', s.played ? (s.books / s.played).toFixed(1) : '–']],
  menu(app) {
    const r = ruleSettings();
    const n = Number(r.players ?? 4);
    return [{
      id: 'play', title: 'Play', sub: `You and ${n - 1} robot${n === 2 ? '' : 's'}`,
      onClick: () => app.play(new FishGame(app, { seed: new URLSearchParams(location.search).get('seed') }))
    }];
  },
  lessons: () => import('./lessons.js'),
  room: () => import('./room.js'),
  rulesPage: () => ({
    sub: 'Go Fish, the family card game',
    body: [
      h('h3', {}, 'The aim'),
      'Make books: all four cards of one rank, like four 7s. Whoever has the most books at the end wins.',
      h('h3', {}, 'The deal'),
      'Each player gets 7 cards with 2 or 3 players, 5 with more. The rest are spread face down in the middle: the pond.',
      h('h3', {}, 'Your turn'),
      h('ul', {},
        h('li', {}, 'Ask one player for a rank you already hold: “Rivet, any 7s?”'),
        h('li', {}, 'If they have any, they must hand you all of them, and you ask again.'),
        h('li', {}, 'If they have none, they say “Go fish!” and you take a card from the pond. If it’s the rank you asked for, show it and go again. If not, your turn is over and play passes left.'),
        h('li', {}, 'When you have all four of a rank, lay the book down in front of you.'),
        h('li', {}, 'If you have no cards, take one from the pond on your turn. When the pond is empty too, you sit out.')),
      h('h3', {}, 'The end'),
      'The game ends when all 13 books are made. Most books wins; a tie shares the win.',
      h('h3', {}, 'House rules (Settings)'),
      h('ul', {},
        h('li', {}, 'The quick ending: the game stops as soon as someone runs out of cards or the pond is empty.'),
        h('li', {}, 'After “Go fish”, the turn can go to the player who said it, instead of to the left.'),
        h('li', {}, '2 to 6 players.')),
      h('h3', {}, 'Controls'),
      'Tap a card to choose its rank (all your cards of that rank lift), then tap a player’s name or an Ask button. Tap the pond (or Draw, or D) to draw when you have no cards. Esc pauses.'
    ]
  })
};
