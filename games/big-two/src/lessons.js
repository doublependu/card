// The Learn track: seven short lessons on real hands. Each stacks the deck, scripts the robots, and has Pip talk you through it. The
// rules play every hand as they would anywhere else.

import { parseCard as C, parseCards, rankOf } from '@card/shared/cards/ids.js';
import { deckForHands, seededRng } from '@card/shared/rules/deck.js';
import { BigTwoGame } from './play.js';
import { ALL, classify, describe } from './rules/bigtwo.js';
import { explainBeat, penaltyText } from './explain.js';

class Step extends Error {}

/**
 * Starts a lesson hand: you and three robots (seats in play order: 1 on your right, 2 opposite, 3 on your left), holding these cards.
 * `opening`: a fresh deal (hands filled up to 13 at random, the 3♦ leads). Otherwise the hand starts mid-way: the cards nobody holds
 * have been played, and `turn` says who moves first.
 */
function lessonGame(lesson, { hands, opening = false, turn = 0, rules = {} }) {
  const app = lesson.app;
  const game = new BigTwoGame(app, { mode: 'lesson', players: 4, seed: `lesson-${lesson.def.id}`, rules: { players: 4, passFinal: false, target: 30, ...rules } });
  lesson.game = game;
  app.game = game;
  game.setupSeats();
  const H = hands.map((x) => parseCards(x));
  const full = H.map((x) => x.concat(Array(13 - x.length).fill(null)));
  const deck = deckForHands(full, ALL, seededRng(lesson.def.id), { first: 0 });
  const play = () => game.playHand({
    deck,
    prepare: (s) => {
      if (opening) return;
      s.hands = s.hands.map((x, i) => x.slice(0, H[i].length));
      const held = new Set(s.hands.flat());
      s.played = ALL.filter((c) => !held.has(c));
      Object.assign(s, { leads: 1, turn, top: null, passes: 0, passed: [false, false, false, false] });
    }
  });
  const name = (seat) => game.robots[seat].name;
  return { game, play, name };
}

/** Runs the hand until a step throws Step (the lesson's point is made) */
async function until(promise) {
  try {
    await promise;
  } catch (e) {
    if (!(e instanceof Step)) throw e;
  }
}

const mine = (events) => events.find((e) => e.type === 'play' && e.seat === 0);
const ok = [['OK', true]];

