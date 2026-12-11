// Blackjack's definition for the shared shell: the table (the dealer far, the seats in an arc), the menu, the rule settings, the rules
// page and the stats. No difficulty: the robots' play never changes your odds, so the Settings say how many sit down instead.
import './style.css';
import { h } from '@card/shared/ui/dom.js';
import { ruleSettings } from '@card/shared/save.js';
import { BlackjackGame, blackjackFit, seatAt } from './play.js';
import { edgeFor } from './rules/edges.js';
import { packs } from '@card/shared/cards/ids.js';

const signed = (x) => (x > 0 ? `+${x}` : String(x));

export const game = {
  tagline: 'Hit, stand, double or split: twenty-one, for points',
  cardSize: 'bridge',
  table: { count: 108, seats: 4, direction: 'cw', palette: 'club', seatAt, fitPoints: blackjackFit, deckSpot: { x: -0.2, z: -0.25 } },
  hand: { dim: false },
  menuCards: () => packs(2),
  noRobots: true,
  ruleDefaults: { robots: 2, decks: 2, h17: false, surrender: false, peek: true },
  ruleSettings: [
    { key: 'robots', label: 'Robots at the table', options: [[0, '0'], [1, '1'], [2, '2'], [3, '3'], [4, '4']], note: 'They play basic strategy, each with a habit of its own. They only change which cards come to you, never your odds.' },
    { key: 'decks', label: 'The shoe', options: [[2, '2 decks'], [1, '1 deck']] },
    { key: 'h17', label: 'The dealer on soft 17', options: [[false, 'Stands'], [true, 'Hits']] },
    { key: 'surrender', label: 'Late surrender', options: [[false, 'Off'], [true, 'On']], note: 'Give up your first two cards for half a point back, once the dealer is known not to hold blackjack (in the European game, a dealer blackjack still takes the whole point).' },
    { key: 'peek', label: 'The dealer’s second card', options: [[true, 'Face down, with a peek'], [false, 'After everyone plays (European)']], note: 'European: no hole card. A dealer blackjack then takes doubles, splits and surrenders too.' }
  ],
  stats: { pushes: 0, lost: 0, blackjacks: 0, points: 0, decisions: 0, chartPlays: 0 },
  statsRows: (s) => [['Hands', s.played], ['Won · pushed · lost', `${s.won} · ${s.pushes} · ${s.lost}`], ['Blackjacks', s.blackjacks],
    ['Points', signed(s.points)], ['Points a hand', s.played ? (s.points / s.played).toFixed(3) : '–'],
    ['Basic strategy', s.decisions ? `${Math.round((100 * s.chartPlays) / s.decisions)}% of ${s.decisions} plays` : '–']],
  menu(app) {
    const r = ruleSettings();
    const n = Number(r.robots ?? 2);
    // Baked (rules/edges.js): the calculator takes about half a second on a phone
    const edge = edgeFor({ decks: Number(r.decks ?? 2), h17: !!r.h17, surrender: !!r.surrender, peek: r.peek !== false });
    const odds = edge === null ? '' : ` · house edge ${(edge * 100).toFixed(2)}%`;
    return [{
      id: 'play', title: 'Play', sub: `${n ? `You and ${n} robot${n === 1 ? '' : 's'}` : 'Just you'} against Volt${odds}`,
      onClick: () => app.play(new BlackjackGame(app, { seed: new URLSearchParams(location.search).get('seed') }))
    }];
  },
  lessons: () => import('./lessons.js'),
  room: () => import('./room.js'),
  rulesPage: () => ({
    sub: 'Blackjack, for points',
    body: [
      h('h3', {}, 'The aim'),
      'Beat the dealer: finish nearer 21 than the dealer without going over. Cards 2-10 count as marked, picture cards 10, and an ace 1 or 11. A hand with an ace counted as 11 is soft.',
      h('h3', {}, 'Points, not money'),
      'Each hand is worth 1 point: a win +1, a loss −1, a tie (a push) 0. A blackjack (an ace and a 10-card as your first two) wins +1½. A double makes the hand worth 2. Your points add up in Stats.',
      h('h3', {}, 'Your turn'),
      h('ul', {},
        h('li', {}, 'Hit: take another card. Over 21 and you bust: you lose at once.'),
        h('li', {}, 'Stand: keep what you have.'),
        h('li', {}, 'Double: on your first two cards, take exactly one more card for twice the points.'),
        h('li', {}, 'Split: two cards of the same value become two hands, each played on its own (up to 4 hands). Split aces get one card each.'),
        h('li', {}, 'Insurance: when the dealer shows an ace, a side bet of ½ that pays 2:1 if the dealer has blackjack. Basic strategy says no.')),
      h('h3', {}, 'The dealer'),
      'The dealer peeks for blackjack when showing an ace or a 10, then plays after everyone: hits to 17 and stands on soft 17 (unless the rules say hit). Two decks are dealt from a shoe; when the cut card comes out, the shoe is shuffled after the hand.',
      h('h3', {}, 'House rules (Settings)'),
      h('ul', {},
        h('li', {}, 'One deck; the dealer hits soft 17; late surrender; the European no-hole-card game.'),
        h('li', {}, 'Robots at the table: 0 to 4.')),
      h('h3', {}, 'Controls'),
      'Hit (H), Stand (S), Double (D), Split (P), Surrender (R). A tap on your cards hits. Deal (Enter) for the next hand. Pip’s hint gives the basic-strategy play and why. Esc pauses.'
    ]
  })
};
