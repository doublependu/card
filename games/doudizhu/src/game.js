// Dou Dizhu's definition for the shared shell: the table, the menu, the rule settings, the rules page and the stats.
import './style.css';
import { h } from '@card/shared/ui/dom.js';
import { loadSave, saveMatch, ruleSettings } from '@card/shared/save.js';
import { DoudizhuGame, MIDDLE, doudizhuFit } from './play.js';
import { value, rankKey } from './rules/doudizhu.js';
import { suitOf } from '@card/shared/cards/ids.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const signed = (n) => (n > 0 ? `+${n}` : String(n));

export const game = {
  tagline: 'Two peasants against one',
  cardSize: 'bridge',
  table: {
    count: 54, seats: 3, direction: 'ccw', palette: 'brocade', deckSpot: MIDDLE, fitPoints: doudizhuFit, reserve: 17,
    // The plays lie well in from the seats, so a long one (a straight of 12) stays clear of its seat's plate; on an upright phone they
    // gather close round the middle, so the camera can come in near enough to read them
    playInset: 0.36, portraitPlayShare: 0.28,
    // Dou Dizhu's order: 3 low, then 2, the black joker and the red joker. Suits don't matter; columns group the hand by rank, as the
    // Chinese apps do (jokers go last in a suit sort).
    sortKeys: { rank: value, suit: (c) => (suitOf(c) < 0 ? 4 : suitOf(c)) * 15 + rankKey(c) }, columns: true, columnKey: rankKey
  },
  hand: { dim: true, columns: true },
  // Not rules: the card counter ('auto' opens it on Easy and in lessons) and Group, kept between games, and set from the table or Settings
  settings: { counter: 'auto', group: false },
  settingsRows: [
    { key: 'counter', label: 'Card counter', options: [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], note: 'The jokers, 2s and aces still out. Auto opens it on Easy and in lessons; a tap on it at the table also opens or closes it.' },
    { key: 'group', label: 'Group my hand', options: [[false, 'Off'], [true, 'On']], note: 'Arranges your hand into the plays a robot would make. The Group button at the table does the same.' }
  ],
  ruleDefaults: { reveal: true, hands: 10 },
  ruleSettings: [
    { key: 'reveal', label: 'The landlord’s cards', options: [[true, 'Turned up for all'], [false, 'Seen by the landlord only']], note: 'Pagat: the three cards are shown to everyone before the landlord takes them. Some groups keep them hidden.' },
    { key: 'hands', label: 'Match length', options: [[6, 'Short (6 hands)'], [10, 'Standard (10)'], [16, 'Long (16)']], note: 'The most points after this many hands wins. A hand everyone passes is dealt again and doesn’t count.' }
  ],
  stats: { hands: 0, handsWon: 0, points: 0, asLandlord: 0, landlordWon: 0, springs: 0, bestHand: 0 },
  statsRows: (s) => [['Matches played', s.played], ['Matches won', s.won], ['Hands played', s.hands], ['Hands won', s.handsWon],
    ['Landlord', s.asLandlord ? `${s.asLandlord} (won ${s.landlordWon})` : '0'], ['Points', signed(s.points)],
    ['Points a hand', s.hands ? (s.points / s.hands).toFixed(2) : '–'], ['Best hand', s.bestHand ? signed(s.bestHand) : '–'], ['Springs', s.springs]],
  menu(app) {
    const saved = loadSave().match;
    const r = ruleSettings();
    const items = [{
      id: 'play', title: 'Play', sub: `You and two robots; the most points after ${r.hands} hands wins`,
      onClick: () => { saveMatch(null); app.play(new DoudizhuGame(app, { seed: new URLSearchParams(location.search).get('seed') })); }
    }];
    if (saved?.match && !saved.match.over) {
      items.unshift({
        id: 'resume', title: 'Resume the match', sub: `${plural(saved.match.hands.length, 'hand')} of ${saved.options?.hands ?? r.hands} played · you have ${signed(saved.match.totals[0])}`,
        onClick: () => app.play(new DoudizhuGame(app, { rules: saved.options, match: saved.match }))
      });
    }
    return items;
  },
  lessons: () => import('./lessons.js'),
  room: () => import('./room.js'),
  rulesPage: () => ({
    sub: 'Fight the Landlord (Dou Dizhu, 斗地主), Pagat’s rules',
    body: [
      h('h3', {}, 'The aim'),
      'One player, the landlord, plays alone against the other two, the peasants, who play as a team. The first to play all their cards wins the hand for their side.',
      h('h3', {}, 'The cards'),
      h('ul', {},
        h('li', {}, '54 cards: the pack and two jokers. Suits don’t matter.'),
        h('li', {}, 'From high to low: red joker, black joker, 2, A, K, Q, J, 10 … down to 3.'),
        h('li', {}, 'Each player gets 17 cards. The last three lie face down: the landlord’s cards. One card is turned up during the deal, and whoever gets it bids first.')),
      h('h3', {}, 'Bidding'),
      h('ul', {},
        h('li', {}, 'In turn (anticlockwise), each player bids 1, 2 or 3, higher than the bid so far, or passes.'),
        h('li', {}, 'A bid of 3 ends the bidding at once; so do two passes in a row after a bid. The highest bidder is the landlord, and the bid is the stake.'),
        h('li', {}, 'If all three pass, the cards are thrown in and dealt again.'),
        h('li', {}, 'The landlord’s three cards are turned up for everyone to see, then join the landlord’s hand (20 cards). The landlord leads first.')),
      h('h3', {}, 'Playing'),
      h('ul', {},
        h('li', {}, 'The leader plays any combination. Each player in turn plays a higher combination of the same kind and size, or passes. Passing doesn’t stop you playing later in the round.'),
        h('li', {}, 'When two players in a row pass, the last to play leads again.'),
        h('li', {}, 'A bomb beats anything except a higher bomb or the rocket. The rocket beats everything.')),
      h('h3', {}, 'Combinations'),
      h('ul', {},
        h('li', {}, 'A single card; a pair; three of a rank.'),
        h('li', {}, 'Three of a rank with a single, or with a pair (any rank).'),
        h('li', {}, 'A straight: five or more ranks in a row, from 3 up to A (no 2s or jokers).'),
        h('li', {}, 'Pairs in a row: three or more pairs of consecutive ranks, 3 to A (334455).'),
        h('li', {}, 'An airplane: two or more triples of consecutive ranks (333444), alone, with one single per triple (wings: 333444 + 7 9), or with one pair per triple (333444 + 77 99).'),
        h('li', {}, 'Four with two: four of a rank with two singles, or with two pairs. It isn’t a bomb.'),
        h('li', {}, 'A bomb: four of a rank. The rocket: both jokers.'),
        h('li', {}, 'Combinations of the same kind compare by their main rank (the triples, the four, the top of a run); what they carry doesn’t count.')),
      h('h3', {}, 'Scoring (points only)'),
      h('ul', {},
        h('li', {}, 'The stake is the bid, doubled for every bomb or rocket played.'),
        h('li', {}, 'It doubles again for a spring (the landlord goes out before either peasant plays a card) or an anti-spring (a peasant goes out after the landlord’s first lead and nothing more).'),
        h('li', {}, 'If the landlord wins, each peasant loses the stake and the landlord gains twice the stake; if the peasants win, it’s the other way round.'),
        h('li', {}, 'The most points after the match’s hands (10 by default) wins.')),
      h('h3', {}, 'House rules (Settings)'),
      h('ul', {},
        h('li', {}, 'The landlord’s cards can be kept hidden from the peasants.'),
        h('li', {}, 'Match length: 6, 10 or 16 hands.')),
      h('h3', {}, 'Controls'),
      'Tap cards to select them (swipe across to select several), then Play (Enter), or Pass (P). Hint (H) cycles through the plays that beat the table. A double tap plays the smallest play holding that card. Group (S) arranges your hand into the plays a robot would make. Bid with the 1, 2, 3 and Pass buttons (or those keys). The counter at the top shows how many jokers, 2s and aces are still out; tap it to open or close it. Esc pauses.'
    ]
  })
};