export const LESSONS = [
  {
    id: 'ranks', title: 'Ranks and suits', sub: '2 is high, and ♠ is the top suit',
    async run(lesson) {
      await lesson.say(['Welcome to Big Two! I’m Pip.', 'The aim: be the first to play all your cards. Everyone else pays a penalty for the cards they still hold.']);
      await lesson.say(['In Big Two the 2 is the highest rank. Then come A, K, Q, J, 10 … down to 3, the lowest.', 'When two cards have the same rank, the suit decides: ♠ beats ♥ beats ♣ beats ♦.']);
      await lesson.quiz('Which single is higher?', ['A♠', '2♦'], 1, ['Rank comes first: any 2 beats any ace, whatever the suits.']);
      await lesson.quiz('And between these two?', ['9♣', '9♥'], 1, ['Same rank, so the suit decides: ♥ is above ♣.']);
      await lesson.say('Now try it on a real hand.', { buttons: ok });
      lesson.coach.hideBubble();
      const { game, play, name } = lessonGame(lesson, {
        hands: ['4h 6c 9d Ad 2c', 'Qs 8h 5d', 'Kc 7d 6s', 'Kh 3c 10s'], turn: 3
      });
      game.script.robots = { 3: [{ type: 'play', cards: [C('Kh')] }], 1: [{ type: 'pass' }], 2: [{ type: 'pass' }] };
      game.beforeHuman = async () => {
        lesson.glow([C('Kh')]);
        await lesson.say([`${name(3)} led the K♥, a single card.`, 'To beat a single, play a higher single: your A♦ or your 2♣. Select a card and press Play, or double-tap it.'], { buttons: ok });
        lesson.unglow();
        lesson.coach.hideBubble();
      };
      game.vet = (m) => (m.type === 'pass' ? 'You can pass, but you can beat it: try your A♦.' : null);
      game.afterEvents = async (events) => {
        const m = mine(events);
        if (!m) return;
        await lesson.say(m.cards[0] === C('Ad') ? 'The A♦ beats the K♥: higher rank. And you kept your 2♣, the stronger card, for later.' : 'The 2♣ beats it, but the A♦ would have done: save your 2s, they’re your strongest cards.');
        throw new Step();
      };
      await until(play());
    }
  },
  {
    id: 'opening', title: 'The opening 3♦', sub: 'Whoever holds it leads, and must play it',
    async run(lesson) {
      const { game, play } = lessonGame(lesson, {
        hands: ['3d 3s 4c 5h 6d 7s 9c 10h Jd Qs Kc Ad 2h', '', '', ''], opening: true
      });
      game.beforeHuman = async () => {
        lesson.glow([C('3d')]);
        await lesson.say(['Every hand starts with the 3♦, the lowest card. Whoever holds it leads the first round, and that first play must include it.', 'You have it, so it’s ready selected.']);
        lesson.glow([C('3d'), C('3s'), C('4c'), C('5h'), C('6d'), C('7s')]);
        await lesson.say(['You could lead it alone, as a pair with the 3♠, or in a straight: 3-4-5-6-7.', 'The straight gets rid of five cards at once. Select them and press Play, or play the 3♦ alone.'], { buttons: ok });
        lesson.unglow();
        lesson.coach.hideBubble();
      };
      game.afterEvents = async (events) => {
        const m = mine(events);
        if (!m) return;
        await lesson.say(m.cards.length === 5 ? 'Five cards gone in one play. The others now need a higher five-card hand to beat it.' : `You led ${describe(m.combo).replace(/^./, (x) => x.toLowerCase())}. The next player must beat it with a higher play of the same size, or pass.`);
        throw new Step();
      };
      await until(play());
      await lesson.quiz('Who leads the first round of every hand?', ['The dealer', 'Whoever holds the 3♦', 'Whoever holds the 2♠'], 1, ['The deal doesn’t decide it: the 3♦ does.', null, 'The 2♠ is the highest card, not the first.']);
    }
  },
  {
    id: 'sets', title: 'Singles, pairs and triples', sub: 'Beat a play with more of the same',
    async run(lesson) {
      const { game, play, name } = lessonGame(lesson, {
        hands: ['9d 9h Js Jc Jd 4s 5c', '10c 6h 3h 7c', 'Kd Kc 5s 4d', '8h 8c Qc 6d 4h'], turn: 3
      });
      game.script.robots = { 3: [{ type: 'play', cards: parseCards('8h 8c') }, { type: 'pass' }], 1: [{ type: 'pass' }, { type: 'pass' }], 2: [{ type: 'pass' }, { type: 'pass' }] };
      let turn = 0;
      game.beforeHuman = async () => {
        if (turn++ === 0) {
          lesson.glow(parseCards('8h 8c'));
          await lesson.say([`${name(3)} led a pair of 8s. A pair is two cards of the same rank.`, 'A pair can only be beaten by a higher pair. Your 9♦ 9♥ beats it.'], { buttons: ok });
        } else {
          await lesson.say(['Everyone passed, so you lead again: anything you like.', 'A triple is three cards of the same rank. Lead your three jacks: only a higher triple beats them.'], { buttons: ok });
        }
        lesson.unglow();
        lesson.coach.hideBubble();
      };
      game.vet = (m, s) => {
        if (s.top && m.type === 'play' && m.cards.some((c) => rankOf(c) === rankOf(C('Jc')))) return 'That works, but it breaks up your three jacks. Your pair of 9s beats the 8s too.';
        if (s.top && m.type === 'pass') return 'Your pair of 9s beats the 8s: try it.';
        if (!s.top && m.cards?.length !== 3) return 'Lead all three jacks together: select them and press Play.';
        return null;
      };
      game.afterEvents = async (events) => {
        const m = mine(events);
        if (!m) return;
        if (m.cards.length === 2) {
          await lesson.say(explainBeat(m.combo, classify(parseCards('8h 8c'))));
          return;
        }
        await lesson.say('Three jacks: only a higher triple can beat them. Triples compare by rank alone, so three queens would, three 10s wouldn’t.');
        throw new Step();
      };
      await until(play());
      await lesson.quiz('Which pair is higher?', ['9♠ 9♦', '9♥ 9♣'], 0, [null, 'Same rank, so look at each pair’s higher card: the 9♠ beats the 9♥.']);
    }
  },
  {
    id: 'fives', title: 'Five-card hands', sub: 'Straight, flush, full house, four of a kind, straight flush',
    async run(lesson) {
      await lesson.say(['Five cards can make a play too, like a poker hand. From weakest to strongest:',
        'a straight (five in a row, A-2-3-4-5 is the lowest, 10-J-Q-K-A the highest), a flush (five of one suit), a full house (three and two of a kind), four of a kind plus any card, and a straight flush.']);
      await lesson.quiz('Which wins?', ['A straight', 'A flush'], 1, ['A flush beats any straight, however high the straight.']);
      await lesson.say('Now try one on a real hand.', { buttons: ok });
      lesson.coach.hideBubble();
      const { game, play, name } = lessonGame(lesson, {
        hands: ['4h 6h 8h Jh Kh 7c 7d 7s 3c 3d', '9c 9s 5c', 'Ac 2d Qd', '5s 6c 7h 8d 9h 4c'], turn: 3
      });
      game.script.robots = { 3: [{ type: 'play', cards: parseCards('5s 6c 7h 8d 9h') }] };
      game.beforeHuman = async () => {
        lesson.glow(parseCards('5s 6c 7h 8d 9h'));
        await lesson.say([`${name(3)} led a straight, 5 to 9. Only a five-card hand can beat it.`, 'You hold a flush in hearts and a full house: 7s over 3s. Either one beats a straight. Select five cards and press Play.'], { buttons: ok });
        lesson.unglow();
        lesson.coach.hideBubble();
      };
      game.vet = (m) => (m.type === 'pass' ? 'You can beat it: try your flush or your full house.' : null);
      game.afterEvents = async (events) => {
        const m = mine(events);
        if (!m) return;
        await lesson.say(explainBeat(m.combo, classify(parseCards('5s 6c 7h 8d 9h'))));
        throw new Step();
      };
      await until(play());
      await lesson.quiz('Which of these is the strongest?', ['A full house', 'Four of a kind plus a card', 'A flush'], 1, ['A full house is good, but four of a kind beats it.', null, 'A flush is beaten by a full house and by four of a kind.']);
      await lesson.say('Within a kind: straights go by their top card, flushes by suit and then the top card, full houses by their three, and four of a kind by the four.');
    }
  },
  {
    id: 'passing', title: 'Passing, and winning the lead', sub: 'A pass only skips a turn; the last to play leads',
    async run(lesson) {
      const { game, play, name } = lessonGame(lesson, {
        hands: ['4c 4s 8d Kc 2s', '9c 5h 10d 6c', 'Qh 3s 7h', '6d Jd 5d 3h'], turn: 3
      });
      game.script.robots = { 3: [{ type: 'play', cards: [C('6d')] }, { type: 'play', cards: [C('Jd')] }, { type: 'pass' }], 1: [{ type: 'play', cards: [C('9c')] }, { type: 'pass' }], 2: [{ type: 'pass' }, { type: 'pass' }] };
      let turn = 0;
      game.beforeHuman = async () => {
        turn++;
        if (turn === 1) {
          await lesson.say([`${name(3)} led the 6♦. You could beat it with your 8♦, K♣ or 2♠, or pass.`, 'This time, press Pass: I’ll show you that a pass isn’t the end of your round.'], { buttons: ok });
        } else if (turn === 2) {
          lesson.glow([C('Kc')]);
          await lesson.say(['You passed, but you can still play now: a pass only skips one turn.', 'Beat the J♦ with your K♣.'], { buttons: ok });
        } else {
          await lesson.say(['Everyone passed after your K♣, so you won the round: the plays are swept aside.', 'The winner leads anything at all. Lead your pair of 4s.'], { buttons: ok });
        }
        lesson.unglow();
        lesson.coach.hideBubble();
      };
      game.vet = (m) => {
        if (turn === 1 && m.type === 'play') return 'You could, but press Pass this time, to see what happens next.';
        if (turn === 2 && m.type === 'pass') return 'You can play again now: beat the J♦ with your K♣.';
        if (turn === 2 && m.cards?.includes(C('2s'))) return 'The 2♠ would do it, but save it: the K♣ is enough.';
        return null;
      };
      game.afterEvents = async (events) => {
        if (turn === 3 && mine(events)) {
          await lesson.say(['That’s the rhythm of Big Two: beat the play or pass, and the last to play leads the next round.', 'A house rule (in Settings) makes a pass final until the round ends, as they play in Indonesia.']);
          throw new Step();
        }
      };
      await until(play());
    }
  },
  {
    id: 'scoring', title: 'Scoring the cards left', sub: '1, 2 or 3 points a card',
    async run(lesson) {
      const { game, play, name } = lessonGame(lesson, {
        hands: ['9s 9d', '3c 4c 5d 6s 7c 8s 10c Jc Qd Kd', '4d 5s 6h Ah', '3d 4h 5h 6d 7d 8d 10d Jh Qh Ks As 2c 2h'], turn: 0
      });
      game.beforeHuman = async () => {
        await lesson.say(['You lead, and your last two cards are a pair of 9s. Play them both to go out!'], { buttons: ok });
        lesson.coach.hideBubble();
      };
      game.vet = (m) => (m.cards?.length === 1 ? 'Play both 9s together, as a pair, to go out at once.' : null);
      await play();
      game.check();
      await lesson.say(['You went out, so the hand is over. Everyone else pays for the cards still in their hand:',
        `1 point a card for 1-9 cards, 2 a card for 10-12, and 3 a card for 13 or more. ${name(2)}: ${penaltyText(4)}. ${name(1)}: ${penaltyText(10)}. ${name(3)} never got rid of a card: ${penaltyText(13)}.`]);
      lesson.coach.hideBubble();
      await game.showHandResult();
      await lesson.quiz('Someone is left with 11 cards. How many penalty points is that?', ['11', '22', '33'], 1, ['From 10 cards up each card counts 2.', null, 'Only 13 or more cards count 3 each.']);
      await lesson.say('The match ends when someone reaches the target (30 by default), and the lowest total wins. So even when you can’t win a hand, shed cards: ten or more left doubles your bill.');
    }
  },
  {
    id: 'strategy', title: 'Strategy', sub: 'Plan your plays, save your 2s, block a last card',
    async run(lesson) {
      const { game, play, name } = lessonGame(lesson, {
        hands: ['3c 4d 5s 6h 7c 9d 9s Qh Qd 2s', 'Kd', '4s 8c Jc Js 10h Ac', 'Ks 6c 8h 10s Jh 5c 3h'], turn: 0
      });
      game.beforeHuman = async () => {
        lesson.glow(parseCards('3c 4d 5s 6h 7c'));
        await lesson.say(['Good players see their hand as a few plays, not ten cards. Yours: a straight (3 to 7)…']);
        lesson.glow(parseCards('9d 9s Qh Qd'));
        await lesson.say('…a pair of 9s and a pair of queens…');
        lesson.glow([C('2s')]);
        await lesson.say(['…and the 2♠, which nothing beats. Keep a card like that to win the lead back when you need it, and play it before your last weak play.']);
        lesson.unglow();
        await lesson.say([`Now look at ${name(1)}: one card left (the plate glows). If you lead a single, ${name(1)} may beat it and go out.`, 'So lead something a single can’t answer: a pair or your straight.'], { buttons: ok });
        lesson.coach.hideBubble();
      };
      game.vet = (m) => (m.type === 'play' && m.cards.length === 1 && m.cards[0] !== C('2s') ? `A single gives ${name(1)} the chance to go out. Lead more than one card.` : null);
      game.afterEvents = async (events) => {
        const m = mine(events);
        if (!m) return;
        await lesson.say([`${name(1)} can’t follow ${m.cards.length > 1 ? 'that with a single card' : 'the 2♠'}.`, 'And when someone has one card and a single is led, beat it with your highest single, so their last card can’t get past.']);
        throw new Step();
      };
      await until(play());
      await lesson.say('That’s Big Two. Turn Hints on in Settings and I’ll be at the ? button in every game.');
    }
  }
];
