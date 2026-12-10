// Spider's definition for the shared shell: the table (no seats, a closed ring of knitted pillows, bridge-size cards seen nearly straight
// down: ten columns must fit an upright phone), the menu (your suit mode, and the other two), the rule settings, the rules page and the
// stats, kept per suit mode.
import './style.css';
import { Vector3, MathUtils } from 'three';
import { h } from '@card/shared/ui/dom.js';
import { loadSave, ruleSettings } from '@card/shared/save.js';
import { modeStats, modeRows } from '@card/shared/patience/stats.js';
import { FELT_Y } from '@card/shared/table/layout.js';
import { SpiderGame, suitsLabel } from './play.js';
import { spiderView } from './view.js';
import { computeLayout, framePoints } from './layout.js';
import { clock } from './explain.js';
import { CARDS } from './rules/spider.js';

/** Before the view takes over the camera (the first menu): the same framing, from the table's own options */
const fitPoints = (table) => framePoints(computeLayout({ width: table.stage.width, height: table.stage.height })).map(([x, z]) => new Vector3(x, FELT_Y, z));
const pitch = (aspect) => MathUtils.degToRad(aspect < 1 / 1.05 ? 87 : 84);
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const SUBS = { 1: 'Eight runs of spades: the way to learn', 2: 'Spades and hearts: harder', 4: 'All four suits: the hardest, and many deals can’t be won' };

export const game = {
  noRobots: true,
  tagline: 'Spider solitaire: one suit, two or four',
  learnSub: 'The layout, runs in one suit, empty columns, the stock and strategy, with Pip',
  leaveLabel: 'Leave the game',
  table: { count: 108, seats: 0, closed: true, palette: 'knit', fitPoints, pitch, deckSpot: { x: 0, z: 0 } },
  menuCards: () => CARDS,
  hand: { noLayout: true, noSort: true },
  ruleDefaults: { suits: 1, deals: 'random' },
  ruleSettings: [
    { key: 'suits', label: 'Suits', options: [[1, 'One suit'], [2, 'Two suits'], [4, 'Four suits']], note: 'One suit is all spades; two suits are spades and hearts; four suits are a full double pack. More suits make runs in one suit harder to build.' },
    { key: 'deals', label: 'Deals', options: [['random', 'Random'], ['winnable', 'Winnable']], note: 'Winnable deals (one suit and two) were each solved by the computer first. A random deal may have no way to win. Four-suit deals are always random.' }
  ],
  /** A room's races pick their suit mode with this setting */
  raceKey: 'suits',
  stats: modeStats([1, 2, 4]),
  statsRows: (s) => modeRows(s, [[1, 'One suit'], [2, 'Two suits'], [4, 'Four suits']], clock),
  menu(app) {
    spiderView(app).install();
    const saved = loadSave().match;
    const r = ruleSettings();
    const suits = [1, 2, 4].includes(Number(r.suits)) ? Number(r.suits) : 1;
    const seed = new URLSearchParams(location.search).get('seed');
    const deals = (n) => (n === 4 || r.deals !== 'winnable' ? 'random deals' : 'winnable deals');
    const items = [{
      id: 'play', title: 'Play', sub: `${cap(suitsLabel(suits))}, ${deals(suits)}`,
      onClick: () => app.play(new SpiderGame(app, { seed }))
    }, ...[1, 2, 4].filter((n) => n !== suits).map((n) => ({
      id: `suits-${n}`, title: `Play ${suitsLabel(n)}`, sub: SUBS[n],
      onClick: () => app.play(new SpiderGame(app, { seed, rules: { suits: n } })), right: '▶'
    }))];
    if (saved?.kind === 'spider' && saved.moves?.length) {
      items.unshift({
        id: 'resume', title: 'Resume the game', sub: `Deal ${saved.seed}, ${suitsLabel(saved.options.suits)} · ${saved.moves.length} moves · ${clock(saved.seconds ?? 0)}`,
        onClick: () => app.play(new SpiderGame(app, { resume: saved }))
      });
    }
    return items;
  },
  lessons: () => import('./lessons.js'),
  room: () => import('./room.js'),
  race: true,
  afterInteractive(app) {
    spiderView(app);
    // The deal lists, so the first Play deals at once
    import('./bots/deals.js').catch(() => {});
  },
  rulesPage: () => ({
    sub: 'Spider, the two-pack patience',
    body: [
      h('h3', {}, 'The aim'),
      'Build eight runs, each from king down to ace in one suit. A finished run goes off the table by itself. All eight off wins.',
      h('h3', {}, 'The layout'),
      h('ul', {},
        h('li', {}, 'Two packs, 104 cards, in ten columns: 6 cards in each of the first four, 5 in the other six. The top card of each is face up.'),
        h('li', {}, 'The other 50 cards are the stock, face down, top left. The eight places top right are where finished runs go.')),
      h('h3', {}, 'Moves'),
      h('ul', {},
        h('li', {}, 'Build down in the columns, regardless of suit: any 7 goes on any 8.'),
        h('li', {}, 'Only a run in one suit moves together (8♠ 7♠ 6♠). A run in mixed suits must be taken apart card by card.'),
        h('li', {}, 'Any card, or any run in one suit, can go into an empty column.'),
        h('li', {}, 'When a face-down card is uncovered, it turns face up.'),
        h('li', {}, 'Tap the stock to deal: one card face up onto each of the ten columns. You can’t deal while any column is empty.'),
        h('li', {}, 'When a column ends in a full run, king down to ace in one suit, the run goes off to the foundations.')),
      h('h3', {}, 'The suits'),
      h('ul', {},
        h('li', {}, 'One suit: all 104 cards are spades (eight of each). The easiest: any card on one a rank higher is in suit.'),
        h('li', {}, 'Two suits: four sets of spades and four of hearts.'),
        h('li', {}, 'Four suits: two full packs. Much harder, and many deals have no way to win.')),
      h('h3', {}, 'Scoring'),
      h('ul', {},
        h('li', {}, '500 to start. Every move costs a point, a deal and an undo too.'),
        h('li', {}, 'Each run that goes off scores 100.')),
      h('h3', {}, 'House rules (Settings)'),
      h('ul', {},
        h('li', {}, 'One suit, two or four.'),
        h('li', {}, 'Random deals, as in most Spider games, or winnable ones (one and two suits: each solved by the computer before you see it).')),
      h('h3', {}, 'Controls'),
      'Drag a card or a run in one suit to move it, or tap it to send it to its best place (onto its own suit first). Tap the stock (or D or Space) to deal. U undoes, H asks for a hint, N starts a new deal. Esc pauses.'
    ]
  })
};
