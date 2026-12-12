// Shengji's definition for the shared shell: the table, the menu (a match, resuming one), the rule settings, the rules page and stats.
import './style.css';
import { h } from '@card/shared/ui/dom.js';
import { loadSave, saveMatch, ruleSettings } from '@card/shared/save.js';
import { ShengjiGame, shengjiFit, sortKeys } from './play.js';
import { levelText } from './rules/cards.js';

const seed = () => new URLSearchParams(location.search).get('seed');

export const game = {
  tagline: 'Trumps, points and levels with a partner',
  cardSize: 'bridge',
  table: { count: 108, seats: 4, direction: 'ccw', palette: 'brocade', reserve: 25, fitPoints: shengjiFit, trickInset: 0.28, sortKeys },
  hand: { dim: true },
  ruleDefaults: { levels: 'free', simpleA: false, short: false },
  ruleSettings: [
    { key: 'levels', label: 'Levels', options: [['free', 'Skip freely'], ['must', 'Must play 5, 10, K'], ['every', 'Skip no levels']], note: 'A big win can jump levels. “Must play” stops a rise at 5, 10 and K until that level is won as declarers; “Skip no levels” makes every level one you must win as declarers: at most one level a hand.' },
    { key: 'simpleA', label: 'Simple A', options: [[false, 'Off'], [true, 'On']], note: 'Off: A must be played, so you win by winning a hand as declarers at A. On: going past A any way wins.' },
    { key: 'short', label: 'Short match', options: [[false, 'Off'], [true, 'On']], note: 'Both sides start at 10 instead of 2.' }
  ],
  stats: { hands: 0, declared: 0, declaredWon: 0, defended: 0, defendedWon: 0, pointsTaken: 0, bestLevel: 0 },
  statsRows: (s) => [
    ['Matches played', s.played], ['Matches won', s.won], ['Hands played', s.hands],
    ['Hands you declared', s.declared], ['… and won', s.declaredWon], ['Hands you defended', s.defended], ['… and won', s.defendedWon],
    ['Points taken defending', s.pointsTaken], ['Highest level', levelText(Math.min(12, s.bestLevel ?? 0))]
  ],
  menu(app) {
    const saved = loadSave().match;
    const r = ruleSettings();
    const items = [{
      id: 'play', title: 'Play', sub: `You and your robot partner against two robots, from level ${r.short ? '10' : '2'}`,
      onClick: () => { saveMatch(null); app.play(new ShengjiGame(app, { seed: seed() })); }
    }];
    if (saved?.match && !saved.match.over) {
      const m = saved.match;
      items.unshift({
        id: 'resume', title: 'Resume the match', sub: `${m.hands.length} hand${m.hands.length === 1 ? '' : 's'} played · you ${levelText(Math.min(12, m.levels[0]))}, them ${levelText(Math.min(12, m.levels[1]))}`,
        onClick: () => app.play(new ShengjiGame(app, { rules: saved.options, match: m }))
      });
    }
    return items;
  },
  lessons: () => import('./lessons.js'),
  room: () => import('./room.js'),
  learnSub: 'Nine lessons with Pip: points, trumps, the kitty, tractors and throws',
  rulesPage: () => ({
    sub: 'Tractor (Tuolaji 拖拉机, Shengji 升级, 80 Points 八十分), Pagat’s rules',
    body: [
      h('h3', {}, 'Also called'),
      h('p', {}, 'Tuolaji (', h('span', { lang: 'zh' }, '拖拉机'), ', “tractor”) and 80 Points (', h('span', { lang: 'zh' }, '八十分'), ') are names for this two-deck game. Shengji (', h('span', { lang: 'zh' }, '升级'), ', “level up”) names it too, and also the whole family of games like it, played with one, two or three packs.'),
      h('h3', {}, 'Teams, cards and levels'),
      'Four players in two teams: you and your partner opposite against the other two. Two packs with four jokers (108 cards): 25 each, and 8 left face down as the kitty. Play goes anticlockwise. Each team has a level, starting at 2; the first team past A wins. The level of the team that starts the hand is the trump rank for that hand.',
      h('h3', {}, 'Trumps'),
      'Trumps are the four jokers, the eight cards of the level, and every card of the trump suit. From the top: red joker, black joker, the level card of the trump suit, the other level cards (equal), then the trump suit from A down. The level is taken out of every suit, so with 5 as the level, 4 and 6 are next to each other. With no trumps, only the jokers and the level cards are trumps.',
      h('h3', {}, 'Declaring during the deal'),
      h('ul', {},
        h('li', {}, 'While the cards are dealt, show a card of the level to make its suit trumps (the Declare button lights up when you can).'),
        h('li', {}, 'A pair of identical level cards overrules a single; a pair of identical jokers overrules a pair and means no trumps (red over black). A single never overrules a single.'),
        h('li', {}, 'In the first hand, the first to declare starts. If nobody declares in the first hand the cards are dealt again; later, the kitty is turned up and the first level card in it names trumps (or the highest card).')),
      h('h3', {}, 'The kitty'),
      'The starter picks up the 8 kitty cards and buries 8 cards face down. Group suggests a burial: short suits (so you can trump them), low cards, and no points unless your trumps should win the last trick.',
      h('h3', {}, 'Leading and following'),
      h('ul', {},
        h('li', {}, 'Lead a single, a pair (two identical cards), a tractor (two or more pairs in a row in one suit, like ♠ 7-7-8-8, or in trumps), or a throw: several of these in one suit at once.'),
        h('li', {}, 'A throw is checked as you play it: if any other player (even your partner) could beat any part of it with higher cards of the suit, that part is played instead, and your team gives 10 points for each card taken back.'),
        h('li', {}, 'Follow with as many cards of the suit led as you can (trumps count as one suit), including as many pairs as were led if you have them. Then fill with anything.'),
        h('li', {}, 'A single is beaten by a higher card of the suit or any trump; a pair only by a higher pair; a tractor only by a higher tractor as long. Out of the suit led, you may trump with the same shape. A throw is beaten only by all trumps with as many pairs. Equal cards: the first played wins.')),
      h('h3', {}, 'Points and levels'),
      h('ul', {},
        h('li', {}, '5s are worth 5, 10s and kings 10: 200 points in all. Only the defenders (the team that didn’t start) count theirs.'),
        h('li', {}, 'If the defenders win the last trick, the kitty’s points count for them too, multiplied by twice the number of cards led to it.'),
        h('li', {}, 'Defenders with 0: the declarers go up 3 levels; 5-35: up 2; 40-75: up 1. 80-115: the defenders take over as declarers; 120-155: and go up 1; 160-195: 2; 200+: 3, plus one for each 40 more.'),
        h('li', {}, 'If the declarers win, the starter’s partner starts next; if the defenders win, the player after the starter does.')),
      h('h3', {}, 'House rules (Settings)'),
      h('ul', {},
        h('li', {}, 'Levels: skip freely (Pagat), must play 5, 10 and K, or skip no levels.'),
        h('li', {}, 'Simple A: off, you must win a hand as declarers at A; on, any rise past A wins.'),
        h('li', {}, 'Short match: both teams start at 10.')),
      h('h3', {}, 'Controls'),
      'Tap cards to pick them, then Play (Enter): the button names your play, or says why it can’t be played. A double tap plays a single card. Hint (H) picks the coach’s play; Sort (S) switches by rank and by suit. Cards you can’t follow with are dimmed. Esc pauses.'
    ]
  })
};
