// The Learn track: five short lessons on set positions, with Pip. Each lays out a position, asks for a move (and refuses others with a
// reason), and explains what happened. The rules play every move as they would in a game.

import { CARDS, cardText } from './rules/spider.js';
import { position } from './position.js';
import { SpiderGame } from './play.js';

class Step extends Error {}

/** Runs a hand until a step throws Step (the lesson's point is made) */
async function until(promise) {
  try {
    return await promise;
  } catch (e) {
    if (!(e instanceof Step)) throw e;
    return 'step';
  }
}

/** The lesson's controller (one per lesson; each position is a new hand on it) */
function lessonGame(lesson, { suits = 1, buttons = ['undo'] } = {}) {
  const app = lesson.app;
  const game = new SpiderGame(app, { mode: 'lesson', seed: `lesson-${lesson.def.id}`, rules: { suits, deals: 'random' }, buttons });
  lesson.game = game;
  app.game = game;
  return game;
}

/** Plays a position until the lesson's steps are done */
function play(game, id, spec) {
  game.app.coach?.hideBubble();
  return until(game.playHand({ deck: CARDS, prepare: position(spec, id) }));
}

/** Asks for one move: `want(move, state)` says which are right; Pip's words stay up while you make it; `after` runs once it's made */
function askFor(lesson, game, { text, glow = () => [], slots = [], want, refuse, after }) {
  game.want = (m) => want(m, game.state);
  game.vet = (m, s) => (want(m, s) ? null : refuse(m, s));
  game.beforeHuman = async (s) => {
    lesson.glow(glow(s));
    if (slots.length) game.view.marks(s, { glow: slots });
    await lesson.say(text, { buttons: [] });
  };
  game.afterEvents = async (events, s) => {
    lesson.unglow();
    game.view.marks(s);
    game.want = null;
    game.vet = null;
    game.beforeHuman = null;
    game.afterEvents = null;
    await after?.(events, s);
  };
}

const top = (s, i) => s.tab[i][s.tab[i].length - 1];
/** The face-up cards of column i from its k-th face-up card */
const ups = (s, i, k = 0) => s.tab[i].slice(s.down[i] + k);
const from = (m, i) => m.type === 'move' && m.src === `t${i}`;
const name = (s, c) => cardText(c, s.options.suits);

