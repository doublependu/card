// The Learn track: five short lessons on real hands, plus one on the party cards. Each stacks the deck, scripts the robots, and has Pip
// talk you through it. The rules play every hand as they would anywhere else.

import { parseCard as C, parseCards, packs, cardText } from '@card/shared/cards/ids.js';
import { deckForHands, seededRng } from '@card/shared/rules/deck.js';
import { EightsGame } from './play.js';

const ALL = packs(1);
class Step extends Error {}

/** Starts a lesson hand: three players (you, Rivet, Sprocket), with these hands, this discard pile (top last) and stock (top first) */
function lessonGame(lesson, { hands, discard, stock = [], rules = {}, players = 3, prepare = null }) {
  const app = lesson.app;
  const game = new EightsGame(app, { mode: 'lesson', players, seed: `lesson-${lesson.def.id}`, rules: { players, draw: 'one', party: false, target: 100, ...rules } });
  lesson.game = game;
  app.game = game;
  game.setupSeats();
  const H = hands.map((x) => parseCards(x));
  const rng = seededRng(lesson.def.id);
  // create() deals from the top: the hands, then the first discard, then the stock. A longer pile or shorter hands come from prepare.
  const full = H.map((x) => x.concat(Array(5 - x.length).fill(null)));
  const pile = parseCards(discard);
  const deck = deckForHands(full, ALL, rng, { first: 0, extra: [pile[pile.length - 1], ...parseCards(stock.join(' '))] });
  const play = (more = {}) => game.playHand({
    deck,
    prepare: (s) => {
      s.hands = s.hands.map((x, i) => x.slice(0, H[i].length));
      const extra = pile.slice(0, -1);
      s.discard = [...extra, s.discard[0]];
      s.stock = s.stock.filter((c) => !extra.includes(c) && !s.hands.flat().includes(c));
      // Cards taken out of the hands go back to the bottom of the stock
      const used = new Set([...s.hands.flat(), ...s.discard, ...s.stock]);
      for (const c of ALL) if (!used.has(c)) s.stock.push(c);
      prepare?.(s);
      more.prepare?.(s);
    }
  });
  return { game, play };
}

/** Runs the hand until a step throws Step (the lesson's point is made) */
async function until(promise) {
  try {
    await promise;
  } catch (e) {
    if (!(e instanceof Step)) throw e;
  }
}

