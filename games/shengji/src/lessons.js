// The Learn track: nine short lessons on real hands. Each starts a hand part-way (or stacks the deal), scripts the robots, and has Pip
// talk you through it. The rules play every hand as they would anywhere else. Seats: you South (0), East on your right (1) plays after
// you, your partner North (2), West (3).

import { parseCard } from '@card/shared/cards/ids.js';
import { seededRng, shuffle } from '@card/shared/rules/deck.js';
import { ShengjiGame } from './play.js';
import { ALL, ctxOf, KITTY, view } from './rules/shengji.js';
import { pointsIn, cardsText } from './rules/cards.js';
import { chooseBury } from './bots/decide.js';
import { COACH } from '@card/shared/bots/robots.js';

class Step extends Error {}

const ok = [['OK', true]];
const go = [['Let’s play', true]];

/** Card names to ids, the second copy of a card when the first is taken: cards('As As Kh') */
function picker() {
  const used = new Set();
  const one = (t) => {
    let c = parseCard(t);
    if (used.has(c)) c += 54;
    if (used.has(c)) throw new Error(`a third ${t}`);
    used.add(c);
    return c;
  };
  return {
    cards: (text) => text.trim().split(/\s+/).filter(Boolean).map(one),
    /** n cards nobody holds yet, at random */
    rest(n, rng) {
      const pool = shuffle(ALL.filter((c) => !used.has(c)), rng).slice(0, n);
      for (const c of pool) used.add(c);
      return pool;
    }
  };
}

/** The controller for a lesson, with the hand's robots named */
function lessonGame(lesson) {
  const app = lesson.app;
  const game = new ShengjiGame(app, { mode: 'lesson', seed: `lesson-${lesson.def.id}`, rules: { levels: 'free', simpleA: false, short: false } });
  lesson.game = game;
  app.game = game;
  game.setupSeats();
  const name = (seat) => game.robots[seat].name;
  return { game, name };
}

/** A hand started part-way: hands as card names per seat, the rest made up (the kitty from cards nobody holds) */
function startOf(p, rng, { hands, kitty = null, ...spec }) {
  const H = hands.map((x) => p.cards(x));
  const k = kitty ? p.cards(kitty) : p.rest(KITTY, rng);
  return { hands: H, kitty: k, ...spec };
}

/** Runs a hand until a step throws Step (the lesson's point is made) */
async function until(promise) {
  try {
    return await promise;
  } catch (e) {
    if (!(e instanceof Step)) throw e;
    return null;
  }
}

const trickOf = (events) => events.find((e) => e.type === 'trick');

/** Hands for robots, scripted: the cards are named again here from the same picker, so they must be in that seat's hand */
const byName = (state, seat, text) => {
  const want = text.trim().split(/\s+/).map((t) => parseCard(t) % 54);
  const hand = state.hands[seat].slice();
  return want.map((f) => { const i = hand.findIndex((c) => c % 54 === f); return hand.splice(i, 1)[0]; });
};
const robot = (seat, text) => (state) => ({ type: 'play', seat, cards: byName(state, seat, text) });