export const LESSONS = [
  {
    id: 'layout', title: 'The layout and the goal', sub: 'Ten columns, the stock, and runs from king to ace',
    async run(lesson) {
      await lesson.say(['Welcome to Spider! I’m Pip.', 'The goal: build eight runs, each from the king down to the ace in one suit. A finished run leaves the table by itself.']);
      const game = lessonGame(lesson);
      const spec = {
        tab: [
          { down: 3, up: 'K Q J 10 9 8 7 6 5 4 3 2' }, { down: 3, up: '9' }, { down: 3, up: 'A' }, { down: 3, up: '10' }, { down: 3, up: '4' },
          { down: 3, up: 'Q' }, { down: 3, up: '6' }, { down: 3, up: 'J' }, { down: 3, up: '3' }, { down: 3, up: 'K' }
        ]
      };
      let shown = false;
      game.beforeHuman = async (s) => {
        if (shown) return;
        shown = true;
        lesson.glow([s.stock[s.stock.length - 1]]);
        await lesson.say(['Top left is the stock: the cards not dealt yet, face down.', 'Each tap on it deals ten cards, one onto every column.'], { buttons: [['Next', true]] });
        lesson.unglow();
        game.view.marks(s, { glow: ['f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'] });
        await lesson.say('Top right are eight places for the finished runs. Fill all eight to win.', { buttons: [['Next', true]] });
        game.view.marks(s);
        lesson.glow(s.tab.map((c) => c[c.length - 1]));
        await lesson.say(['Below are the ten columns. Only the top cards are face up to start.', 'Cards move between the columns to uncover the ones underneath.'], { buttons: [['Next', true]] });
        lesson.unglow();
        askFor(lesson, game, {
          text: 'You build down: a card goes on one a rank higher. Move the 9 onto the 10: drag it there, or just tap it.',
          glow: (x) => [top(x, 1), top(x, 3)],
          want: (m) => from(m, 1) && m.dst === 't3',
          refuse: () => 'Move the 9 onto the 10, in the fourth column.',
          after: async (events, x) => {
            const flip = events.find((e) => e.type === 'flip');
            if (flip) await lesson.say(`Uncovered, the face-down card turned over: the ${name(x, flip.card)}. That’s how you get at the buried cards.`, { buttons: [['Next', true]] });
            askFor(lesson, game, {
              text: ['The first column holds a run from the king all the way down to the 2, all spades.', 'Put the ace on it to finish the run.'],
              glow: (y) => [top(y, 2), top(y, 0)],
              want: (m) => from(m, 2) && m.dst === 't0',
              refuse: () => 'Move the ace onto the 2 in the first column.',
              after: async () => {
                await lesson.say('King down to ace in one suit: the run went off to its place by itself. That’s 100 points, and one of the eight.', { buttons: [['Next', true]] });
                throw new Step();
              }
            });
          }
        });
        await game.beforeHuman(s);
      };
      await play(game, 'layout', spec);
      await lesson.quiz('Quick check: how many finished runs win the game?', ['Eight', 'Four', 'Ten'], 0,
        [null, 'Two packs make eight runs of thirteen: all eight must go off.', 'Ten is the number of columns: the runs number eight.']);
    }
  },
  {
    id: 'runs', title: 'Building, and runs in one suit', sub: 'Any suit builds; only one suit moves together',
    async run(lesson) {
      await lesson.say('This game uses two suits, spades and hearts, so you can see what suits change.');
      const game = lessonGame(lesson, { suits: 2 });
      const spec = {
        tab: [
          { down: 3, up: '9s' }, { down: 3, up: '8h' }, { down: 3, up: '9s' }, { down: 3, up: '8s 7s' }, { down: 3, up: 'Kh' },
          { down: 3, up: '3h' }, { down: 3, up: 'Qs' }, { down: 3, up: '2s' }, { down: 3, up: '5h' }, { down: 3, up: 'Jh' }
        ]
      };
      askFor(lesson, game, {
        text: ['You may build down regardless of suit: any 8 goes on any 9.', 'Move the 8♥ onto the 9♠ in the first column.'],
        glow: (s) => [top(s, 1), top(s, 0)],
        want: (m) => from(m, 1) && m.dst === 't0',
        refuse: () => 'Move the 8♥ onto the 9♠ in the first column.',
        after: async (events, s) => {
          lesson.glow(ups(s, 0));
          await lesson.say(['But look at what that made: the 9♠ with the 8♥ on it. Mixed suits.', 'Only a run in one suit moves together, so those two must now move one at a time.'], { buttons: [['Next', true]] });
          lesson.unglow();
          askFor(lesson, game, {
            text: ['The 8♠ 7♠ in the fourth column is a run in one suit: it moves as one.', 'Move it onto the other 9♠, in the third column.'],
            glow: (x) => [...ups(x, 3), top(x, 2)],
            want: (m, x) => from(m, 3) && m.dst === 't2' && m.at === x.down[3],
            refuse: (m, x) => (from(m, 3) && m.at > x.down[3] ? 'Take the whole run: drag the 8♠, and the 7♠ comes with it.' : 'Move the 8♠ and the 7♠ onto the 9♠ in the third column.'),
            after: async () => {
              await lesson.say('9♠ 8♠ 7♠: a longer run, all spades. Runs in one suit are what you’re building: they move together, and a full one goes off.', { buttons: [['Next', true]] });
              throw new Step();
            }
          });
        }
      });
      await play(game, 'runs', spec);
      await lesson.quiz('Which of these can you move all at once?', ['8♥ 7♥ 6♥', '8♥ 7♠ 6♥', '9♠ 8♥'], 0,
        [null, 'The 7♠ breaks the suit: only the 6♥ on top moves.', 'Mixed suits: only the 8♥ on top moves.']);
    }
  },
  {
    id: 'empty', title: 'Empty columns', sub: 'Any card or run can go there',
    async run(lesson) {
      const game = lessonGame(lesson);
      const spec = {
        tab: [
          { up: 'Q' }, { down: 3, up: 'K' }, { down: 5, up: '6' }, { down: 3, up: '3' }, { down: 3, up: '9' },
          { down: 3, up: '2' }, { down: 3, up: 'J' }, { down: 3, up: 'A' }, { down: 3, up: '4' }, { down: 3, up: '10' }
        ]
      };
      askFor(lesson, game, {
        text: 'The first column has a single queen. Move it onto the king, and the column is empty.',
        glow: (s) => [top(s, 0), top(s, 1)],
        want: (m) => from(m, 0) && m.dst === 't1',
        refuse: () => 'Move the queen onto the king, in the second column.',
        after: async (events, s) => {
          game.view.marks(s, { glow: ['t0'] });
          await lesson.say(['An empty column takes any card, or any run in one suit: not just a king, as in Klondike.', 'That makes it the most useful place on the table.'], { buttons: [['Next', true]] });
          askFor(lesson, game, {
            text: ['The 6 in the third column has nowhere to go: there’s no 7 showing. And it’s hiding a lot of cards.', 'Move it into the empty column.'],
            glow: (x) => [top(x, 2)], slots: ['t0'],
            want: (m) => from(m, 2) && m.dst === 't0',
            refuse: () => 'Move the 6 into the empty first column.',
            after: async () => { throw new Step(); }
          });
        }
      });
      await play(game, 'empty', spec);
      await lesson.say(['A card turned over. Parking a card in an empty column to free the one under it is the commonest use of one.', 'Better still is to keep a column empty while you rearrange: use it, then clear it again.'], { buttons: [['Next', true]] });
      await lesson.quiz('What can go into an empty column?', ['Any card, or a run in one suit', 'Only a king', 'Only a card one lower than the last'], 0,
        [null, 'That’s Klondike’s rule. In Spider anything goes there.', 'An empty column has no card to build on: anything goes there.']);
    }
  },
  {
    id: 'stock', title: 'The stock', sub: 'Dealing a row, and when you can’t',
    async run(lesson) {
      const game = lessonGame(lesson);
      const spec = {
        tab: [
          { down: 4, up: '8' }, { down: 4, up: '3' }, { down: 4, up: 'Q' }, { down: 4, up: '5' }, { down: 4, up: '10' },
          { down: 4, up: 'A' }, { down: 4, up: 'J' }, { down: 4, up: '9' }, { down: 4, up: 'K' }, { up: '' }
        ],
        stockSize: 20
      };
      await lesson.say(['When the columns run out of moves, the stock gives you more cards.', 'A deal puts one card face up on each of the ten columns, on top of whatever is there.']);
      askFor(lesson, game, {
        text: ['But you can’t deal while a column is empty: every column must get its card.', 'Fill the empty last column first: move any card into it. The 5 is a good one: it turns over the card under it.'],
        glow: (s) => [top(s, 3)], slots: ['t9'],
        want: (m) => m.type === 'move' && m.dst === 't9',
        refuse: () => 'Put a card into the empty last column first.',
        after: async (events, s) => {
          askFor(lesson, game, {
            text: 'Now tap the stock (top left) to deal.',
            glow: (x) => [x.stock[x.stock.length - 1]],
            want: (m) => m.type === 'deal',
            refuse: () => 'Tap the stock to deal a row.',
            after: async () => {
              await lesson.say(['Ten new cards, one on each column.', 'They land on whatever you were building, often breaking a run, so a deal is the last thing to do, not the first.'], { buttons: [['Next', true]] });
              throw new Step();
            }
          });
        }
      });
      await play(game, 'stock', spec);
      await lesson.quiz('When can’t you deal from the stock?', ['While a column is empty', 'While a run is in mixed suits', 'Until the first run is off'], 0,
        [null, 'Mixed suits don’t stop a deal: only an empty column does.', 'You can deal any time, except while a column is empty.']);
    }
  },
  {
    id: 'strategy', title: 'Strategy', sub: 'Build in suit, keep columns empty, deal last',
    async run(lesson) {
      const game = lessonGame(lesson, { suits: 2, buttons: ['undo', 'hint'] });
      const spec = {
        tab: [
          { down: 4, up: '7h' }, { down: 4, up: '7s' }, { up: '6s' }, { down: 4, up: 'Kh' }, { down: 4, up: '2s' },
          { down: 4, up: '10h' }, { down: 4, up: '4h' }, { down: 4, up: 'Js' }, { down: 4, up: 'Qs' }, { down: 4, up: '9h' }
        ]
      };
      askFor(lesson, game, {
        text: ['The 6♠ could go on the 7♥ or the 7♠. Both are legal.', 'Which is better? Move it.'],
        glow: (s) => [top(s, 2), top(s, 0), top(s, 1)],
        want: (m) => from(m, 2) && m.dst === 't1',
        refuse: (m) => (m.dst === 't0' ? 'Legal, but the 6♠ on the 7♥ is in mixed suits: they could never move together. On the 7♠ it builds a run in one suit.' : 'Move the 6♠ onto the 7♠.'),
        after: async () => {
          await lesson.say(['In suit: the 7♠ and 6♠ can move together from now on.', 'And the third column is empty: don’t rush to fill it.'], { buttons: [['Next', true]] });
          throw new Step();
        }
      });
      await play(game, 'strategy', spec);
      await lesson.say(['The big ideas:', '1. Turn over face-down cards, starting with the columns that hide the most.', '2. Build in suit whenever you have the choice.', '3. Keep an empty column for as long as you can.', '4. Deal only when nothing else helps. Hint (or Pip’s ?) shows the solver’s move.'], { buttons: [['Next', true]] });
      await lesson.quiz('A 5♥ can go on the 6♠ or on the 6♥. Which is better?', ['The 6♥', 'The 6♠', 'Either'], 0,
        [null, 'That works, but the 6♠ 5♥ could never move together.', 'In suit is better: a run in one suit moves together, and finishes.']);
    }
  }
];
