// Crazy Eights' definition for the shared shell: the table, the menu, the rule settings, the rules page and the stats.
import './style.css';
import { h } from '@card/shared/ui/dom.js';
import { loadSave, saveMatch, ruleSettings } from '@card/shared/save.js';
import { rankOf, suitOf } from '@card/shared/cards/ids.js';
import { EightsGame, STOCK, eightsFit } from './play.js';

export const game = {
  tagline: 'Match the suit or the rank; eights are wild',
  cardSize: 'bridge',
  table: {
    count: 52, seats: 4, direction: 'cw', palette: 'poker', deckSpot: STOCK, fitPoints: eightsFit, reserve: 5,
    sortKeys: { rank: (c) => rankOf(c) * 4 + suitOf(c), suit: (c) => suitOf(c) * 13 + rankOf(c) }
  },
  hand: { dim: true },
  ruleDefaults: { players: 4, draw: 'one', party: false, target: 100 },
  ruleSettings: [
    { key: 'players', label: 'Players', options: [[2, '2'], [3, '3'], [4, '4'], [5, '5']] },
    { key: 'draw', label: 'When you can’t play', options: [['one', 'Draw one'], ['until', 'Draw until you can']] },
    { key: 'party', label: 'Party cards', options: [[false, 'Off'], [true, 'On']], note: 'A queen skips the next player, an ace reverses, a 2 makes the next player draw two unless they play a 2.' },
    { key: 'target', label: 'Match to', options: [[50, '50'], [100, '100'], [200, '200']] }
  ],
  stats: { hands: 0, handsWon: 0, points: 0 },
  statsRows: (s) => [['Matches played', s.played], ['Matches won', s.won], ['Hands played', s.hands], ['Hands won', s.handsWon], ['Points scored', s.points]],
  menu(app) {
    const saved = loadSave().match;
    const r = ruleSettings();
    const items = [{
      id: 'play', title: 'Play', sub: `You and ${Number(r.players) - 1} robot${Number(r.players) === 2 ? '' : 's'}, first to ${r.target}`,
      onClick: () => { saveMatch(null); app.play(new EightsGame(app, { seed: new URLSearchParams(location.search).get('seed') })); }
    }];
    if (saved?.match && !saved.match.over) {
      items.unshift({
        id: 'resume', title: 'Resume the match', sub: `${saved.match.hands.length} hands played · you have ${saved.match.totals[0]}`,
        onClick: () => app.play(new EightsGame(app, { players: saved.players, rules: saved.options, match: saved.match }))
      });
    }
    return items;
  },
  lessons: () => import('./lessons.js'),
  room: () => import('./room.js'),
  rulesPage: () => ({
    sub: 'Crazy Eights, the classic rules',
    body: [
      h('h3', {}, 'The aim'),
      'Be the first to play all your cards. Each hand, the player who goes out scores the cards left in everyone else’s hands. The first to the target (100 points) wins the match.',
      h('h3', {}, 'The deal'),
      'Each player gets 5 cards (7 with two players). The rest are the stock, face down, and its top card is turned up to start the discard pile.',
      h('h3', {}, 'Your turn'),
      h('ul', {},
        h('li', {}, 'Play a card that matches the top card of the pile by suit or by rank. A 7♥ goes on any heart or any 7.'),
        h('li', {}, 'An 8 is wild: play it on anything and name the suit the next player must follow.'),
        h('li', {}, 'If you can’t play (or don’t want to), draw a card from the stock. If it can be played, you may play it at once; if not, your turn is over.'),
        h('li', {}, 'When the stock runs out, the discards (all but the top card) are shuffled into a new stock.')),
      h('h3', {}, 'Scoring'),
      'Cards left in hand count 50 for an 8, 10 for a king, queen or jack, and their number for the rest (an ace is 1).',
      h('h3', {}, 'House rules (Settings)'),
      h('ul', {},
        h('li', {}, 'Draw until you can play, instead of drawing one.'),
        h('li', {}, 'Party cards: a queen skips the next player, an ace reverses the direction, and a 2 makes the next player draw two unless they play a 2 of their own, which passes four on.'),
        h('li', {}, '2 to 5 players, and a match to 50, 100 or 200.')),
      h('h3', {}, 'Controls'),
      'Tap a card to play it. Tap the stock (or Draw, or D) to draw. ← → and Space or Enter play from the keyboard. Esc pauses.'
    ]
  })
};
