// Guandan's definition for the shared shell: the table, the menu, the rule settings, the rules page and the stats.
import './style.css';
import { h } from '@card/shared/ui/dom.js';
import { loadSave, saveMatch } from '@card/shared/save.js';
import { GuandanGame, MIDDLE, guandanFit, SORT_KEYS, columnKey } from './play.js';
import { levelText } from './rules/guandan.js';
import { handLevel } from './rules/levels.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const game = {
  tagline: 'Two teams, two decks, wild hearts',
  cardSize: 'bridge',
  table: {
    count: 108, seats: 4, direction: 'ccw', palette: 'brocade', deckSpot: MIDDLE, fitPoints: guandanFit, reserve: 27, portraitPlayShare: 0.3,
    playInset: 0.28,
    // The level's order: 2 low … A, the level's rank, the jokers. Columns group the hand by rank, as the Chinese apps do.
    sortKeys: SORT_KEYS, columns: true, columnKey
  },
  hand: { dim: true, columns: true },
  ruleDefaults: { jump: 3, simpleA: false, short: false, returnRule: 'any' },
  ruleSettings: [
    { key: 'jump', label: 'A 1-2 finish', options: [[3, '+3 levels'], [4, '+4 levels']], note: 'Going out first and second is worth three levels here; Pagat gives four. A 1-3 is always two and a 1-4 one.' },
    { key: 'short', label: 'Match length', options: [[false, 'Full (from 2)'], [true, 'Short (from 10)']], note: 'A short match starts both teams at 10, three levels from A.' },
    { key: 'simpleA', label: 'Winning at A', options: [[false, 'Win a hand at your A'], [true, 'Simple: pass A']], note: 'The full rule: a team at A must win a hand played at its own A with a 1-2 or 1-3 finish, and three failed tries drop it to 2. Simple: the first team to go past A wins.' },
    { key: 'returnRule', label: 'Card given back', options: [['any', 'Any other card'], ['ten', 'A 10 or lower']], note: 'After tribute the receiver gives back a card. Some tables insist it is a 10 or lower.' }
  ],
  stats: { hands: 0, handsWon: 0, doubles: 0, levelsUp: 0, bestLevel: 0 },
  statsRows: (s) => [['Matches played', s.played], ['Matches won', s.won], ['Hands played', s.hands], ['Hands your team won', s.handsWon],
    ['1-2 finishes', s.doubles], ['Levels gained', s.levelsUp], ['Highest level', s.hands ? levelText(s.bestLevel ?? 0) : '–']],
  menu(app) {
    const saved = loadSave().match;
    const items = [{
      id: 'play', title: 'Play', sub: 'You and a robot partner against two robots, from 2 up to A',
      onClick: () => { saveMatch(null); app.play(new GuandanGame(app, { seed: new URLSearchParams(location.search).get('seed') })); }
    }];
    if (saved?.match && !saved.match.over) {
      const m = saved.match;
      items.unshift({
        id: 'resume', title: 'Resume the match', sub: `${plural(m.hands.length, 'hand')} played · us ${levelText(m.levels[0])}, them ${levelText(m.levels[1])} · next at ${levelText(handLevel(m))}`,
        onClick: () => app.play(new GuandanGame(app, { rules: saved.options, match: saved.match, robots: saved.robots }))
      });
    }
    return items;
  },
  lessons: () => import('./lessons.js'),
  room: () => import('./room.js'),
  rulesPage: () => ({
    sub: 'Throwing Eggs (Guandan, 掼蛋), Pagat’s rules',
    body: [
      h('h3', {}, 'The aim'),
      'Two teams of two, partners sitting opposite. Each hand, be the first team to get both players out of cards, and climb the levels from 2 to A. Win a hand at your own A to win the match.',
      h('h3', {}, 'The cards'),
      h('ul', {},
        h('li', {}, 'Two decks with all four jokers: 108 cards, 27 each. Play goes to the right (anticlockwise).'),
        h('li', {}, 'Each hand is played at a level: the level of the team that won the last hand (the declarers). The first hand is at 2.'),
        h('li', {}, 'Ranks, low to high: 2 3 4 … K A, then the level’s rank, then the black jokers, then the red jokers. At level 7, a 7 beats an A.'),
        h('li', {}, 'The two hearts of the level’s rank (at level 7, the two 7♥) are wild: each can stand for any card but a joker. They wear a gold badge.')),
      h('h3', {}, 'Playing'),
      h('ul', {},
        h('li', {}, 'In the first hand a card is turned up in the deal and its holder leads; later the tribute decides (below).'),
        h('li', {}, 'Each player in turn beats the play on the table with a higher play of the same kind, or passes. Passing doesn’t stop you playing later in the round.'),
        h('li', {}, 'When the others all pass, the last to play leads anything.'),
        h('li', {}, 'Going out: when you play your last card and nobody beats it, the lead goes to your partner (jiefeng). The hand ends when both players of a team are out.')),
      h('h3', {}, 'The plays'),
      h('ul', {},
        h('li', {}, 'A single, a pair or a triple (three of a rank). Joker pairs must be both black or both red.'),
        h('li', {}, 'A full house: a triple and a pair, ranked by the triple.'),
        h('li', {}, 'A straight: exactly five ranks in a row, A low (A2345) or high (10JQKA), never round the corner. The level card sits in its natural place in a run.'),
        h('li', {}, 'A tube: three pairs in a row (like 334455). A plate: two triples in a row (like 777888).'),
        h('li', {}, 'Straights, tubes and plates go by their place in the natural order; A-high is the top.')),
      h('h3', {}, 'Bombs'),
      h('ul', {},
        h('li', {}, 'A bomb beats any ordinary play. Low to high: four of a kind, five of a kind, a straight flush (five in a row of one suit), six, seven, eight, nine and ten of a kind, and the four jokers, which beat everything.'),
        h('li', {}, 'Bombs of the same size go by rank; straight flushes by their top card.')),
      h('h3', {}, 'Going up levels'),
      h('ul', {},
        h('li', {}, 'The team with the first player out wins the hand. With their partner second (a 1-2) they go up three levels; third (a 1-3) two; last (a 1-4) one.'),
        h('li', {}, 'Nobody goes past A. A team at A must win a hand played at its own A with a 1-2 or 1-3 finish to win the match. A 1-4, or losing that hand, is a failed try, and after three failed tries the team drops back to 2.')),
      h('h3', {}, 'Tribute'),
      h('ul', {},
        h('li', {}, 'From the second hand, the last player gives their highest card (not a wild) to the first player, who gives back any other card. In a 1-4 the giver is the winner’s own partner.'),
        h('li', {}, 'After a 1-2, both losers give: the higher card goes to the first player, the other to the second, and each gives one back.'),
        h('li', {}, 'If the givers hold both red jokers between them there is no tribute.'),
        h('li', {}, 'The giver leads (after a 1-2 the one who gave the higher card); with no tribute, the last hand’s winner leads.')),
      h('h3', {}, 'House rules (Settings)'),
      h('ul', {},
        h('li', {}, 'A 1-2 worth three levels (the default here) or four (Pagat).'),
        h('li', {}, 'Short matches start both teams at 10.'),
        h('li', {}, 'Simple A: the first team to go past A wins, with no tries.'),
        h('li', {}, 'The card given back can be any other card, or must be a 10 or lower.')),
      h('h3', {}, 'Not here'),
      'Local rules beyond Pagat’s main ones, such as the extra ways some tables send a team at A back to 2, aren’t played here.',
      h('h3', {}, 'Controls'),
      'Tap cards to select them (swipe across to select several), then Play (Enter), or Pass (P). The Play button names the play, wilds and all; if your wilds could make more than one play, it asks which. Hint (H) picks plays for you, one per press. Group (G) arranges your hand into plays. A double tap plays the smallest play holding that card. Esc pauses.'
    ]
  })
};