export const LESSONS = [
  {
    id: 'teams', title: 'Teams and the point cards', sub: 'Partners, 5s, 10s and kings',
    async run(lesson) {
      await lesson.say(['Welcome to Tractor! In Chinese it’s Tuolaji (拖拉机), Shengji (升级) or 80 Points (八十分): all names for this game. I’m Pip.', 'Four players in two teams: you and your partner opposite (North) against East and West. Two packs with their four jokers: 108 cards, 25 each and 8 left over.']);
      await lesson.say(['Some cards are worth points: each 5 is worth 5, each 10 and each king 10. That’s 200 points in the two packs.', 'One team starts the hand, the declarers. The other team, the defenders, try to win tricks with 80 points or more in them.']);
      await lesson.quiz('How many points are in this trick: K♠ 10♠ 5♠ 3♠?', ['15', '25', '28'], 1, ['Kings and 10s are 10 each, the 5 is 5: 10 + 10 + 5.', null, 'The 3 isn’t worth anything: only 5s, 10s and kings count.']);
      await lesson.say('Now on a real hand. East started, so you and North are the defenders this time: every point you win counts.', { buttons: go });
      lesson.coach.hideBubble();
      const p = picker();
      const rng = seededRng('teams');
      const { game, name } = lessonGame(lesson);
      const start = startOf(p, rng, { hands: ['Ks 6s 9d', '7s 8d Jc', 'As Qd 4c', '4s 5d 3c'], level: 0, trump: 2, starter: 1, leader: 2 });
      game.script.robots = { 2: [robot(2, 'As')], 3: [robot(3, '4s')], 1: [robot(1, '7s')] };
      game.want = (s) => ({ type: 'play', seat: 0, cards: byName(s, 0, 'Ks') });
      game.beforeHuman = async (s) => {
        lesson.glow(s.trick.flatMap((t) => t.cards));
        await lesson.say([`${name(2)}, your partner, led the A♠: nothing in spades is higher, so it should win the trick.`, 'Give your partner points: play your K♠, worth 10. Tap it, then Play (or double-tap it).'], { buttons: ok });
        lesson.unglow();
        lesson.coach.hideBubble();
      };
      game.vet = (m) => (m.cards.length === 1 && m.cards[0] % 54 === parseCard('Ks') ? null : 'Your partner’s A♠ is winning this trick. Give it the K♠: 10 points for your side.');
      game.afterEvents = async (events) => {
        const t = trickOf(events);
        if (!t) return;
        await lesson.say([`${name(2)} won the trick, with your K♠ in it: 10 points for the defenders. The tally top left counts them, with a mark at 80.`, 'The declarers’ points don’t count at all: they only try to keep you under 80.']);
        throw new Step();
      };
      await until(game.playHand({ start }));
      await lesson.quiz('Whose points count?', ['Both teams’', 'Only the defenders’', 'Only the declarers’'], 1, ['Only one side counts: the defenders, who need 80.', null, 'It’s the other way round: the defenders count theirs, and need 80.']);
    }
  },
  {
    id: 'trumps', title: 'The trump order', sub: 'Jokers, the level cards, then the trump suit',
    async run(lesson) {
      await lesson.say(['Every hand has a level: the starting team’s level (both teams start at 2). Every card of that rank is a trump, and so are the four jokers.', 'A trump suit is named in the deal (lesson 3), and all its cards are trumps too.']);
      await lesson.say(['From the top: the red jokers, the black jokers, the level card of the trump suit, the other three level cards (equal), then the trump suit from A down.', 'The level is taken out of its suit: with 7 as the level, 6 and 8 are next to each other.']);
      await lesson.quiz('The level is 7 and ♠ are trumps. Which is the highest?', ['A♠', '7♠', '7♥'], 1, ['The level cards are above the ace of trumps.', null, 'The level card in the trump suit is above the other level cards.']);
      await lesson.quiz('Same hand: which is higher, 7♥ or 7♦?', ['7♥', '7♦', 'They’re equal: the first played wins'], 2, ['Off the trump suit the level cards are all equal.', 'Off the trump suit the level cards are all equal.']);
      await lesson.say('Any trump beats any card of a plain suit. Try it.', { buttons: go });
      lesson.coach.hideBubble();
      const p = picker();
      const rng = seededRng('trumps');
      const { game, name } = lessonGame(lesson);
      const start = startOf(p, rng, { hands: ['3s 7d Qh', '5c 8h 4d', '9c Jh 6d', 'Kc 10h 2d'], level: 5, trump: 3, starter: 3, leader: 3 });
      game.script.robots = { 3: [robot(3, 'Kc')], 1: [robot(1, '5c')], 2: [robot(2, '9c')] };
      game.want = (s) => ({ type: 'play', seat: 0, cards: byName(s, 0, '3s') });
      game.beforeHuman = async (s) => {
        lesson.glow(s.trick.flatMap((t) => t.cards));
        await lesson.say([`${name(3)} led the K♣, 10 points. You have no clubs, so you may play anything.`, 'A trump wins it: the 3♠ is the lowest trump you have. (The 7♦ is a trump too, a level card, but too good to spend here.)'], { buttons: ok });
        lesson.unglow();
        lesson.coach.hideBubble();
      };
      game.vet = (m) => {
        const f = m.cards[0] % 54;
        if (f === parseCard('Qh')) return 'The Q♥ isn’t a trump here (♠ are trumps, 7s are the level), so it can’t win. Trump with the 3♠.';
        if (f === parseCard('7d')) return 'That wins, but the 7♦ is one of your best trumps. The 3♠ wins this trick just as well.';
        return null;
      };
      game.afterEvents = async (events) => {
        const t = trickOf(events);
        if (!t) return;
        await lesson.say(`Your little 3♠ beat the K♣: any trump beats any plain card. ${t.points} points for your side.`);
        throw new Step();
      };
      await until(game.playHand({ start }));
    }
  },
  {
    id: 'declare', title: 'Declaring trumps in the deal', sub: 'Show a level card; a pair overrules',
    async run(lesson) {
      await lesson.say(['The cards are dealt one at a time. While they come, anyone holding a card of the level may show it to make its suit trumps.', 'In the first hand, whoever declares first starts the hand, and picks up the kitty.']);
      await lesson.say(['A single can be overruled by a pair of identical level cards, and a pair only by a pair of jokers (no trumps).', 'This is level 2. Watch your hand as it comes in.'], { buttons: go });
      lesson.coach.hideBubble();
      const p = picker();
      const rng = seededRng('declare');
      const { game, name } = lessonGame(lesson);
      const mineCards = p.cards('Ks 9h As 5s 2s 7c Qs 3d 8s 10s 2s Jh 4s 6d 9s Jc Js 4h 3s Qd 8c 6s Ac 10d 7h');
      const pool = shuffle(ALL.filter((c) => !mineCards.includes(c)), rng);
      const deck = [];
      let i = 0;
      for (let k = 0; k < 100; k++) deck.push(k % 4 === 0 ? mineCards[i++] : pool.pop());
      deck.push(...pool.slice(0, KITTY));
      game.match.first = 0;
      game.script.noDeclare = true;
      const twoS = mineCards.filter((c) => c % 54 === parseCard('2s'));
      let step = 0;
      game.dealStops = () => [4 * 4 + 1, 4 * 10 + 1];
      game.want = (s) => (s.phase === 'deal' ? { type: 'declare', seat: 0, cards: step === 0 ? [twoS[0]] : twoS } : null);
      game.duringDeal = async () => {
        if (step === 0) {
          lesson.glow([twoS[0]]);
          await lesson.say(['There’s a 2♠, a card of the level, and you already hold three more spades: the A♠ and K♠ among them.', 'Press Declare ♠ to make spades trumps.'], { buttons: ok });
          lesson.unglow();
          lesson.coach.hideBubble();
          await game.waitDeclare((s) => s.declarations.some((d) => d.seat === 0));
          step = 1;
          await lesson.say('Spades are trumps, and since you declared first, you’ll start. The others can still overrule you with a pair of 2s.', { buttons: [['Deal on', true]] });
          lesson.coach.hideBubble();
        } else {
          lesson.glow(twoS);
          await lesson.say(['The second 2♠! Show the pair: then only a pair of jokers could overrule you, and nobody can overrule a pair with a pair.', 'Press Pair ♠.'], { buttons: ok });
          lesson.unglow();
          lesson.coach.hideBubble();
          await game.waitDeclare((s) => s.declarations.some((d) => d.seat === 0 && d.cards.length === 2));
          step = 2;
          lesson.coach.hideBubble();
        }
      };
      game.beforeHuman = async (s) => {
        if (s.phase !== 'bury') return;
        await lesson.say([`The deal is done. Spades are trumps, and you start: you’ve picked up the 8 cards of the kitty (33 in your hand now).`, 'Next lesson: what to do with them.']);
        throw new Step();
      };
      await until(game.playHand({ deck }));
    }
  },
  {
    id: 'kitty', title: 'The kitty', sub: 'Pick up 8, bury 8',
    async run(lesson) {
      await lesson.say(['The starter picks up the kitty, the 8 cards left from the deal, and then buries 8 cards face down.', 'Buried cards are out of play. Bury low cards from your short suits: with a suit gone, you can trump it later.']);
      await lesson.say(['Careful with points: if the defenders win the last trick, the points in the kitty count for them, and multiplied.', 'Here you’re the starter, with ♠ trumps at level 2.'], { buttons: go });
      lesson.coach.hideBubble();
      const p = picker();
      const rng = seededRng('kitty');
      const { game } = lessonGame(lesson);
      const myHand = p.cards('As Ks Qs 9s 7s 5s 3s 2s 2h RJ Ah Kh 10h 8h 6h Ad Qd Jd 9d 3c 6c 8c Jc 4d 7d');
      const kitty = p.cards('4s 10s 5h 4h 2d 9c 5d 6d');
      const others = [p.rest(25, rng), p.rest(25, rng), p.rest(25, rng)];
      const start = { phase: 'bury', hands: [myHand, ...others], kitty, level: 0, trump: 3, starter: 0 };
      let suggestion = null;
      game.want = (s) => (s.phase === 'bury' ? { type: 'bury', seat: 0, cards: (suggestion ??= chooseBury(view(s, 0), COACH)).cards } : null);
      game.beforeHuman = async (s) => {
        lesson.glow(kitty);
        await lesson.say(['The glowing cards came from the kitty. Now pick 8 cards to bury, then press Bury.', 'Group suggests 8: your clubs are short (3, 6, 8, J), so burying them leaves you able to trump clubs.'], { buttons: ok });
        lesson.unglow();
        lesson.coach.hideBubble();
      };
      game.vet = (m, s) => {
        const ctx = ctxOf(s);
        const top = m.cards.filter((c) => c % 54 >= 52 || (c % 54) >> 2 === s.level);
        if (top.length) return `Keep the ${cardsText(top, ctx)}: jokers and level cards are your best trumps.`;
        const pts = pointsIn(m.cards);
        if (pts >= 20) return `That buries ${pts} points. If the defenders win the last trick, the kitty’s points count for them, doubled or more. Bury low cards instead.`;
        return null;
      };
      game.afterEvents = async (events, s) => {
        if (!events.some((e) => e.type === 'buried')) return;
        const pts = pointsIn(s.buried);
        await lesson.say([`Buried${pts ? `, with ${pts} points in it` : ', and no points in it'}. Only you know what’s there.`, 'At the end of the hand the kitty is turned up: lesson 9 shows what happens if the defenders take the last trick.']);
        throw new Step();
      };
      await until(game.playHand({ start }));
    }
  },
  {
    id: 'follow', title: 'Following suit', sub: 'Trumps count as one suit',
    async run(lesson) {
      await lesson.say(['When a card is led, everyone must play a card of the same suit if they can. The cards you can’t play are dimmed.', 'If you have none of the suit, play anything: a trump to win, or a card you don’t need.'], { buttons: go });
      lesson.coach.hideBubble();
      const p = picker();
      const rng = seededRng('follow');
      const { game, name } = lessonGame(lesson);
      const start = startOf(p, rng, { hands: ['Kd 4d 6c 8c', '9d 5s 7c Qh', 'Ad 6s Jc 10h', '3d 8s 4c Kh'], level: 0, trump: 2, starter: 1, leader: 1 });
      game.script.robots = { 1: [robot(1, '9d')], 2: [robot(2, 'Ad')], 3: [robot(3, '3d')] };
      game.want = (s) => ({ type: 'play', seat: 0, cards: byName(s, 0, 'Kd') });
      game.beforeHuman = async () => {
        await lesson.say([`${name(1)} led the 9♦. You have diamonds, so you must play one: your clubs are dimmed.`, `${name(2)}, your partner, is winning with the A♦, and you play last: give it the K♦, 10 points.`], { buttons: ok });
        lesson.coach.hideBubble();
      };
      game.vet = (m) => (m.cards[0] % 54 === parseCard('Kd') ? null : 'That follows suit, but your partner is winning and you’re last to play: the K♦ adds 10 points for your side.');
      game.afterEvents = async (events) => {
        if (!trickOf(events)) return;
        await lesson.say('Your partner’s A♦ took the trick with your K♦ in it: 10 more for the defenders.');
        throw new Step();
      };
      await until(game.playHand({ start }));
      await lesson.say(['All the trumps count as one suit: the jokers, the level cards and the trump suit.', 'So if a level card is led, you follow with any trump, not with its suit.'], { buttons: go });
      lesson.coach.hideBubble();
      const q = picker();
      const start2 = startOf(q, seededRng('follow2'), { hands: ['5h 8c Kd', '2c 6d 10s', '7h 3d 4s', '9h Jd 5s'], level: 0, trump: 2, starter: 1, leader: 1 });
      game.script.robots = { 1: [robot(1, '2c')], 2: [robot(2, '7h')], 3: [robot(3, '9h')] };
      game.want = (s) => ({ type: 'play', seat: 0, cards: byName(s, 0, '5h') });
      game.beforeHuman = async () => {
        await lesson.say([`${name(1)} led the 2♣. The level is 2, so it’s a trump, not a club: you must follow with a trump.`, 'Your only trump is the 5♥ (hearts are trumps): your 8♣ is dimmed.'], { buttons: ok });
        lesson.coach.hideBubble();
      };
      game.vet = null;
      game.afterEvents = async (events) => {
        const t = trickOf(events);
        if (!t) return;
        await lesson.say(`${name(1)}’s 2♣ won: a level card is above the whole trump suit, even the 9♥.`);
        throw new Step();
      };
      await until(game.playHand({ start: start2 }));
    }
  },
  {
    id: 'pairs', title: 'Pairs and tractors', sub: 'Two of a card; pairs in a row',
    async run(lesson) {
      await lesson.say(['A pair is two identical cards: same rank and same suit, one from each pack.', 'A tractor is two or more pairs in a row in one suit (or in trumps), like ♠ 7-7-8-8. The level is left out: at level 5, 4-4-6-6 is a tractor.']);
      await lesson.quiz('A pair can be beaten by…', ['Any higher card', 'A higher pair of the suit, or a pair of trumps', 'Two higher cards'], 1, ['A single card never beats a pair.', null, 'Two different cards aren’t a pair: only a higher pair wins.']);
      await lesson.say('Your lead. Lead your tractor.', { buttons: go });
      lesson.coach.hideBubble();
      const p = picker();
      const rng = seededRng('pairs');
      const { game, name } = lessonGame(lesson);
      const start = startOf(p, rng, { hands: ['8s 8s 9s 9s Ac', '3s 3s 5s Ks 4d', 'Js Qs 4s 7s 6d', '6s 6s 10s 10s Jd'], level: 0, trump: 2, starter: 1, leader: 0 });
      game.script.robots = { 1: [robot(1, '3s 3s 5s Ks')], 2: [robot(2, 'Js Qs 4s 7s')], 3: [robot(3, '6s 6s 10s 10s')] };
      game.want = (s) => ({ type: 'play', seat: 0, cards: byName(s, 0, '8s 8s 9s 9s') });
      game.beforeHuman = async () => {
        await lesson.say(['You hold ♠ 8-8-9-9: a tractor. Pick all four and press Play: the button names the play.', 'The others must follow with four spades, with pairs among them if they have pairs.'], { buttons: ok });
        lesson.coach.hideBubble();
      };
      game.vet = (m) => (m.cards.length === 4 ? null : 'Lead all four: 8♠ 8♠ 9♠ 9♠, the tractor.');
      game.afterEvents = async (events) => {
        const t = trickOf(events);
        if (!t) return;
        await lesson.say([`${name(1)} had to put in the pair of 3s, and ${name(3)} two pairs, 6s and 10s: not in a row, so not a tractor.`, `Only a higher tractor beats a tractor, so yours won: ${t.points} points for your side.`]);
        throw new Step();
      };
      await until(game.playHand({ start }));
      await lesson.say('Now following a pair.', { buttons: go });
      lesson.coach.hideBubble();
      const q = picker();
      const start2 = startOf(q, seededRng('pairs2'), { hands: ['Jd Jd 4d 5c', '3d 7d 6c 8c', 'Kd 10d 9c 7s', 'Qd Qd 3c 4s'], level: 0, trump: 2, starter: 1, leader: 3 });
      game.script.robots = { 3: [robot(3, 'Qd Qd')], 1: [robot(1, '3d 7d')], 2: [robot(2, 'Kd 10d')] };
      game.want = (s) => ({ type: 'play', seat: 0, cards: byName(s, 0, 'Jd Jd') });
      game.beforeHuman = async () => {
        await lesson.say([`${name(3)} led a pair of Q♦. You have a pair of diamonds, so you must follow with it: the 4♦ and 5♣ won’t do.`, 'Pick your two J♦ and press Play.'], { buttons: ok });
        lesson.coach.hideBubble();
      };
      game.vet = null;
      game.afterEvents = async (events) => {
        if (!trickOf(events)) return;
        await lesson.say('The queens won: your jacks are lower. But you had to play the pair: keep pairs for following pairs.');
        throw new Step();
      };
      await until(game.playHand({ start: start2 }));
    }
  },
  {
    id: 'throws', title: 'Throws', sub: 'Lead your top cards at once',
    async run(lesson) {
      await lesson.say(['A throw is several top cards of one suit led at once: say A♣ A♣ K♣ (a pair and a single).', 'Each part must be unbeatable: if anyone else, even your partner, holds a higher card or pair for a part, the throw fails.']);
      await lesson.say(['A failed throw: the part they could beat is played instead, the rest goes back to the hand, and your side gives 10 points for each card taken back.', 'You lead now, with clubs to throw.'], { buttons: go });
      lesson.coach.hideBubble();
      const p = picker();
      const rng = seededRng('throws');
      const { game, name } = lessonGame(lesson);
      const start = startOf(p, rng, { hands: ['Ac Ac Kc 7d 8d', 'Kc 4c 9d 10s 3d', '5c 6c 6c Jd 4s', '7c 8c 9c Qd 5s'], level: 0, trump: 2, starter: 1, leader: 0 });
      game.script.robots = { 1: [robot(1, 'Kc 4c 3d')], 2: [robot(2, '5c 6c 6c')], 3: [robot(3, '7c 8c 9c')] };
      game.want = (s) => ({ type: 'play', seat: 0, cards: byName(s, 0, 'Ac Ac Kc') });
      game.beforeHuman = async () => {
        await lesson.say(['Both aces of clubs are yours, so your K♣ is the top single left: nobody can beat A♣ A♣, nor the K♣ (the other K♣ only ties, and ties go to the first played).', 'Pick A♣ A♣ K♣ and press Play: a throw.'], { buttons: ok });
        lesson.coach.hideBubble();
      };
      game.vet = (m) => (m.cards.length === 3 ? null : 'Throw all three: A♣ A♣ K♣.');
      game.afterEvents = async (events) => {
        const t = trickOf(events);
        if (!t) return;
        await lesson.say(`The throw held: three clubs at once, and ${t.points} points with them. Throws are strongest late in a hand, once you know who holds what.`);
        throw new Step();
      };
      await until(game.playHand({ start }));
      await lesson.say('Now watch a throw fail.', { buttons: go });
      lesson.coach.hideBubble();
      const q = picker();
      const start2 = startOf(q, seededRng('throws2'), { hands: ['Kh 5h 8c 9d', '6h 7h 10c Jd', 'Jh 9h Qc Kd', 'Ah Qh 3c 4d'], level: 0, trump: 3, starter: 3, leader: 3 });
      game.script.robots = { 3: [robot(3, 'Ah Qh')], 1: [robot(1, '6h')], 2: [robot(2, '9h')] };
      game.want = (s) => ({ type: 'play', seat: 0, cards: byName(s, 0, 'Kh') });
      game.beforeHuman = async (s) => {
        await lesson.say([`${name(3)} tried to throw A♥ Q♥, but your K♥ beats the Q♥. So only the Q♥ is played, the A♥ goes back, and ${name(3)}’s side pays 10 points to yours.`, 'Now win it: play your K♥.'], { buttons: ok });
        lesson.coach.hideBubble();
      };
      game.vet = (m) => (m.cards[0] % 54 === parseCard('Kh') ? null : 'Your K♥ beats the Q♥: play it.');
      game.afterEvents = async (events, s) => {
        if (!trickOf(events)) return;
        await lesson.say(`Your K♥ won. With the penalty, your side has ${s.points} points.`);
        throw new Step();
      };
      await until(game.playHand({ start: start2 }));
    }
  },
  {
    id: 'scoring', title: 'Scoring and levels', sub: '80 points to win the hand',
    async run(lesson) {
      await lesson.say(['After the last trick the defenders’ points decide. Under 80, the declarers go up: 3 levels if the defenders took nothing, 2 for 5-35, 1 for 40-75.', 'With 80 or more the defenders take over as declarers: and go up 1 level for 120, 2 for 160, 3 for 200, one more for each 40 after.']);
      await lesson.quiz('The defenders took 45 points. What happens?', ['The declarers go up 1 level', 'The declarers go up 2 levels', 'The defenders take over'], 0, [null, '5-35 is up 2; 40-75 is up 1.', 'They needed 80.']);
      await lesson.quiz('And with 130?', ['The defenders take over and go up 1', 'The declarers go up 1', 'The defenders go up 2'], 0, [null, '130 is over 80: the defenders win the hand.', '160 would be 2 levels; 120-155 is 1.']);
      await lesson.say(['The team to go past A wins the match. Declarers who hold the hand keep it: the starter’s partner starts next. If the defenders win, the player after the starter does.', 'Here’s the last trick of a hand: your side has 70.'], { buttons: go });
      lesson.coach.hideBubble();
      const p = picker();
      const rng = seededRng('scoring');
      const { game, name } = lessonGame(lesson);
      const start = startOf(p, rng, { hands: ['Ad', '3d', '4d', '10d'], kitty: '3h 4h 6h 7h 8h 9h Jh Qh', level: 0, trump: 0, starter: 3, leader: 3, points: 70 });
      game.script.robots = { 3: [robot(3, '10d')], 1: [robot(1, '3d')], 2: [robot(2, '4d')] };
      game.want = (s) => ({ type: 'play', seat: 0, cards: s.hands[0].slice() });
      game.beforeHuman = async () => {
        await lesson.say(`${name(3)} led the 10♦. Win it with your A♦ and your side reaches 80.`, { buttons: ok });
        lesson.coach.hideBubble();
      };
      const s = await until(game.playHand({ start }));
      if (s) {
        const row = game.settleHand(s);
        await game.showHandResult(s, row);
        await lesson.say([`80 exactly: the defenders take over, without going up. You and ${name(2)} declare next hand, at your level, and you start.`]);
      }
    }
  },
  {
    id: 'bonus', title: 'The kitty bonus on the last trick', sub: 'Win the last trick to take the kitty’s points',
    async run(lesson) {
      await lesson.say(['If the defenders win the last trick, the points buried in the kitty count for them, multiplied: by 2 for a single led to that trick, 4 for a pair, 2 for each card led.', 'So declarers keep top trumps for the end, and defenders save a pair for it.'], { buttons: go });
      lesson.coach.hideBubble();
      const p = picker();
      const rng = seededRng('bonus');
      const { game, name } = lessonGame(lesson);
      const start = startOf(p, rng, { hands: ['RJ RJ', 'Ks 4s', '6d 7d', '8c 9c'], kitty: '5c 10d Kc 3s 4d 6s 7c 8d', level: 0, trump: 2, starter: 1, leader: 0, points: 50 });
      game.script.robots = { 1: [robot(1, 'Ks 4s')], 2: [robot(2, '6d 7d')], 3: [robot(3, '8c 9c')] };
      game.want = (s) => ({ type: 'play', seat: 0, cards: s.hands[0].slice() });
      game.beforeHuman = async () => {
        await lesson.say([`The last trick. You’re defending with 50 points, and you hold a pair of red jokers: nothing beats them.`, `${name(1)} buried a kitty (face down there). Lead your pair and win the last trick.`], { buttons: ok });
        lesson.coach.hideBubble();
      };
      let over = null;
      game.afterEvents = async (events) => {
        const e = events.find((x) => x.type === 'over');
        if (e) over = e;
      };
      const s = await until(game.playHand({ start }));
      if (s && over) {
        await lesson.say([`The kitty held ${over.kittyPoints} points. You led a pair to the last trick, so they count × ${over.multiplier}: ${over.bonus} more.`, `That makes ${over.points}: the defenders take over, and go up.`]);
        const row = game.settleHand(s);
        await game.showHandResult(s, row);
      }
    }
  }
];