export const LESSONS = [
  {
    id: 'match', title: 'Matching rank or suit', sub: 'The one rule that runs the game',
    async run(lesson) {
      await lesson.say(['Welcome to Crazy Eights! I’m Pip.', 'The aim: be the first to get rid of all your cards.']);
      const { game, play } = lessonGame(lesson, {
        hands: ['7h 9c Kh 2s 5s', 'Js 4s Qd 3c 9h', 'As 6c 10d Jc 3d'],
        discard: '7s', stock: ['Kd', '6h']
      });
      let turns = 0;
      game.beforeHuman = async (s) => {
        if (turns === 0) {
          lesson.glow([C('7s')]);
          await lesson.say(['The top card of the pile is the 7♠.', 'You can play any card that matches it: the same suit (a spade) or the same rank (a 7).', 'Your 7♥, 2♠ and 5♠ all match. Tap one to play it.'], { buttons: [['Got it', true]] });
          lesson.unglow();
          lesson.coach.hideBubble();
        } else {
          await lesson.say(`Now the top card is the ${cardText(s.discard[s.discard.length - 1])}. Find a card that matches it, by suit or by rank.`, { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
        }
        turns++;
      };
      // Rivet follows hearts with the 9♥ or spades with the 4♠; Sprocket, out of hearts, draws, or covers the 4♠ with the A♠
      game.script.robots = {
        1: [(st) => (st.suit === 2 ? { type: 'play', card: C('9h') } : { type: 'play', card: C('4s') })],
        2: [(st) => (st.suit === 2 ? { type: 'draw' } : { type: 'play', card: C('As') })]
      };
      game.afterEvents = async (events) => {
        const mine = events.find((e) => e.type === 'play' && e.seat === 0);
        if (!mine) return;
        if (turns === 1) {
          await lesson.say(mine.card === C('7h') ? 'The 7♥ matched by rank, and now the suit to follow is hearts.' : `The ${cardText(mine.card)} matched by suit: spades stay the suit to follow.`, { buttons: [['Next', true]] });
          await lesson.say('Now the robots take their turns, one after another round the table.', { buttons: [['Watch', true]] });
          lesson.coach.hideBubble();
        } else throw new Step();
      };
      await until(play());
      await lesson.quiz('Quick check: which of these could go on the 9♦?', ['9♣', '4♠', 'J♥'], 0, [null, 'The 4♠ is neither a 9 nor a diamond.', 'The J♥ is neither a 9 nor a diamond.']);
      await lesson.say('Right: the 9♣ matches by rank. Any diamond would match too.');
    }
  },
  {
    id: 'eights', title: 'Eights are wild', sub: 'Play one on anything, and name the suit',
    async run(lesson) {
      const { game, play } = lessonGame(lesson, {
        hands: ['8c 3s 4s 9s 10d', 'Qd 5c 7c 2h 6d', 'Kc Jd 3h 4c 10c'],
        discard: 'Kh'
      });
      game.beforeHuman = async () => {
        lesson.glow([C('Kh')]);
        await lesson.say(['The top card is the K♥. None of your cards is a heart or a king…', '…but you have an 8. An 8 is wild: it goes on anything, and then you name the suit the next player must follow.'], { buttons: [['Show me', true]] });
        lesson.glow([C('8c')]);
        await lesson.say('Tap the 8♣, then pick a suit. Name the suit you have most of: you have three spades.', { buttons: [['OK', true]] });
        lesson.coach.hideBubble();
      };
      game.vet = (m) => (m.type === 'draw' ? 'You could draw, but the 8 gets you out of trouble. Try the 8♣.' : null);
      game.afterEvents = async (events) => {
        const mine = events.find((e) => e.type === 'play' && e.seat === 0);
        if (!mine) return;
        lesson.unglow();
        await lesson.say(mine.suit === 3 ? 'Spades! Now Rivet must play a spade or an 8, and you have more spades to follow with.' : 'That works, but spades would have been better: you hold three of them, so you could follow on your next turn.');
        throw new Step();
      };
      await until(play());
      await lesson.say('Eights are precious: they get you out of a jam. Use them when you have to, or to change the suit when a player is about to go out.');
    }
  },
  {
    id: 'draw', title: 'Drawing when you’re stuck', sub: 'No match? Take a card from the stock',
    async run(lesson) {
      const { game, play } = lessonGame(lesson, {
        hands: ['3c 5c 9d Jc 2d', 'Qh 5h Ad 6s 9s', 'Kd 4h 10s 6c Qs'],
        discard: '7h', stock: ['7c', 'Ks']
      });
      let step = 0;
      game.beforeHuman = async (s) => {
        if (step === 0) {
          await lesson.say(['The top card is the 7♥. You have no heart, no 7 and no 8.', 'When you can’t play, you draw one card from the stock. Tap the stock (the face-down pile), or press Draw.'], { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
        } else if (s.drawn !== null) {
          lesson.glow([s.drawn]);
          await lesson.say(`You drew the ${cardText(s.drawn)}: it matches the 7! A card you draw can be played straight away if it matches. Play it.`, { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
        }
        step++;
      };
      game.vet = (m, s) => (m.type === 'pass' && s.drawn !== null ? 'You could keep it, but playing it gets you a card closer to going out. Play the 7♣.' : null);
      game.afterEvents = async (events) => {
        if (events.some((e) => e.type === 'play' && e.seat === 0)) {
          lesson.unglow();
          await lesson.say('That’s it. If the card you draw doesn’t match, you keep it and your turn is over.');
          throw new Step();
        }
      };
      await until(play());
    }
  },
  {
    id: 'out', title: 'Going out and scoring', sub: 'The winner scores the cards left',
    async run(lesson) {
      const { game, play } = lessonGame(lesson, {
        hands: ['4s 9s', '2s Qh 8d', 'Ks 6d Jc 3h'],
        discard: '9h'
      });
      game.beforeHuman = async (s) => {
        if (s.hands[0].length === 2) {
          await lesson.say(['You’re down to two cards. The top card is the 9♥: your 9♠ matches it.', 'Play it, and keep the 4♠ for your last turn.'], { buttons: [['OK', true]] });
        } else {
          await lesson.say(`One card left, and the top card is the ${cardText(s.discard[s.discard.length - 1])}. Play your 4♠ to go out!`, { buttons: [['OK', true]] });
        }
        lesson.coach.hideBubble();
      };
      game.vet = (m, s) => (s.hands[0].length === 2 && m.type === 'play' && m.card === C('4s') ? 'The 4♠ doesn’t match the 9♥. Play the 9♠ first.' : null);
      game.script.robots = { 1: [{ type: 'play', card: C('2s') }], 2: [{ type: 'play', card: C('Ks') }] };
      await play();
      game.check();
      await lesson.say(['You went out! The hand is over, and you score the cards left in the others’ hands:', 'an 8 is worth 50, a king, queen or jack 10, the others their number (an ace is 1).', 'Rivet still holds the Q♥ and the 8♦: 60 points to you. Sprocket’s 6♦, J♣ and 3♥ add 19.']);
      await game.showHandResult();
      await lesson.say('The first to 100 points wins the match. That’s why an 8 left in your hand hurts: 50 to whoever goes out.');
    }
  },
  {
    id: 'strategy', title: 'Strategy', sub: 'Keep an 8 back; change to a suit your neighbour lacks',
    async run(lesson) {
      const { game, play } = lessonGame(lesson, {
        hands: ['8d 5c 5h Jh 3h', '9h', 'Qs 4d 6s 7d'],
        discard: '2c 10c 5s',
        prepare: (s) => { s.log.push({ seat: 1, type: 'draw', suit: 0, rank: 8 }); }
      });
      game.beforeHuman = async () => {
        await lesson.say(['Two things good players do.', 'First: earlier, when clubs were the suit, Rivet drew instead of playing. Rivet is probably out of clubs.', 'And Rivet has one card left!']);
        lesson.glow([C('5c'), C('5h'), C('8d')]);
        await lesson.say(['The top card is the 5♠. Your 5♣, 5♥ and 8♦ all play.', 'Second: don’t waste an 8 when an ordinary card does the job. Which play is best?'], { buttons: [['Let me choose', true]] });
        lesson.coach.hideBubble();
      };
      game.vet = (m) => {
        if (m.type === 'play' && m.card === C('8d')) return 'The 8 works, but you’d spend your get-out-of-jail card. An ordinary card can change the suit here.';
        if (m.type === 'play' && m.card === C('5h')) return 'Hearts let Rivet play: Rivet may well have one. Which suit is Rivet out of?';
        if (m.type === 'draw') return 'No need to draw: you have three cards that play.';
        return null;
      };
      game.script.robots = { 1: [{ type: 'draw' }], 2: [{ type: 'play', card: C('Qs') }] };
      game.afterEvents = async (events) => {
        if (events.some((e) => e.type === 'play' && e.seat === 0)) {
          lesson.unglow();
          await lesson.say('The 5♣ turns the suit to clubs, and Rivet, out of clubs, has to draw. And you still have your 8.');
          throw new Step();
        }
      };
      await until(play());
    }
  },
  {
    id: 'party', title: 'Party cards (a house rule)', sub: 'Queens skip, aces reverse, twos make them draw',
    async run(lesson) {
      const { game, play } = lessonGame(lesson, {
        hands: ['2d Qd 7s 9c Kc', '6d 3h 10s 4c Jh', '5h 9h Ah 8s 4h'],
        discard: '6d', rules: { party: true }
      });
      await lesson.say(['Party cards are a popular house rule (turn them on in Settings):', 'a queen skips the next player, an ace reverses the direction of play, and a 2 makes the next player draw two cards, unless they play a 2 of their own, which passes four on.']);
      game.beforeHuman = async () => {
        lesson.glow([C('2d'), C('Qd')]);
        await lesson.say('The top card is the 6♦. Your 2♦ makes Rivet draw two; your Q♦ skips Rivet altogether. Try the 2♦.', { buttons: [['OK', true]] });
        lesson.coach.hideBubble();
      };
      game.script.robots = { 1: [{ type: 'draw' }] };
      game.afterEvents = async (events) => {
        if (events.some((e) => e.type === 'draw' && e.seat === 1)) {
          lesson.unglow();
          await lesson.say('Rivet had no 2, so drew two cards, and the turn moved on.');
          throw new Step();
        }
      };
      await until(play());
    }
  }
];
