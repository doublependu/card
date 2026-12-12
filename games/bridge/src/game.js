// Bridge's definition for the shared shell: the table, the menu (a Chicago or a rubber, and MiniBridge), the rule settings, the rules
// page and the stats.
import './style.css';
import { h } from '@card/shared/ui/dom.js';
import { loadSave, saveMatch, ruleSettings } from '@card/shared/save.js';
import { rankOf, suitOf } from '@card/shared/cards/ids.js';
import { BridgeGame, bridgeFit } from './play.js';

/** Your hand, left to right: spades, hearts, clubs, diamonds (the colours alternate), high cards first */
const SUIT_POS = [2, 3, 1, 0];
const seed = () => new URLSearchParams(location.search).get('seed');

export const game = {
  tagline: 'Contract bridge and MiniBridge, with a robot partner',
  cardSize: 'bridge',
  table: {
    count: 52, seats: 4, direction: 'cw', palette: 'club', reserve: 13, fitPoints: bridgeFit, trickInset: 0.3,
    sortKeys: { rank: (c) => (12 - rankOf(c)) * 4 + SUIT_POS[suitOf(c)], suit: (c) => SUIT_POS[suitOf(c)] * 13 + (12 - rankOf(c)) }
  },
  hand: { dim: true },
  settings: { sort: 'suit' },
  ruleDefaults: { scoring: 'chicago', honours: true, declareAll: false },
  ruleSettings: [
    { key: 'scoring', label: 'Scoring', options: [['chicago', 'Chicago'], ['rubber', 'Rubber']], note: 'Chicago: four deals with the vulnerability set for each. Rubber: play until one side wins two games.' },
    { key: 'honours', label: 'Honours', options: [[true, 'Count them'], [false, 'Off']], note: 'Four or five of the top trumps (or all four aces in notrumps) in one hand score a bonus.' },
    { key: 'declareAll', label: 'You declare every contract your side wins', options: [[false, 'Off'], [true, 'On']], note: 'When North would declare, you take North’s seat for the play, so you’re never dummy. Always on in the lessons.', room: false }
  ],
  stats: { deals: 0, declared: 0, made: 0, defended: 0, defeated: 0, mini: 0, points: 0 },
  statsRows: (s) => [
    ['Matches played', s.played], ['Matches won', s.won], ['Deals played', s.deals], ['Contracts you declared', s.declared],
    ['… and made', s.made], ['Contracts you defended', s.defended], ['… and beat', s.defeated], ['MiniBridge deals', s.mini]
  ],
  menu(app) {
    const saved = loadSave().match;
    const r = ruleSettings();
    const items = [
      {
        id: 'play', title: 'Play bridge', sub: r.scoring === 'rubber' ? 'A rubber, you and your robot partner against two robots' : 'A Chicago: four deals, you and your robot partner against two robots',
        onClick: () => { saveMatch(null); app.play(new BridgeGame(app, { kind: 'bridge', seed: seed() })); }
      },
      {
        id: 'mini', title: 'Play MiniBridge', sub: 'No bidding: count points, and the side with more chooses the contract',
        onClick: () => { saveMatch(null); app.play(new BridgeGame(app, { kind: 'mini', seed: seed() })); }
      }
    ];
    if (saved?.match && !saved.match.over) {
      const m = saved.match;
      items.unshift({
        id: 'resume', title: 'Resume', sub: `${m.kind === 'mini' ? 'MiniBridge' : m.kind === 'rubber' ? 'Rubber' : 'Chicago'} · ${m.rows.length} deal${m.rows.length === 1 ? '' : 's'} played · N-S ${m.totals[0]}, E-W ${m.totals[1]}`,
        onClick: () => app.play(new BridgeGame(app, { rules: saved.options, match: m, declareAll: saved.declareAll }))
      });
    }
    return items;
  },
  lessons: () => import('./lessons.js'),
  room: () => import('./room.js'),
  learnSub: 'MiniBridge first, then the bidding: fourteen lessons with Pip',
  rulesPage: () => ({
    sub: 'Contract bridge and MiniBridge',
    body: [
      h('h3', {}, 'Partners and tricks'),
      'Four players in two partnerships: you (South) and your partner (North) against West and East. Each gets 13 cards. A trick is one card from each player, clockwise: follow the suit led if you can; if you can’t, play any card. The highest card of the suit led wins, unless a trump was played: then the highest trump wins. The winner leads to the next trick.',
      h('h3', {}, 'Declarer and dummy'),
      'One player of the side that wins the contract is the declarer; the player on declarer’s left leads to the first trick, and then declarer’s partner, dummy, lays their cards face up and takes no part: declarer plays both hands. On your turn as declarer, tap a card in your hand, or tap one of dummy’s cards on the table when it’s dummy’s turn.',
      h('h3', {}, 'MiniBridge'),
      h('ul', {},
        h('li', {}, 'Count your high-card points: ace 4, king 3, queen 2, jack 1. There are 40 in the pack.'),
        h('li', {}, 'Starting with the dealer, everyone says their points. The side with more declares, by the partner with more points (if they’re equal, the one who spoke first). 20-20 is dealt again.'),
        h('li', {}, 'Dummy goes face up. Declarer chooses the trumps (or notrumps) and either a part score (7 tricks) or game: 9 tricks in notrumps, 10 in hearts or spades, 11 in clubs or diamonds.'),
        h('li', {}, 'Making it scores 20 a trick over six in clubs or diamonds, 30 in hearts or spades, 40 for the first and 30 for the rest in notrumps, plus 50 for a part score or 300 for game. Falling short gives the defenders 50 a trick.')),
      h('h3', {}, 'The bidding'),
      'In bridge the contract is bid. The dealer calls first, then each player clockwise: pass, or a bid of a number (1-7) and a strain (♣ ♦ ♥ ♠ NT), the number of tricks over six your side will take with that trump. Each bid must be higher than the last: a higher number, or the same number in a higher strain (♣ lowest, then ♦ ♥ ♠ and NT). You may double the opponents’ bid, and redouble their double. Three passes in a row end the auction; the last bid is the contract, declared by whichever partner first named its strain. Four passes and the deal is thrown in.',
      h('h3', {}, 'Scoring'),
      h('ul', {},
        h('li', {}, 'Each trick over six bid and made: 20 in ♣ or ♦, 30 in ♥ or ♠, 40 for the first and 30 for the rest in NT (doubled and redoubled: twice and four times).'),
        h('li', {}, '100 of those points is a game: 3NT, 4♥, 4♠, 5♣ or 5♦. A game scores 300 more (500 vulnerable); less is a part score. Small slam (12 tricks) 500 or 750, grand slam (13) 1000 or 1500.'),
        h('li', {}, 'Overtricks score their trick value (100 or 200 each when doubled). Making a doubled contract scores 50, redoubled 100.'),
        h('li', {}, 'Undertricks: 50 each (100 vulnerable). Doubled: 100, 200, 200, then 300 each (vulnerable 200, then 300 each); redoubled twice that.'),
        h('li', {}, 'Chicago: four deals. Deal 1 nobody is vulnerable, deals 2 and 3 the dealer’s side, deal 4 both. Part scores carry forward to make a game; a part score on deal 4 scores 100.'),
        h('li', {}, 'Rubber (in Settings): play until a side wins two games, scoring 700 for a 2-0 rubber or 500 for 2-1. Honours (four or five top trumps in one hand, or four aces in notrumps) score 100 or 150.')),
      h('h3', {}, 'Robot Standard'),
      'The robots bid a compact Standard American: five-card majors, 1NT 15-17, strong 2♣, weak twos, raises and new suits, Stayman and Jacoby transfers, Blackwood, simple overcalls and takeout doubles. With hints on, tap any call in the auction to see what it meant.',
      h('h3', {}, 'Controls'),
      'Tap a card to play it. In the bidding box tap a level, then a suit, or Pass (keys: 1-7, then C D H S N; P to pass, X to double). Tap the contract at the top to see the auction again. Esc pauses.'
    ]
  })
};
