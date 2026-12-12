// Big Two's definition for the shared shell: the table, the menu, the rule settings, the rules page and the stats.
import './style.css';
import { h } from '@card/shared/ui/dom.js';
import { loadSave, saveMatch, ruleSettings } from '@card/shared/save.js';
import { BigTwoGame, MIDDLE, bigTwoFit } from './play.js';
import { value, rankKey, suitKey } from './rules/bigtwo.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const game = {
  tagline: 'Shed your hand first: twos are high, spades are top',
  cardSize: 'bridge',
  table: {
    count: 52, seats: 4, direction: 'ccw', palette: 'poker', deckSpot: MIDDLE, fitPoints: bigTwoFit, reserve: 13, portraitPlayShare: 0.3,
    // The far seat's plate sits below its fan, so the plays lie a little further in than the default (0.2) to stay clear of it
    playInset: 0.28,
    // Big Two's order: 3 low, 2 high; ♦ ♣ ♥ ♠. Columns group the hand by rank, as the Chinese apps do.
    sortKeys: { rank: value, suit: (c) => suitKey(c) * 13 + rankKey(c) }, columns: true, columnKey: rankKey
  },
  hand: { dim: true, columns: true },
  ruleDefaults: { players: 4, passFinal: false, target: 30 },
  ruleSettings: [
    { key: 'players', label: 'Players', options: [[4, '4'], [3, '3']], note: 'With three, each gets 17 cards and the spare goes to whoever holds the 3♦.' },
    { key: 'passFinal', label: 'After passing', options: [[false, 'Play again later'], [true, 'Out of the round']], note: 'Pagat’s main rule lets you play again later in a round after passing. In Indonesia a pass is final until the round ends.' },
    { key: 'target', label: 'Match length', options: [[15, 'Short (15)'], [30, 'Standard (30)'], [60, 'Long (60)']], note: 'The match ends when someone’s penalty points reach this; the lowest total wins.' }
  ],
  stats: { hands: 0, handsWon: 0, penalty: 0 },
  statsRows: (s) => [['Matches played', s.played], ['Matches won', s.won], ['Hands played', s.hands], ['Hands won (out first)', s.handsWon],
    ['Penalty points a hand', s.hands ? (s.penalty / s.hands).toFixed(1) : '–']],
  menu(app) {
    const saved = loadSave().match;
    const r = ruleSettings();
    const n = Number(r.players);
    const items = [{
      id: 'play', title: 'Play', sub: `You and ${n - 1} robots; the lowest penalty when someone reaches ${r.target} wins`,
      onClick: () => { saveMatch(null); app.play(new BigTwoGame(app, { seed: new URLSearchParams(location.search).get('seed') })); }
    }];
    if (saved?.match && !saved.match.over) {
      items.unshift({
        id: 'resume', title: 'Resume the match', sub: `${plural(saved.match.hands.length, 'hand')} played · you have ${plural(saved.match.totals[0], 'penalty point')}`,
        onClick: () => app.play(new BigTwoGame(app, { players: saved.players, rules: saved.options, match: saved.match }))
      });
    }
    return items;
  },
  lessons: () => import('./lessons.js'),
  room: () => import('./room.js'),
  rulesPage: () => ({
    sub: 'Big Two (Choh Dai Di), Pagat’s rules',
    body: [
      h('h3', {}, 'The aim'),
      'Be the first to play all your cards. Everyone else pays penalty points for the cards they still hold, and the lowest total wins the match.',
      h('h3', {}, 'The cards'),
      h('ul', {},
        h('li', {}, 'Four players get 13 cards each. Play goes to the right (anticlockwise).'),
        h('li', {}, 'The 2 is the highest rank, then A, K, Q, J, 10 … down to 3.'),
        h('li', {}, 'Suits break ties: ♠ beats ♥ beats ♣ beats ♦. The 3♦ is the lowest card, the 2♠ the highest.')),
      h('h3', {}, 'Playing'),
      h('ul', {},
        h('li', {}, 'Whoever holds the 3♦ leads, and the first play must include it.'),
        h('li', {}, 'You can play a single card, a pair, a triple (three of a rank), or a five-card hand.'),
        h('li', {}, 'Each player in turn beats the play on the table with a higher play of the same number of cards, or passes.'),
        h('li', {}, 'When everyone else has passed, the last player to play leads anything they like.'),
        h('li', {}, 'Passing doesn’t stop you playing later in the round.')),
      h('h3', {}, 'Comparing plays'),
      h('ul', {},
        h('li', {}, 'Singles: by rank, then suit. Pairs: by rank, then the suit of the higher card (9♠ 9♦ beats 9♥ 9♣). Triples: by rank.'),
        h('li', {}, 'Five-card hands, weakest to strongest: straight, flush, full house, four of a kind plus any card, straight flush.'),
        h('li', {}, 'Straights run from A-2-3-4-5 (the lowest) and 2-3-4-5-6 up to 10-J-Q-K-A (the highest); J-Q-K-A-2 isn’t one. They compare by the top card, then its suit.'),
        h('li', {}, 'Flushes compare by suit first, then by their top card. Full houses by the three, four of a kind by the four.')),
      h('h3', {}, 'Scoring'),
      'When someone goes out the hand ends. Cards left cost 1 point each if you have 1-9, 2 each for 10-12, and 3 each for 13 or more.',
      h('h3', {}, 'House rules (Settings)'),
      h('ul', {},
        h('li', {}, 'Three players: 17 cards each, and the spare card goes to whoever holds the 3♦ (to the 3♣’s holder if the spare is the 3♦).'),
        h('li', {}, 'Passing is final for the round (the Indonesian rule).'),
        h('li', {}, 'Match length: the first to 15, 30 or 60 penalty points ends the match.')),
      h('h3', {}, 'Controls'),
      'Tap cards to select them (swipe across to select several), then Play (Enter), or Pass (P). Hint (H) picks the plays that beat the table, one per press. A double tap plays the smallest play holding that card. Sort (S) switches between rank and suit. Esc pauses.'
    ]
  })
};
