// The Learn track: eight short lessons on real hands. Each stacks the deck, scripts the robots, and has Pip talk you through it. The
// rules play every hand as they would anywhere else.

import { parseCard as C, parseCards } from '@card/shared/cards/ids.js';
import { deckForHands, seededRng } from '@card/shared/rules/deck.js';
import { DoudizhuGame } from './play.js';
import { ALL, classify, describe, skipAuction, engine } from './rules/doudizhu.js';
import { explainBeat } from './explain.js';

class Step extends Error {}

/**
 * Starts a lesson hand: you (seat 0) and two robots (seat 1 plays after you, seat 2 before you), holding these cards.
 * `auction`: a fresh deal (each hand filled to 17 at random, `kitty` the landlord's three, `first` bids first).
 * Otherwise the hand starts part way through the play: `landlord` took it for `bid`, everyone holds exactly the cards given (a hand
 * given as { cards, n } is filled to n at random), the cards nobody holds have been played, and `turn` moves first.
 */
function lessonGame(lesson, { hands, kitty = '', auction = false, first = 0, landlord = 0, bid = 1, turn = 0, playCount = [2, 2, 2], bombs = 0 }) {
  const app = lesson.app;
  const game = new DoudizhuGame(app, { mode: 'lesson', seed: `lesson-${lesson.def.id}`, rules: { reveal: true, hands: 10 } });
  lesson.game = game;
  app.game = game;
  game.setupSeats();
  const spec = hands.map((x) => (typeof x === 'string' ? { cards: parseCards(x), n: null } : { cards: parseCards(x.cards), n: x.n }));
  const full = spec.map((x) => x.cards.concat(Array(Math.max(0, 17 - x.cards.length)).fill(null)));
  const deck = deckForHands(full, ALL, seededRng(lesson.def.id), { first: 0, extra: parseCards(kitty) });
  const play = () => game.playHand({
    deck,
    first: auction ? first : null,
    prepare: (s) => {
      if (auction) return;
      skipAuction(s, landlord, bid);
      s.hands = s.hands.map((dealt, i) => (spec[i].n ? dealt.slice(0, spec[i].n) : spec[i].cards.slice()));
      // The stacked cards first, then the fill
      spec.forEach((x, i) => { if (x.n) s.hands[i] = x.cards.concat(s.hands[i].filter((c) => !x.cards.includes(c))).slice(0, x.n); });
      const held = new Set(s.hands.flat());
      s.played = ALL.filter((c) => !held.has(c));
      engine.start(s, turn);
      Object.assign(s, { leads: 1, playCount: playCount.slice(), bombs });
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
const has = (m, text) => m.type === 'play' && parseCards(text).every((c) => m.cards.includes(c));
const done = async (lesson) => { lesson.unglow(); lesson.coach.hideBubble(); };

export const LESSONS = [
  {
    id: 'ranks', title: 'Ranks, with the jokers', sub: '3 is low; 2, then the jokers, are high',
    async run(lesson) {
      await lesson.say(['Welcome to Fight the Landlord, Dou Dizhu in Chinese! I’m Pip.', 'Three play: one landlord against two peasants who play together. The first to play all their cards wins for their side.']);
      await lesson.say(['Suits don’t matter at all. Ranks go from 3, the lowest, up through 10, J, Q, K and A to 2.', 'Above the 2 are the two jokers: the black joker, then the red joker, the highest card of all.']);
      await lesson.quiz('Which single is higher?', ['A♠', '2♦'], 1, ['The 2 is above the ace, whatever the suits.']);
      await lesson.quiz('And between these two?', ['Black joker', '2♠'], 0, [null, 'The jokers are above every 2.']);
      await lesson.say('Now try it on a real hand.', { buttons: ok });
      lesson.coach.hideBubble();
      const { game, play, name } = lessonGame(lesson, {
        hands: ['5s 6h Ad 2c BJ', '9c 9d Jh Qs 4d 3h', 'Kh 8c 8h 7d 4s 3s Qc'], landlord: 2, turn: 2
      });
      game.script.robots = { 2: [{ type: 'play', cards: [C('Kh')] }], 1: [{ type: 'pass' }] };
      game.beforeHuman = async () => {
        lesson.glow([C('Kh')]);
        await lesson.say([`${name(2)}, the landlord (see the hat), led the K♥: a single card.`, 'To beat a single, play a higher single. Your A♦ does it, and keeps your 2 and your joker for later. Select it and press Play, or double-tap it.'], { buttons: ok });
        await done(lesson);
      };
      game.vet = (m) => (m.type === 'pass' ? 'You can pass, but you can beat it: try your A♦.' : null);
      game.afterEvents = async (events) => {
        const m = mine(events);
        if (!m) return;
        await lesson.say(m.cards[0] === C('Ad') ? 'The A♦ beats the K♥, and you kept your 2 and your joker: your strongest cards win the lead back later.' : `That beats it, but the A♦ would have done: save your 2s and jokers, they’re the cards that win the lead back.`);
        throw new Step();
      };
      await until(play());
      await lesson.quiz('Which is the highest single card in the game?', ['2♠', 'Black joker', 'Red joker'], 2, ['The jokers beat every 2.', 'The red joker is higher still.']);
    }
  },
  {
    id: 'bidding', title: 'Bidding and the landlord', sub: 'Bid 1, 2 or 3 to play alone for the stake',
    async run(lesson) {
      await lesson.say(['Each hand starts with an auction. In turn, each player bids 1, 2 or 3, higher than the bid so far, or passes.',
        'A 3 ends the bidding at once, and so do two passes in a row after a bid. The highest bidder becomes the landlord, and the bid is the stake.']);
      await lesson.say(['The landlord takes the three cards left from the deal (everyone sees them first), so has 20 cards against two peasants with 17 each, and leads first.',
        'Bid with a hand that can clear quickly and has control cards: 2s, jokers, bombs.'], { buttons: ok });
      lesson.coach.hideBubble();
      const { game, play } = lessonGame(lesson, {
        hands: ['BJ RJ 2c 2d Ac Kd Qd Jh 10s 9c 3c 3d 4c 5d 6h 7s 8h', '', ''], kitty: '2h As 8c', auction: true, first: 0
      });
      game.script.robots = { 1: [{ type: 'bid', bid: 0 }], 2: [{ type: 'bid', bid: 0 }] };
      game.beforeHuman = async () => {
        lesson.glow([C('BJ'), C('RJ'), C('2c'), C('2d')]);
        await lesson.say(['You bid first. Your hand is strong: both jokers (together they’re the rocket), two 2s, and a long straight from 3 to K.', 'Press 3: the highest bid, which ends the auction and makes you the landlord.'], { buttons: ok });
        await done(lesson);
      };
      game.vet = (m) => (m.bid === 0 ? 'With a hand like this, bid! Press 3.' : null);
      game.afterEvents = async (events) => {
        const e = events.find((x) => x.type === 'landlord');
        if (!e) return;
        await lesson.say([`You’re the landlord for a stake of ${e.bid}. The three cards (shown at the top) joined your hand: 20 cards now, and your plate wears the hat.`,
          'You lead first. The two robots are peasants, a team: if either of them goes out first, they both win.']);
        throw new Step();
      };
      await until(play());
      await lesson.quiz('Rivet bids 1, then the next two players pass. What happens?', ['Rivet is the landlord, for 1', 'The cards are dealt again', 'The bidding goes round again'], 0, [null, 'Only when all three pass are the cards dealt again.', 'Two passes in a row after a bid end it.']);
      await lesson.quiz('All three players pass. What happens?', ['The first bidder is the landlord', 'The cards are thrown in and dealt again'], 1, ['Nobody bid, so nobody is the landlord: the cards are dealt again.']);
    }
  },
  {
    id: 'sets', title: 'Singles, pairs, triples and their attachments', sub: 'Three of a rank can carry a single or a pair',
    async run(lesson) {
      await lesson.say(['The plays: a single, a pair, three of a rank (a triple), and a triple carrying one single (三带一) or one pair (三带二).',
        'To beat a play, play the same kind with the same number of cards, higher. A triple’s attachment never counts: only the three.']);
      lesson.coach.hideBubble();
      const { game, play, name } = lessonGame(lesson, {
        hands: ['10c 10d 10h 5s 6c 6d 6h 9s 9h Kc', '3c 3d Jc Qd Kd 7c 7d', '4h 8c 8d 8h Js Qs Ah 2s 5d'], landlord: 2, turn: 2
      });
      game.script.robots = { 2: [{ type: 'play', cards: parseCards('4h 8c 8d 8h') }, { type: 'pass' }], 1: [{ type: 'pass' }, { type: 'pass' }] };
      let turn = 0;
      game.beforeHuman = async () => {
        if (turn++ === 0) {
          lesson.glow(parseCards('4h 8c 8d 8h'));
          await lesson.say([`${name(2)} led three 8s with a 4.`, 'Beat it with a higher triple carrying one single: your three 10s with the 5♠ (or the K♣). Select all four cards and press Play.'], { buttons: ok });
        } else {
          await lesson.say(['Everyone passed, so you lead: anything you like.', 'Lead your three 6s carrying your pair of 9s: three with a pair.'], { buttons: ok });
        }
        await done(lesson);
      };
      game.vet = (m, s) => {
        if (m.type === 'pass') return 'You can beat it: three 10s with the 5♠.';
        if (s.top && (has(m, '6c') || has(m, '6d') || has(m, '6h') || has(m, '9s') || has(m, '9h'))) return 'That works, but it breaks up your three 6s or your pair of 9s: carry the 5♠ or the K♣ instead.';
        if (!s.top && classify(m.cards)?.type !== 'triple2') return 'Lead three with a pair: the three 6s and both 9s together.';
        return null;
      };
      game.afterEvents = async (events) => {
        const m = mine(events);
        if (!m) return;
        if (m.combo.type === 'triple1') {
          await lesson.say(explainBeat(m.combo, classify(parseCards('4h 8c 8d 8h'))));
          return;
        }
        await lesson.say('Three 6s with a pair of 9s. Only a higher triple with a pair (or a bomb) can beat it: three 7s with a pair of 3s would.');
        throw new Step();
      };
      await until(play());
      await lesson.quiz('Three kings with a 3, against three queens with an ace: which wins?', ['Three kings with a 3', 'Three queens with an ace'], 0, [null, 'Only the three count: kings beat queens, whatever they carry.']);
    }
  },
  {
    id: 'runs', title: 'Sequences, pair sequences and airplanes', sub: 'Runs from 3 to A, and triples in a row with wings',
    async run(lesson) {
      await lesson.say(['A straight is five or more ranks in a row: 3-4-5-6-7 up to 10-J-Q-K-A, or longer. 2s and jokers can’t be in one.',
        'Pairs in a row are three or more consecutive pairs (33 44 55). An airplane is two or more consecutive triples (333 444), alone or with wings: one single, or one pair, for each triple.']);
      await lesson.say('To beat a run, play the same kind of run with the same length, higher.', { buttons: ok });
      lesson.coach.hideBubble();
      const { game, play, name } = lessonGame(lesson, {
        hands: ['7c 8d 9h 10s Jc 3d 3h 3s 4c 4d 4h Qd Kh', '5c 5d 6c 6d 10h Jd Ah', '5s 6h 7d 8c 9d Qc Ks 2d'], landlord: 2, turn: 2
      });
      game.script.robots = { 2: [{ type: 'play', cards: parseCards('5s 6h 7d 8c 9d') }, { type: 'pass' }], 1: [{ type: 'pass' }, { type: 'pass' }] };
      let turn = 0;
      game.beforeHuman = async () => {
        if (turn++ === 0) {
          lesson.glow(parseCards('5s 6h 7d 8c 9d'));
          await lesson.say([`${name(2)} led a straight, 5 to 9: five cards.`, 'Beat it with a higher straight of five: 7 to J.'], { buttons: ok });
        } else {
          lesson.glow(parseCards('3d 3h 3s 4c 4d 4h Qd Kh'));
          await lesson.say(['You lead. Your three 3s and three 4s are an airplane, and the Q and K can be its wings: eight cards in one play.', 'Select all eight and press Play.'], { buttons: ok });
        }
        await done(lesson);
      };
      game.vet = (m, s) => {
        if (m.type === 'pass') return 'You can beat it: your straight from 7 to J.';
        if (s.top && (has(m, 'Qd') || has(m, 'Kh'))) return 'Keep the Q and K for the airplane’s wings: 7 to J beats it too.';
        if (!s.top && !classify(m.cards)?.type.startsWith('plane')) return 'Lead the airplane: 333 444 with the Q and K as its wings.';
        return null;
      };
      game.afterEvents = async (events) => {
        const m = mine(events);
        if (!m) return;
        if (m.combo.type === 'straight') {
          await lesson.say(explainBeat(m.combo, classify(parseCards('5s 6h 7d 8c 9d'))));
          return;
        }
        await lesson.say(`${describe(m.combo)}. Only a higher airplane of two triples with two singles, a bomb or the rocket can beat it.`);
        throw new Step();
      };
      await until(play());
      await lesson.quiz('Which of these is a straight?', ['10 J Q K A', 'J Q K A 2', '3 4 5 6'], 0, [null, 'A 2 can’t be in a straight: runs stop at A.', 'A straight needs at least five cards.']);
      await lesson.quiz('Which of these is pairs in a row?', ['55 66 77', '55 66', '55 77 99'], 0, [null, 'It takes at least three pairs.', 'The ranks must be consecutive.']);
    }
  },
  {
    id: 'bombs', title: 'Bombs and the rocket', sub: 'Four of a kind beats anything; both jokers beat everything',
    async run(lesson) {
      await lesson.say(['A bomb is four of a rank. It beats any play that isn’t a bomb, whatever its kind or size, and a higher bomb beats a lower one.',
        'The rocket is both jokers together: it beats everything, bombs included. Every bomb or rocket played doubles the stake.']);
      lesson.coach.hideBubble();
      const { game, play, name } = lessonGame(lesson, {
        hands: ['7c 7d 7h 7s 3c 9d Jh', '4c 4d 8s Qh Kc', 'Ac Ad BJ RJ 5h 6h'], landlord: 2, bid: 2, turn: 2
      });
      game.script.robots = { 2: [{ type: 'play', cards: parseCards('Ac Ad') }, { type: 'play', cards: parseCards('BJ RJ') }], 1: [{ type: 'pass' }, { type: 'pass' }] };
      game.beforeHuman = async () => {
        lesson.glow(parseCards('Ac Ad'));
        await lesson.say([`${name(2)} led a pair of aces, and has only four cards left after it. You have no pair of 2s.`, 'But a bomb beats it: play your four 7s.'], { buttons: ok });
        await done(lesson);
      };
      game.vet = (m) => (m.type === 'pass' ? 'Don’t let the landlord through: your four 7s are a bomb.' : null);
      game.afterEvents = async (events, s) => {
        const m = mine(events);
        if (m) { await lesson.say(`A bomb! It beats the aces, and doubles the stake: ${s.bid} × 2 = ${s.bid * 2}.`); lesson.coach.hideBubble(); return; }
        const rocket = events.find((e) => e.type === 'play' && e.combo.type === 'rocket');
        if (!rocket) return;
        await lesson.say([`${name(2)} answered with the rocket: both jokers, which beat everything, even your bomb.`, `And it doubles the stake again: ${s.bid} × 2 × 2 = ${s.bid * 4}. Bombs are strong, but the rocket is stronger.`]);
        throw new Step();
      };
      await until(play());
      await lesson.quiz('The landlord leads four kings with a 5 and a 6. Can your four 3s beat it?', ['Yes: four 3s are a bomb', 'No: 3s are lower than kings'], 0, [null, 'Four with two isn’t a bomb, so any bomb beats it, even four 3s.']);
      await lesson.say('So hold your bombs for the moment they win: to stop someone about to go out, or to take the lead for your last plays.');
    }
  },
  {
    id: 'doubling', title: 'Doubling, the spring and the anti-spring', sub: 'Bombs, springs and anti-springs double the stake',
    async run(lesson) {
      await lesson.say(['The stake starts at the bid, and doubles for every bomb or rocket played.',
        'It doubles again for a spring: the landlord goes out before either peasant has played a card. And for an anti-spring: a peasant goes out when the landlord has played only its first lead.']);
      await lesson.say('You’re the landlord here, for a bid of 1. Neither peasant has played a card yet. Can you go out before they do?', { buttons: ok });
      lesson.coach.hideBubble();
      const { game, play } = lessonGame(lesson, {
        hands: ['10d Jc Qh Ks Ad 9c 9d 9h 9s', { cards: '', n: 17 }, { cards: '', n: 17 }], landlord: 0, bid: 1, turn: 0, playCount: [3, 0, 0]
      });
      game.script.robots = { 1: [{ type: 'pass' }, { type: 'pass' }], 2: [{ type: 'pass' }, { type: 'pass' }] };
      let turn = 0;
      game.beforeHuman = async () => {
        if (turn++ === 0) {
          lesson.glow(parseCards('10d Jc Qh Ks Ad'));
          await lesson.say('Lead your straight, 10 to A: no straight of five is higher.', { buttons: ok });
        } else {
          lesson.glow(parseCards('9c 9d 9h 9s'));
          await lesson.say('Nobody could beat it. Now your four 9s: a bomb, and your last play.', { buttons: ok });
        }
        await done(lesson);
      };
      game.vet = (m) => (turn === 1 && classify(m.cards ?? [])?.type !== 'straight' ? 'Lead the straight first: then the bomb goes out.' : null);
      await play();
      game.check();
      await lesson.say(['A spring! You went out and the peasants never played a card.', 'The stake: bid 1, × 2 for your bomb, × 2 for the spring = 4. You win 4 from each peasant: 8 in all.']);
      lesson.coach.hideBubble();
      await game.showHandResult();
      await lesson.quiz('Bid 2, one bomb, and a spring. What’s the stake?', ['4', '8', '16'], 1, ['Bid 2, × 2 for the bomb = 4, then × 2 for the spring.', null, 'One bomb doubles once and the spring once: 2 × 2 × 2.']);
    }
  },
  {
    id: 'peasants', title: 'Playing as peasants together', sub: 'Stop the landlord, and help your partner out',
    async run(lesson) {
      await lesson.say(['The two peasants win together: if either goes out first, both win.',
        'The peasant who plays right after the landlord should stop it: beat its low plays so it can’t shed them cheaply. The other one helps: when a partner is winning a round, let it win.']);
      lesson.coach.hideBubble();
      const { game, play, name } = lessonGame(lesson, {
        hands: ['3c 8h 8s Kd 10c', '6h', '4s 4d 9c 9d Jh Qs 2d'], landlord: 2, bid: 2, turn: 2
      });
      game.script.robots = { 2: [{ type: 'play', cards: parseCards('4s 4d') }, { type: 'pass' }], 1: [{ type: 'pass' }, { type: 'play', cards: [C('6h')] }] };
      let turn = 0;
      game.beforeHuman = async () => {
        if (turn++ === 0) {
          lesson.glow(parseCards('4s 4d'));
          await lesson.say([`${name(2)}, the landlord, led a pair of 4s. You play right after the landlord, so it’s your job to stop it.`, 'Beat it with your pair of 8s.'], { buttons: ok });
        } else {
          await lesson.say([`You won the round, and you lead. ${name(1)}, your partner, has one card left (its plate glows).`, `Lead a single it can beat: your 3♣. Then ${name(1)} can go out, and you both win.`], { buttons: ok });
        }
        await done(lesson);
      };
      game.vet = (m, s) => {
        if (s.top && m.type === 'pass') return 'Stop the landlord: your pair of 8s beats its 4s.';
        if (!s.top && !(m.cards.length === 1 && m.cards[0] === C('3c'))) return `Lead your lowest single, the 3♣: ${name(1)}’s last card can beat it.`;
        return null;
      };
      await play();
      game.check();
      await lesson.say([`${name(1)} went out, so the peasants win: you both take the stake from the landlord.`, 'If you had led your K, your partner couldn’t have followed, and the landlord would have had another chance.']);
      lesson.coach.hideBubble();
      await game.showHandResult();
      await lesson.quiz('Your partner is winning the round with a 10. You hold an ace. What do you do?', ['Pass, and let your partner win it', 'Beat it with the ace'], 0, [null, 'Your partner is already winning the round: save the ace for the landlord.']);
    }
  },
  {
    id: 'landlord', title: 'Playing as the landlord, and counting', sub: 'Weak cards first, and know when your card is top',
    async run(lesson) {
      await lesson.say(['As the landlord you play alone against two. Plan your hand as a few plays, and lead your weak ones while you still hold the cards that win the lead back.',
        'Keep count of the 2s and jokers. The counter at the top shows how many jokers, 2s and aces are still out (not in your hand and not played). It’s on in lessons and on Easy; tap it to open or close it.']);
      lesson.coach.hideBubble();
      const { game, play, name } = lessonGame(lesson, {
        hands: ['As 7h 7d 5c', '6c 8c 10d Jd Qh Kc 9s', '3d 4h 6d 9h 10s Kh Qc 8d'], landlord: 0, bid: 2, turn: 0, playCount: [3, 2, 2]
      });
      game.script.robots = { 1: [{ type: 'play', cards: [C('Jd')] }, { type: 'pass' }, { type: 'pass' }], 2: [{ type: 'pass' }, { type: 'pass' }, { type: 'pass' }] };
      let turn = 0;
      game.beforeHuman = async () => {
        turn++;
        if (turn === 1) {
          await lesson.say(['Your hand: the A♠, a pair of 7s, and the 5♣. The counter shows no jokers, no 2s and no other aces out: your A♠ is the top single.', 'So lead the 5♣ first, your weakest card, while you hold the ace to win the lead back.'], { buttons: ok });
        } else if (turn === 2) {
          lesson.glow([C('Jd')]);
          await lesson.say([`${name(1)} beat it with the J♦. Nothing out there beats your A♠ (except a bomb).`, 'Take the lead back with it.'], { buttons: ok });
        } else {
          await lesson.say('The lead is yours again, and your pair of 7s is your last play. Lead it to go out.', { buttons: ok });
        }
        await done(lesson);
      };
      game.vet = (m) => {
        if (turn === 1 && !(m.cards?.length === 1 && m.cards[0] === C('5c'))) return 'Lead the 5♣ first: your ace will win the lead back.';
        if (turn === 2 && m.type === 'pass') return 'Take the lead back with your A♠: nothing beats it.';
        if (turn === 3 && m.cards?.length !== 2) return 'Lead both 7s together: then you’re out.';
        return null;
      };
      await play();
      game.check();
      await lesson.say(['You went out first: the landlord wins. Weak cards first, top cards to win the lead back, and the last play goes out.',
        'The counter told you the ace was safe. Without it, count as you play: there are four 2s and two jokers, and an ace is only top once they’re all gone.']);
      lesson.coach.hideBubble();
      await lesson.say('That’s Fight the Landlord. Turn Hints on in Settings and I’ll be at the ? button in every game.');
    }
  }
];
