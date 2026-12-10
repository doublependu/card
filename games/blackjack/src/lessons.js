// The Learn track: seven short lessons on real hands, as the plan has them: the goal and the card values, hit or stand, soft hands,
// doubling, splitting, insurance (and why to say no), and a basic-strategy drill. Each stacks the shoe so the hand teaches its point,
// plays with just you at the table (Volt deals), and has Pip talk you through it. The rules play every move as they would anywhere else;
// where a lesson wants the chart's play, Pip refuses the others and says why.

import { parseCards } from '@card/shared/cards/ids.js';
import { BlackjackGame } from './play.js';
import { legal, valueOf } from './rules/blackjack.js';
import { basicPlay } from './rules/strategy.js';
import { whyPlay } from './explain.js';

const NAMES = { hit: 'Hit', stand: 'Stand', double: 'Double', split: 'Split', surrender: 'Surrender' };

/** A lesson's table: just you against Volt, the default rules */
function lessonTable(lesson) {
  const game = new BlackjackGame(lesson.app, { mode: 'lesson', seed: `lesson-${lesson.def.id}`, players: 1, me: 0, rules: { decks: 2, h17: false, surrender: false, peek: true } });
  lesson.game = game;
  lesson.app.game = game;
  game.setupSeats();
  let dealt = 0;
  /** One hand off a stacked shoe (your first card, the dealer's up card, your second, the hole card, then the draws in order) */
  const hand = async (shoe) => {
    const s = await game.playHand({ shoe: parseCards(shoe), show: dealt++ === 0 });
    return s;
  };
  return { game, hand };
}

/** Pip refuses a play that isn't the chart's, with the chart's reason */
const chartOnly = (game) => (m, s) => {
  if (m.type === 'insurance') return m.take ? 'Not this time: say no to insurance. Lesson 6 says why.' : null;
  const h = s.spots[0].hands[s.hand];
  const up = valueOf(s.dealer.cards[0]);
  const { play } = basicPlay(s.options, h.cards, up, legal(s, 0).map((x) => x.type));
  return m.type === play ? null : `The chart says ${NAMES[play].toLowerCase()} here. ${whyPlay(s.options, h.cards, up, play)}`;
};

/** Pip's word after a hand, then the cards go to the tray */
async function after(lesson, game, s, text) {
  await lesson.say(text, { buttons: [['Next', true]] });
  lesson.coach.hideBubble();
  await game.tidy(s);
}

const once = (fn) => { let done = false; return async (...a) => { if (done) return; done = true; await fn(...a); }; };

