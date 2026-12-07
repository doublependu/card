// The Learn track: five short lessons on set positions, with Pip. Each lays out a position, asks for a move (and refuses others with a
// reason), and explains what happened. The rules play every move as they would in a game.

import { parseCard as C, parseCards, cardText } from '@card/shared/cards/ids.js';
import { seededRng, shuffle } from '@card/shared/rules/deck.js';
import { cardOf } from './rules/klondike.js';
import { SolitaireGame } from './play.js';

const ALL = Array.from({ length: 52 }, (_, i) => i);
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
function lessonGame(lesson, { draw = 1, buttons = ['undo'] } = {}) {
  const app = lesson.app;
  const game = new SolitaireGame(app, { mode: 'lesson', seed: `lesson-${lesson.def.id}`, rules: { draw, passes: 0, deals: 'winnable' }, buttons });
  lesson.game = game;
  app.game = game;
  return game;
}

/**
 * A position, as prepare(state): tab: seven { down (cards, or a number to fill from the rest), up }, found: { c: 3 } (clubs to the 3),
 * waste (bottom first), stock (top first). Every card not named goes face down into the columns as asked, then under the stock.
 */
function position(id, { tab, found = {}, waste = '', stock = '' }) {
  return (s) => {
    const used = new Set();
    const take = (text) => parseCards(text).map((c) => { used.add(c); return c; });
    const cols = tab.map((col) => ({ down: typeof col.down === 'string' ? take(col.down) : col.down ?? 0, up: take(col.up ?? '') }));
    s.found = [[], [], [], []];
    Object.entries(found).forEach(([suit, n], slot) => {
      for (let k = 1; k <= n; k++) { const c = cardOf(k, 'cdhs'.indexOf(suit)); used.add(c); s.found[slot].push(c); }
    });
    s.waste = take(waste);
    const top = take(stock);
    const rest = shuffle(ALL.filter((c) => !used.has(c)), seededRng(`lesson-${id}`));
    s.tab = [];
    s.down = [];
    for (const col of cols) {
      const down = typeof col.down === 'number' ? rest.splice(0, col.down) : col.down;
      s.tab.push([...down, ...col.up]);
      s.down.push(down.length);
    }
    s.stock = [...rest, ...top.reverse()];
  };
}

/** Plays a position until the lesson's steps are done (Pip's last words, answered, go while the cards are dealt) */
function play(game, id, spec) {
  game.app.coach?.hideBubble();
  return until(game.playHand({ deck: ALL, prepare: position(id, spec) }));
}

/** Asks for one move: `want(move)` says which are right; Pip's words stay up while you make it; `after` runs once it's made */
function askFor(lesson, game, { text, glow = [], slots = [], want, refuse, after }) {
  game.want = want;
  game.vet = (m) => (want(m) ? null : refuse(m));
  game.beforeHuman = async (s) => {
    lesson.glow(glow);
    if (slots.length) game.view.marks(s, { glow: slots });
    await lesson.say(text, { buttons: [] });
  };
  game.afterEvents = async (events, s) => {
    lesson.unglow();
    game.want = null;
    game.vet = null;
    game.beforeHuman = null;
    game.afterEvents = null;
    await after?.(events, s);
  };
}

const card = (t) => C(t);
const fromCol = (m, i) => m.type === 'move' && m.src === `t${i}`;

