// The Learn track: four short lessons on real games, as the plan has them: asking and making books, Go fish!, remembering who asked for
// what, and strategy (ask for what others asked for, and watch what you give away). Each sets out the hands, the pond and who starts,
// scripts the robots, and has Pip talk you through it. The rules play every move as they would anywhere else.

import { parseCards, packs } from '@card/shared/cards/ids.js';
import { seededRng, shuffle } from '@card/shared/rules/deck.js';
import { FishGame } from './play.js';

const ALL = packs(1);
class Step extends Error {}

const R = { 4: 2, 5: 3, 8: 6, 9: 7, J: 9, Q: 10, K: 11 };

/**
 * Starts a lesson game: three players (you, Rivet, Sprocket), these hands, the pond's first draws (`pond`, top first; the rest of the
 * pack below them in a fixed shuffle) and who starts (`turn`)
 */
function lessonGame(lesson, { hands, pond = '', turn = 0, rules = {} }) {
  const app = lesson.app;
  const players = hands.length;
  const game = new FishGame(app, { mode: 'lesson', players, seed: `lesson-${lesson.def.id}`, rules: { players, ending: 'all', after: 'left', ...rules } });
  lesson.game = game;
  app.game = game;
  game.setupSeats();
  const H = hands.map((x) => parseCards(x));
  const top = parseCards(pond);
  const used = new Set([...H.flat(), ...top]);
  const rest = shuffle(ALL.filter((c) => !used.has(c)), seededRng(`pond-${lesson.def.id}`));
  const play = () => game.playHand({
    prepare: (s) => {
      s.hands = H.map((x) => x.slice());
      s.stock = [...top, ...rest];
      s.books = s.hands.map(() => []);
      s.shown = [];
      s.dealtBooks = [];
      s.turn = turn;
    }
  });
  return { game, play };
}

/** Runs the game until a step throws Step (the lesson's point is made) */
async function until(promise) {
  try {
    await promise;
  } catch (e) {
    if (!(e instanceof Step)) throw e;
  }
}

const same = (m, target, rank) => m.type === 'ask' && m.target === target && m.rank === rank;

