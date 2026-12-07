// Solitaire's definition for the shared shell: the table (no seats, a closed ring of knitted pillows, poker-size cards seen nearly
// straight down), the menu, the rule settings, the rules page and the stats, kept per draw mode.
import './style.css';
import { Vector3, MathUtils } from 'three';
import { h } from '@card/shared/ui/dom.js';
import { loadSave, ruleSettings } from '@card/shared/save.js';
import { FELT_Y } from '@card/shared/table/layout.js';
import { SolitaireGame } from './play.js';
import { solitaireView } from './view.js';
import { computeLayout, framePoints } from './layout.js';
import { clock } from './explain.js';

/** Before the view takes over the camera (the first menu): the same framing, from the table's own options */
const fitPoints = (table) => framePoints(computeLayout({ width: table.stage.width, height: table.stage.height })).map(([x, z]) => new Vector3(x, FELT_Y, z));
const pitch = (aspect) => MathUtils.degToRad(aspect < 1 / 1.05 ? 87 : 84);

const pct = (won, games) => (games ? ` (${Math.round((100 * won) / games)}%)` : '');
const drawLabel = (d) => (Number(d) === 3 ? 'Draw 3' : 'Draw 1');
const passLabel = (p) => (Number(p) === 1 ? 'one pass' : Number(p) === 3 ? 'three passes' : 'unlimited passes');

export const game = {
  noRobots: true,
  tagline: 'Klondike: draw one or draw three, every deal winnable',
  learnSub: 'The layout, building, the foundations, draw 3 and strategy, with Pip',
  leaveLabel: 'Leave the game',
  cardSize: 'poker',
  table: { count: 52, seats: 0, closed: true, palette: 'knit', fitPoints, pitch, deckSpot: { x: 0, z: 0 } },
  hand: { noLayout: true, noSort: true },
  ruleDefaults: { draw: 1, passes: 0, deals: 'winnable' },
  ruleSettings: [
    { key: 'draw', label: 'Draw', options: [[1, 'Draw 1'], [3, 'Draw 3']], note: 'Draw 1 turns one card from the stock at a time; draw 3 turns three, and only the top one can be played.' },
    { key: 'passes', label: 'Passes', options: [[0, 'Unlimited'], [3, '3'], [1, '1']], note: 'How many times you may go through the stock.' },
    { key: 'deals', label: 'Deals', options: [['winnable', 'Winnable'], ['random', 'Random']], note: 'Winnable deals were each solved by the computer first. A random deal may have no way to win.' }
  ],
  stats: { games1: 0, wins1: 0, streak1: 0, bestStreak1: 0, games3: 0, wins3: 0, streak3: 0, bestStreak3: 0 },
  statsRows: (s) => [1, 3].flatMap((d) => [
    [`Draw ${d}: games`, s[`games${d}`] ?? 0],
    [`Draw ${d}: wins`, `${s[`wins${d}`] ?? 0}${pct(s[`wins${d}`] ?? 0, s[`games${d}`] ?? 0)}`],
    [`Draw ${d}: wins in a row`, `${s[`streak${d}`] ?? 0} (best ${s[`bestStreak${d}`] ?? 0})`],
    [`Draw ${d}: fastest win`, s[`fastTime${d}`] ? clock(s[`fastTime${d}`]) : '–'],
    [`Draw ${d}: best score`, s[`bestScore${d}`] ?? '–']
  ]),
  menu(app) {
    solitaireView(app).install();
    const saved = loadSave().match;
    const r = ruleSettings();
    const draw = Number(r.draw) === 3 ? 3 : 1;
    const other = draw === 3 ? 1 : 3;
    const seed = new URLSearchParams(location.search).get('seed');
    const items = [{
      id: 'play', title: 'Play', sub: `${drawLabel(draw)}, ${passLabel(r.passes)}, ${r.deals === 'random' ? 'random deals' : 'winnable deals'}`,
      onClick: () => app.play(new SolitaireGame(app, { seed }))
    }, {
      id: 'other', title: `Play ${drawLabel(other).toLowerCase()}`, sub: other === 3 ? 'Three cards at a time: harder' : 'One card at a time: easier',
      onClick: () => app.play(new SolitaireGame(app, { seed, rules: { draw: other } })), right: '▶'
    }];
    if (saved?.kind === 'klondike' && saved.moves?.length) {
      items.unshift({
        id: 'resume', title: 'Resume the game', sub: `Deal ${saved.seed}, ${drawLabel(saved.options.draw).toLowerCase()} · ${saved.moves.length} moves · ${clock(saved.seconds ?? 0)}`,
        onClick: () => app.play(new SolitaireGame(app, { resume: saved }))
      });
    }
    return items;
  },
  lessons: () => import('./lessons.js'),
  afterInteractive(app) {
    solitaireView(app);
    // The deal list, so the first Play deals at once
    import('./bots/deals.js').catch(() => {});
  },
  rulesPage: () => ({
    sub: 'Klondike, the classic patience',
    body: [
      h('h3', {}, 'The aim'),
      'Build all 52 cards up onto the four foundations, one per suit, from the ace up to the king.',
      h('h3', {}, 'The layout'),
      h('ul', {},
        h('li', {}, 'Seven columns: the first has one card, the last seven. The top card of each is face up.'),
        h('li', {}, 'The rest of the pack is the stock, face down, top left. Beside it is the waste, where cards turned from the stock go.'),
        h('li', {}, 'Four foundations, top right, start empty.')),
      h('h3', {}, 'Moves'),
      h('ul', {},
        h('li', {}, 'In the columns, build down in alternating colours: a red 6 on a black 7, a black 9 on a red 10.'),
        h('li', {}, 'You can move a face-up run of cards together, as long as its first card fits where it goes.'),
        h('li', {}, 'Only a king (or a run starting with a king) can go into an empty column.'),
        h('li', {}, 'When a face-down card is uncovered, it turns face up.'),
        h('li', {}, 'Foundations build up in suit: A, 2, 3 … K. A card can come back down from a foundation onto a column.'),
        h('li', {}, 'Tap the stock to turn one card (draw 1) or three (draw 3) onto the waste; only the waste’s top card can be played. When the stock is empty, tap its place to turn the waste back over.')),
      h('h3', {}, 'Scoring (the Windows standard)'),
      h('ul', {},
        h('li', {}, 'Waste to a column: 5. Waste or a column to a foundation: 10. Turning a face-down card: 5.'),
        h('li', {}, 'A foundation card back to a column: −15.'),
        h('li', {}, 'Turning the waste over: −100 in draw 1; in draw 3, −20 from the fourth time.'),
        h('li', {}, '2 points off every 10 seconds, and a bonus of 700,000 ÷ seconds for a win that takes over 30 seconds. The score never goes below 0.')),
      h('h3', {}, 'House rules (Settings)'),
      h('ul', {},
        h('li', {}, 'Draw 1 or draw 3.'),
        h('li', {}, 'Unlimited passes through the stock, three, or one.'),
        h('li', {}, 'Winnable deals (each solved by the computer before you see it) or random ones, which may have no way to win.')),
      h('h3', {}, 'Controls'),
      'Drag a card or a run to move it, or tap it to send it to its best place (a foundation first). Tap the stock (or D or Space) to draw. U undoes, H asks for a hint, A finishes once every card is face up, N starts a new deal. Esc pauses.'
    ]
  })
};