export const LESSONS = [
  {
    id: 'layout', title: 'The layout and the goal', sub: 'Columns, the stock, the waste and the foundations',
    async run(lesson) {
      await lesson.say(['Welcome to Solitaire! I’m Pip.', 'The goal: move all 52 cards onto the four foundations, one pile per suit, from the ace up to the king.']);
      const game = lessonGame(lesson);
      const spec = {
        tab: [{ up: '5c' }, { down: 1, up: 'Jd' }, { down: 2, up: '9s' }, { down: 3, up: '2h' }, { down: 4, up: 'Qc' }, { down: 5, up: '7d' }, { down: 6, up: 'Kh' }],
        stock: 'Ac'
      };
      let shown = false;
      game.beforeHuman = async (s) => {
        if (shown) return;
        shown = true;
        game.view.marks(s, { glow: ['f0', 'f1', 'f2', 'f3'] });
        await lesson.say('The foundations are the four places at the top right. They start empty: an ace starts each one.', { buttons: [['Next', true]] });
        game.view.marks(s);
        lesson.glow(s.tab.map((col) => col[col.length - 1]));
        await lesson.say(['Below are the seven columns. The first has one card, the last seven; only the top card of each is face up.', 'Cards move between the columns to uncover the face-down ones.'], { buttons: [['Next', true]] });
        lesson.unglow();
        askFor(lesson, game, {
          text: 'Top left is the stock: the rest of the pack, face down. Tap it to turn a card over onto the waste beside it.',
          glow: [s.stock[s.stock.length - 1]],
          want: (m) => m.type === 'draw',
          refuse: () => 'Tap the stock first: the face-down pile at the top left.',
          after: async (events) => {
            const c = events[0].cards[0];
            await lesson.say([`The ${cardText(c)} is on the waste now. The waste’s top card can be played, onto a column or a foundation.`], { buttons: [['Next', true]] });
            askFor(lesson, game, {
              text: `An ace goes up to start a foundation. Drag the ${cardText(c)} to the foundations, or just tap it.`,
              glow: [c], slots: ['f0', 'f1', 'f2', 'f3'],
              want: (m) => m.type === 'move' && m.src === 'w' && m.dst[0] === 'f',
              refuse: () => `Send the ${cardText(c)} from the waste up to the foundations.`,
              after: async () => { throw new Step(); }
            });
          }
        });
        await game.beforeHuman(s);
      };
      await play(game, 'layout', spec);
      await lesson.say('That’s the whole layout: the stock and the waste, the four foundations, and the seven columns.', { buttons: [['Next', true]] });
      await lesson.quiz('Quick check: where must all the cards end up to win?', ['On the foundations', 'In the columns', 'On the waste'], 0,
        [null, 'The columns are where you work: the cards finish on the foundations, one pile per suit.', 'The waste is just the cards turned from the stock.']);
    }
  },
  {
    id: 'build', title: 'Building down', sub: 'Alternate colours, one rank lower',
    async run(lesson) {
      const game = lessonGame(lesson);
      const spec = {
        tab: [{ up: '7s' }, { down: 1, up: '6h' }, { down: 2, up: '9c' }, { down: 3, up: '8d' }, { down: 4, up: 'Qh' }, { down: 5, up: 'Kd' }, { down: 6, up: '4c' }],
        stock: '3s'
      };
      askFor(lesson, game, {
        text: ['In the columns you build down, alternating colours: a red card on a black card one higher.', 'The 6♥ fits on the 7♠. Drag it there, or tap it.'],
        glow: [card('6h'), card('7s')],
        want: (m) => fromCol(m, 1) && m.dst === 't0',
        refuse: () => 'Move the 6♥ onto the 7♠: red on black, one lower.',
        after: async (events) => {
          const flip = events.find((e) => e.type === 'flip');
          await lesson.say(`Uncovered, the face-down card turned over: the ${cardText(flip.card)}. That’s worth 5 points, and it’s how you get at the buried cards.`, { buttons: [['Next', true]] });
          askFor(lesson, game, {
            text: 'Now the 8♦ (red) can go on the 9♣ (black). Move it.',
            glow: [card('8d'), card('9c')],
            want: (m) => fromCol(m, 3) && m.dst === 't2',
            refuse: () => 'Move the 8♦ onto the 9♣.',
            after: async () => {
              askFor(lesson, game, {
                text: ['A run of face-up cards moves as one, if its first card fits. Drag the 7♠ (with the 6♥ on it) onto the 8♦, or tap the 7♠.'],
                glow: [card('7s'), card('6h'), card('8d')],
                want: (m) => fromCol(m, 0) && m.at === 0 && m.dst === 't2',
                refuse: () => 'Move the 7♠ and the 6♥ together onto the 8♦.',
                after: async () => {
                  await lesson.say(['The first column is empty now. Only a king, or a run that starts with a king, can go into an empty column.'], { buttons: [['Next', true]] });
                  askFor(lesson, game, {
                    text: 'Move the K♦ into the empty column: it turns over the card it was hiding.',
                    glow: [card('Kd')], slots: ['t0'],
                    want: (m) => fromCol(m, 5) && m.dst === 't0',
                    refuse: () => 'Move the K♦ into the empty first column.',
                    after: async () => { throw new Step(); }
                  });
                }
              });
            }
          });
        }
      });
      await play(game, 'build', spec);
      await lesson.quiz('Which card can go on the 10♠?', ['9♥', '9♣', 'J♦'], 0, [null, 'The 9♣ is black, like the 10♠: colours must alternate.', 'Columns build down: the card must be one lower, a 9.']);
      await lesson.say('Right: a red 9, the 9♥ or the 9♦.');
    }
  },
  {
    id: 'foundations', title: 'The foundations', sub: 'Up by suit, from the ace',
    async run(lesson) {
      const game = lessonGame(lesson);
      const spec = {
        tab: [{ up: 'Ah' }, { down: 1, up: '2h' }, { down: 2, up: '5s' }, { down: 3, up: '3h' }, { down: 4, up: '10c' }, { down: 5, up: 'As' }, { down: 6, up: 'Jd' }],
        stock: '8c'
      };
      askFor(lesson, game, {
        text: ['Each foundation builds up in one suit: ace, 2, 3, all the way to the king.', 'Send the A♥ up: tap it, or drag it to a foundation.'],
        glow: [card('Ah')], slots: ['f0', 'f1', 'f2', 'f3'],
        want: (m) => fromCol(m, 0) && m.dst[0] === 'f',
        refuse: () => 'Send the A♥ to the foundations first.',
        after: async () => {
          askFor(lesson, game, {
            text: 'The 2♥ goes on the A♥ next. Tap it.',
            glow: [card('2h'), card('Ah')],
            want: (m) => fromCol(m, 1) && m.dst[0] === 'f',
            refuse: () => 'Send the 2♥ up onto the A♥.',
            after: async () => {
              askFor(lesson, game, {
                text: 'And the 3♥. A tap sends a card to a foundation when it can go there, before trying the columns.',
                glow: [card('3h')],
                want: (m) => fromCol(m, 3) && m.dst[0] === 'f',
                refuse: () => 'Send the 3♥ up onto the 2♥.',
                after: async () => {
                  askFor(lesson, game, {
                    text: 'The A♠ starts another foundation. Send it up.',
                    glow: [card('As')],
                    want: (m) => fromCol(m, 5) && m.dst[0] === 'f',
                    refuse: () => 'Send the A♠ to an empty foundation.',
                    after: async () => { throw new Step(); }
                  });
                }
              });
            }
          });
        }
      });
      await play(game, 'foundations', spec);
      await lesson.say(['Each card sent up scores 10 points.', 'A card can come back down from a foundation onto a column if you need it there to build on, but that costs 15 points.'], { buttons: [['Next', true]] });
      await lesson.quiz('The 5♣ is on top of a foundation. What can go on it?', ['6♣', '6♦', '4♣'], 0, [null, 'Foundations keep to one suit: only a club.', 'Foundations build up: the next card is the 6.']);
    }
  },
  {
    id: 'stock', title: 'The stock and draw 3', sub: 'Turning cards, and three at a time',
    async run(lesson) {
      await lesson.say(['When the columns run out of moves, the stock brings new cards.', 'In draw 3 (a harder way to play, in Settings), it turns three at a time, and only the top one can be played.']);
      const game = lessonGame(lesson, { draw: 3 });
      const spec = {
        tab: [{ up: '6s' }, { down: 1, up: '10d' }, { down: 2, up: 'Qs' }, { down: 3, up: '4c' }, { down: 4, up: 'Kc' }, { down: 5, up: '2d' }, { down: 6, up: 'Jc' }],
        stock: 'Ks 9s 5h 8h 3c Qd'
      };
      askFor(lesson, game, {
        text: 'Tap the stock to turn three cards.',
        want: (m) => m.type === 'draw',
        refuse: () => 'Tap the stock to draw.',
        after: async () => {
          askFor(lesson, game, {
            text: 'Three cards came over: the 5♥ is on top, so it’s the one you can play. It fits on the 6♠.',
            glow: [card('5h'), card('6s')],
            want: (m) => m.src === 'w' && m.dst === 't0',
            refuse: () => 'Play the 5♥ from the waste onto the 6♠.',
            after: async () => {
              askFor(lesson, game, {
                text: 'Now the 9♠ is on top of the waste, so it can be played: onto the 10♦.',
                glow: [card('9s'), card('10d')],
                want: (m) => m.src === 'w' && m.dst === 't1',
                refuse: () => 'Play the 9♠ from the waste onto the 10♦.',
                after: async () => { throw new Step(); }
              });
            }
          });
        }
      });
      await play(game, 'stock', spec);
      await lesson.say(['When the stock runs out, tap its empty place to turn the waste back over into a new stock.', 'In draw 3 the cards you played change which cards come up on the next pass, so it pays to go through again.'], { buttons: [['Next', true]] });
      await lesson.say('Settings can limit the passes through the stock to three, or just one: much harder. Every winnable deal is checked against the rules you pick.', { buttons: [['Next', true]] });
      await lesson.quiz('In draw 3, which waste card can you play?', ['Only the top one', 'Any of the three', 'The bottom one'], 0, [null, 'Only the top card of the waste is free: the others are under it.', 'Only the top card of the waste is free.']);
    }
  },
  {
    id: 'strategy', title: 'Strategy', sub: 'Turn the face-down cards, and finish',
    async run(lesson) {
      const game = lessonGame(lesson, { buttons: ['auto', 'undo', 'hint'] });
      const spec = {
        tab: [{ up: '8s' }, { down: 1, up: 'Ah' }, { down: 2, up: 'Kc' }, { down: 3, up: '3d' }, { down: 4, up: 'Js' }, { down: 5, up: '9h' }, { down: 6, up: '7h' }],
        waste: '7d', stock: 'Qh'
      };
      askFor(lesson, game, {
        text: ['Two red 7s could go on the 8♠: the 7♦ from the waste, or the 7♥ from the last column.', 'Which is better? The 7♥ is sitting on six face-down cards. Move it.'],
        glow: [card('7h'), card('7d'), card('8s')],
        want: (m) => fromCol(m, 6) && m.dst === 't0',
        refuse: (m) => (m.src === 'w' ? 'That would work, but it turns nothing over. The 7♥ is hiding six cards: move it and one turns up.' : 'Move the 7♥ onto the 8♠.'),
        after: async () => { throw new Step(); }
      });
      await play(game, 'strategy', spec);
      await lesson.say(['The big ideas:', '1. Turn over face-down cards first, starting with the longest columns.', '2. Don’t empty a column until you have a king to put there.', '3. Don’t rush every card up: a low card in a column may be needed to build on. Hint (or Pip’s ?) shows the solver’s move.'], { buttons: [['Next', true]] });
      await lesson.quiz('Which move is usually best?', ['One that turns over a face-down card', 'Any move from the waste', 'Emptying a column with no king to fill it'], 0,
        [null, 'A waste move is fine, but turning a face-down card opens the game up more.', 'An empty column only helps once a king can go there.']);
      // The finish: every card face up, so Finish plays them home
      const end = {
        tab: [{ up: 'Kc Qh Js 10h 9s' }, { up: 'Kd Qs Jh 10s 9h' }, { up: 'Kh Qc Jd 10c 9d' }, { up: 'Ks Qd Jc 10d 9c' }, { up: '' }, { up: '' }, { up: '' }],
        found: { c: 8, d: 8, h: 8, s: 8 }
      };
      game.beforeHuman = async () => {
        game.beforeHuman = null;
        await lesson.say('Every card is face up now, so nothing can go wrong: press Finish (or A) and the rest go up by themselves.', { buttons: [] });
      };
      const r = await play(game, 'finish', end);
      if (r === 'won') await game.showWin();
    }
  }
];