export const LESSONS = [
  {
    id: 'ask', title: 'Asking, and making books', sub: 'Ask for a rank you hold; four of a kind is a book',
    async run(lesson) {
      await lesson.say(['Welcome to Go Fish! I’m Pip.', 'The aim: collect books. A book is all four cards of one rank, like four 7s. Whoever makes the most books wins.']);
      const { game, play } = lessonGame(lesson, {
        hands: ['7h 7d 7c 3s Kd', '7s 9c 2h Qd Jc', '5c 8d 4h 10s Ah'],
        pond: '6c 6d'
      });
      let asked = 0;
      game.beforeHuman = async () => {
        if (asked === 0) {
          lesson.glow(parseCards('7h 7d 7c'));
          await lesson.say(['You hold three 7s. One more and you have a book!', 'On your turn, ask another player for a rank you hold. I peeked, just this once: Rivet has a 7.', 'Tap one of your 7s, then tap Rivet’s name (or the Ask Rivet button).'], { buttons: [['OK', true]] });
          lesson.unglow();
          lesson.coach.hideBubble();
        }
        asked++;
      };
      game.vet = (m) => (asked === 1 && !same(m, 1, 5) ? 'This time, ask Rivet for 7s: tap a 7, then Rivet.' : null);
      game.afterEvents = async (events) => {
        if (events.some((e) => e.type === 'book' && e.seat === 0)) {
          await lesson.say(['Rivet had to hand over the 7♠. Four 7s: a book! It goes down in front of you.', 'And because you got what you asked for, you go again.'], { buttons: [['Next', true]] });
          throw new Step();
        }
      };
      await until(play());
      await lesson.quiz('Quick check: you hold a 3 and a king. What may you ask for?', ['3s or kings', 'Anything at all', 'Only aces'], 0, [null, 'You may only ask for a rank you already hold.', 'You may only ask for a rank you already hold.']);
      await lesson.say('Right: only for ranks in your hand. That’s why every ask tells the table something about you.');
    }
  },
  {
    id: 'fish', title: 'Go fish!', sub: 'Nobody has it? Draw from the pond',
    async run(lesson) {
      const { game, play } = lessonGame(lesson, {
        hands: ['9s 9h 4c 4d 2h', 'Kc Qd Jh 3c 6h', '10d 8s 5c Ac 7d'],
        pond: '9c Js'
      });
      let asks = 0;
      game.beforeHuman = async () => {
        if (asks === 0) {
          lesson.glow(parseCards('9s 9h'));
          await lesson.say(['Ask Sprocket for 9s this time: tap a 9, then Sprocket.'], { buttons: [['OK', true]] });
          lesson.unglow();
          lesson.coach.hideBubble();
        } else if (asks === 1) {
          await lesson.say(['You fished the very rank you asked for: lucky! Show it, and go again.', 'Ask anyone for anything you hold.'], { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
        }
        asks++;
      };
      game.vet = (m) => (asks === 1 && !same(m, 2, R[9]) ? 'Ask Sprocket for 9s: tap a 9, then Sprocket.' : null);
      game.afterEvents = async (events) => {
        const fish = events.find((e) => e.type === 'fish' && e.seat === 0);
        if (fish && !fish.lucky) {
          await lesson.say(['“Go fish!” Nobody had it, so you drew a card from the pond: a jack, not what you asked for.', 'So your turn is over, and it passes to your left.'], { buttons: [['Next', true]] });
          throw new Step();
        }
        if (events.some((e) => e.type === 'gofish' && e.to === 0) && asks === 1) {
          await lesson.say('Sprocket has no 9s, so says “Go fish!”: you take a card from the pond in the middle.', { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
        }
      };
      await until(play());
      await lesson.say('When the pond runs out, play goes on with what’s in hand. A player with no cards draws one on their turn, if there are any left.');
    }
  },
  {
    id: 'remember', title: 'Remembering who asked', sub: 'Someone asked for queens? They hold one',
    async run(lesson) {
      const { game, play } = lessonGame(lesson, {
        hands: ['Qh Qc 4s 10h 6c', 'Qs 2d 9d Kh 3h', '5d Jc 8h 7c Ad'],
        pond: '3d Jh', turn: 1
      });
      await lesson.say(['Listen to the others’ asks: they’re clues.', 'Watch Rivet and Sprocket take their turns. The asks list keeps the last few.'], { buttons: [['Watch', true]] });
      lesson.coach.hideBubble();
      game.script.robots = { 1: [{ type: 'ask', target: 2, rank: R.Q }], 2: [{ type: 'ask', target: 0, rank: R[5] }] };
      game.beforeHuman = async () => {
        await lesson.say(['Your turn. Think back: Rivet asked Sprocket for queens.', 'You may only ask for a rank you hold, so Rivet must hold a queen! You have two. Ask Rivet for queens.'], { buttons: [['OK', true]] });
        lesson.coach.hideBubble();
      };
      game.vet = (m) => (!same(m, 1, R.Q) ? 'Who asked for queens a moment ago? Rivet did, so Rivet holds one. Ask Rivet for queens.' : null);
      game.afterEvents = async (events) => {
        if (events.some((e) => e.type === 'give' && e.to === 0)) {
          await lesson.say('Rivet hands over the Q♠. Remembering who asked for what is most of the game.', { buttons: [['Next', true]] });
          throw new Step();
        }
      };
      await until(play());
      await lesson.quiz('Sprocket asked you for 5s, and you had none. What do you know?', ['Sprocket holds a 5', 'Sprocket has no 5s', 'Nothing'], 0, [null, 'Sprocket could only ask for a rank it holds.', 'An ask always gives something away: Sprocket holds a 5.']);
    }
  },
  {
    id: 'strategy', title: 'Strategy', sub: 'Ask for what others asked for; watch what you give away',
    async run(lesson) {
      const { game, play } = lessonGame(lesson, {
        hands: ['8h 8d Kc Kd 4s 6d', '2c Jh Js 3d 9c', '8s 5h Ac 10c 7h'],
        pond: '6s 5c', turn: 1
      });
      // Rivet asks you for jacks (Go fish), then Sprocket asks Rivet for 8s (Go fish), and it's your turn
      game.script.robots = { 1: [{ type: 'ask', target: 0, rank: R.J }], 2: [{ type: 'ask', target: 1, rank: R[8] }] };
      game.beforeHuman = async () => {
        await lesson.say(['Sprocket asked Rivet for 8s, and Rivet said “Go fish!”. So Sprocket holds an 8, and Rivet has none.', 'You have two 8s and two kings. Kings are a guess. The 8s are a sure thing: ask Sprocket.'], { buttons: [['OK', true]] });
        lesson.coach.hideBubble();
      };
      game.vet = (m) => (!same(m, 2, R[8]) ? 'Sprocket asked for 8s, so Sprocket holds one; Rivet has none. Ask Sprocket for 8s.' : null);
      game.afterEvents = async (events) => {
        if (events.some((e) => e.type === 'give' && e.to === 0)) {
          await lesson.say(['Three 8s now. But everyone heard you ask, so they all know you hold 8s; the last 8 is the pond’s.', 'Every ask gives something away. When you can, ask for ranks the others already know you hold, and guess only when you must.'], { buttons: [['Next', true]] });
          throw new Step();
        }
      };
      await until(play());
      await lesson.quiz('Rivet asked you for jacks. You have none. Who would you ask for jacks, if you drew one?', ['Rivet', 'Sprocket', 'Nobody'], 0, [null, 'Rivet asked for jacks, so Rivet holds one.', 'Rivet asked for jacks, so Rivet holds one.']);
      await lesson.say('That’s Go Fish. Easy robots forget; Hard ones remember every ask. Good luck!');
    }
  }
];