export const LESSONS = [
  {
    id: 'values', title: 'The goal and the card values', sub: 'Beat the dealer without going over 21',
    async run(lesson) {
      await lesson.say(['Welcome to blackjack! I’m Pip.', 'You play against the dealer, Volt. Finish nearer 21 than the dealer, without going over, and you win.', 'No money here: a win scores a point, a loss loses one.']);
      const { game, hand } = lessonTable(lesson);
      game.vet = (m) => (m.type !== 'stand' ? 'You have 19: a strong hand. Stand and keep it.' : null);
      game.beforeHuman = once(async (s) => {
        lesson.glow(s.spots[0].hands[0].cards);
        await lesson.say(['Your cards: a 10 and a 9. Number cards count as marked, so that’s 19.', 'The dealer shows a 7; the other card is face down until everyone has played.', '19 is strong. Press Stand (or S) to keep it.'], { buttons: [['OK', true]] });
        lesson.unglow();
        lesson.coach.hideBubble();
      });
      let s = await hand('10c 7d 9h Qs');
      await after(lesson, game, s, ['The dealer turns the hole card: a queen. Picture cards count 10, so the dealer has 17.', 'The dealer must stand on 17 or more. Your 19 beats 17: +1 point.']);
      game.beforeHuman = null;
      s = await hand('As 9d Kh 7c');
      await after(lesson, game, s, ['An ace and a king: blackjack! An ace counts 11 (or 1, whichever helps), so ace plus a 10-card is 21 in two cards.', 'A blackjack wins at once, and scores +1½.']);
      await lesson.quiz('What do an ace, a 6 and a king add up to?', ['17', '27', '7'], 0, [null, 'The ace counts 1 when 11 would go over 21: 1 + 6 + 10 = 17.', 'The king counts 10: 1 + 6 + 10 = 17.']);
      await lesson.say('Right. Next: when to take another card.');
    }
  },
  {
    id: 'hit-stand', title: 'Hit or stand', sub: 'Take a card, or keep what you have',
    async run(lesson) {
      const { game, hand } = lessonTable(lesson);
      game.vet = chartOnly(game);
      let step = 0;
      game.beforeHuman = async (s) => {
        step++;
        if (step === 1) {
          await lesson.say(['You have 12. The dealer shows a king.', 'Hit takes another card (press Hit, H, or tap your cards). Stand keeps what you have.', 'A 10 showing makes a strong dealer hand likely, so 12 isn’t enough. Hit.'], { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
        } else if (step === 2) {
          await lesson.say('An 8: now 20. Stand.', { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
        } else if (step === 3) {
          await lesson.say(['13 against a 6. Here, stand!', 'The dealer must hit until 17. Showing a 6, the dealer busts (goes over 21) about 42% of the time. Don’t risk busting first.'], { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
        }
      };
      let s = await hand('9h Kd 3c 7s 8c');
      await after(lesson, game, s, ['Volt peeked at the hole card for blackjack (with a 10 or an ace showing, the dealer checks), then had 17.', 'Your 20 wins.']);
      s = await hand('10s 6h 3d Jc 9d');
      await after(lesson, game, s, ['The dealer had 16, so had to hit: a 9 made 25. Bust! You win without risking a card.']);
      await lesson.quiz('You have 15. The dealer shows a 5. Hit or stand?', ['Stand', 'Hit'], 0, [null, 'With a 5 showing, the dealer busts often. Stand on 12-16 against 4, 5 and 6 (and 13-16 against 2 and 3).']);
      await lesson.say('The rule of thumb: against 7 or higher, hit up to 16; against 2 to 6, stand on 13 or more (12 against 4-6).');
    }
  },
  {
    id: 'soft', title: 'Soft hands', sub: 'With an ace as 11, a card can’t bust you',
    async run(lesson) {
      const { game, hand } = lessonTable(lesson);
      game.vet = chartOnly(game);
      let step = 0;
      game.beforeHuman = async () => {
        step++;
        if (step === 1) {
          await lesson.say(['An ace and a 7: soft 18. Soft means the ace counts 11, and can drop to 1 if a card would take you over.', 'So no single card can bust you. Against a 9, 18 often loses: hit!'], { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
        } else if (step === 2) {
          await lesson.say('A 2: soft 20. Now stand.', { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
        }
      };
      const s = await hand('Ac 9s 7d 8h 2d');
      await after(lesson, game, s, ['The dealer had 17, and your 20 wins.', 'Soft hands are your chance to improve safely. Soft 17 or less: always hit (or double).']);
      await lesson.quiz('An ace, a 5 and a 9. What do you have?', ['Hard 15', 'Soft 25', 'Soft 15'], 0, [null, 'Counting the ace as 11 would make 25, over 21, so it counts 1: hard 15.', 'The ace has to count 1 here (11 would bust), so it’s hard: 15.']);
    }
  },
  {
    id: 'double', title: 'Doubling', sub: 'Twice the points, exactly one more card',
    async run(lesson) {
      const { game, hand } = lessonTable(lesson);
      game.vet = chartOnly(game);
      game.beforeHuman = once(async () => {
        await lesson.say(['11 against a 6: the best spot in the game.', 'Double: the hand is worth 2 points, and you get exactly one more card. Only on your first two cards.', 'A 10 now makes 21, and the 6 may well bust. Press Double (or D).'], { buttons: [['OK', true]] });
        lesson.coach.hideBubble();
      });
      const s = await hand('6s 6h 5h Jd 10c 7c');
      await after(lesson, game, s, ['21! The dealer had 16, hit, and busted with a 7. Doubled, that’s +2.', 'Double 11 against everything but an ace, 10 against 2-9, and 9 against 3-6.']);
      await lesson.quiz('You have 10. The dealer shows a 10. Double?', ['No: hit', 'Yes: double'], 0, [null, 'Against a 10, the dealer is strong: a 10 of yours isn’t worth twice the points. Just hit.']);
    }
  },
  {
    id: 'split', title: 'Splitting', sub: 'A pair becomes two hands',
    async run(lesson) {
      const { game, hand } = lessonTable(lesson);
      game.vet = chartOnly(game);
      let step = 0;
      game.beforeHuman = async (s) => {
        step++;
        if (step === 1) {
          await lesson.say(['A pair of 8s: 16, the worst total. Split them!', 'Split makes two hands, each worth a point, each starting from an 8. Press Split (or P).'], { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
        } else if (s.hand === 1 && step <= 4) {
          await lesson.say(['The second hand: 8 and 2 make 10 against a 7. You may double after splitting: do it!'], { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
          step = 5;
        }
      };
      const s = await hand('8c 7s 8d Kh 10d 2c Qc');
      await after(lesson, game, s, ['18 and 20 against the dealer’s 17: +1, and +2 for the double. +3 in all.', 'Always split aces and 8s. Never split 10s or 5s (play 5-5 as a 10).']);
      await lesson.quiz('A pair of 5s against a 6?', ['Double, as a 10', 'Split', 'Stand'], 0, [null, 'Two 5s make 10, a great hand to double. Split, they’re two poor hands.', '10 can’t bust with one card: double it.']);
    }
  },
  {
    id: 'insurance', title: 'Insurance, and why to say no', sub: 'A side bet that loses over time',
    async run(lesson) {
      const { game, hand } = lessonTable(lesson);
      let step = 0;
      game.beforeHuman = async (s) => {
        step++;
        if (step === 1 && s.phase === 'insurance') {
          await lesson.say(['The dealer shows an ace, so you’re offered insurance: a side bet of ½ point that the dealer has blackjack. It pays 2 to 1.', 'Sounds safe? Under the ace, a 10-card turns up less than one time in three, and 2 to 1 needs one in three to break even.', 'So say No (or N).'], { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
        } else if (s.phase === 'play' && step === 2) {
          await lesson.say('No blackjack under the ace. You have 19: stand.', { buttons: [['OK', true]] });
          lesson.coach.hideBubble();
        }
      };
      game.vet = (m, s) => (m.type === 'insurance' ? (m.take ? 'Say no this time; you’ll see why.' : null) : chartOnly(game)(m, s));
      const s = await hand('10s Ad 9h 6c');
      await after(lesson, game, s, ['The dealer had soft 17 and stood: your 19 wins.', 'Insurance would have lost its ½. Over many hands it loses about 7% of what you put in, even with a 20 of your own.']);
      await lesson.quiz('You hold blackjack, and the dealer shows an ace. “Even money?” (insurance)', ['No', 'Yes'], 0, [null, 'Even money is insurance by another name. Over time you score more by saying no and taking your 1½ when the dealer doesn’t have blackjack.']);
    }
  },
  {
    id: 'drill', title: 'Basic-strategy drill', sub: 'Five hands; Pip checks every play',
    async run(lesson) {
      await lesson.say(['A drill: five hands, each a classic decision. Pip only lets the chart’s play through, and says why when you miss.', 'Press the hint (?) whenever you like: it shows the chart’s play.']);
      const { game, hand } = lessonTable(lesson);
      game.vet = chartOnly(game);
      let right = 0, tries = 0;
      const vet = game.vet;
      game.vet = (m, s) => { const no = vet(m, s); tries++; if (!no) right++; return no; };
      const hands = [
        ['10h 4c 2s 9d Kc', '12 against a 4: stand. The 4 busts often enough that 12 shouldn’t risk a card.'],
        ['Ah 3d 7s 10c 2h 5d', 'Soft 18 against a 3: double! The dealer is weak and no card can bust you.'],
        ['9c 9h 9s 7d 10s Jh Kd', '9s against a 9: split. 18 loses to the 9’s likely 19; two hands from 9 do better.'],
        ['10d Qs 6c 8h 4s', '16 against a 10: hit. It feels wrong, but 16 loses most of the time if you stand.'],
        ['6d 9c 4h 8s Kh', '10 against a 9: double. You’re more likely to finish with 20 than the dealer.']
      ];
      for (const [shoe, word] of hands) {
        const s = await hand(shoe);
        await after(lesson, game, s, word);
      }
      await lesson.say(`${right === tries ? 'Every play first time: the chart’s yours.' : `${right} of ${tries} plays first time.`} The Hint button gives the chart’s play in any hand, with the reason. Good luck at the table!`);
    }
  }
];
