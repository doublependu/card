// The Learn track: nine short lessons on real hands. Each stacks the deck, scripts the robots, and has Pip talk you through it. The rules
// play every hand as they would anywhere else.

import { parseCard as C, parseCards } from '@card/shared/cards/ids.js';
import { deckForHands, seededRng } from '@card/shared/rules/deck.js';
import { GuandanGame } from './play.js';
import { ALL, engine, interpret, describe } from './rules/guandan.js';
import { addResult } from './rules/levels.js';
import { explainBeat, BOMB_ORDER } from './explain.js';

class Step extends Error {}

const L = { 2: 0, 3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 6, 9: 7, 10: 8, J: 9, Q: 10, K: 11, A: 12 };

/**
 * Starts a lesson hand: you and three robots (seats in play order: 1 on your right, 2 opposite (your partner), 3 on your left).
 * levels: [us, them] as card names; declarers: whose level is played (0 us, 1 them). `hands` are the cards each seat holds.
 * `opening`: a fresh deal, hands filled up to 27 at random, and `turn` leads. Otherwise the hand starts mid-way with only those cards:
 * the rest have been played, and `turn` says who moves first; `out` lists seats already out. `previous` (a finishing order) brings tribute:
 * the hands are then just those cards, with the rest unseen.
 */
function lessonGame(lesson, { hands, levels = [2, 2], declarers = null, opening = false, turn = 0, out = [], previous = null, rules = {} }) {
  const app = lesson.app;
  lesson.game?.leave();
  const game = new GuandanGame(app, { mode: 'lesson', seed: `lesson-${lesson.def.id}`, rules: { jump: 3, simpleA: false, short: false, returnRule: 'any', ...rules } });
  lesson.game = game;
  app.game = game;
  Object.assign(game.match, { levels: levels.map((x) => L[x]), declarers, previous });
  game.setupSeats();
  const H = hands.map((x) => parseCards(x));
  const dealer = previous ? (previous[3] + 3) % 4 : 3;
  const deck = deckForHands(H, ALL, seededRng(lesson.def.id), { first: (dealer + 1) % 4 });
  const play = () => game.playHand({
    deck,
    leader: opening ? turn : null,
    prepare: (s) => {
      if (opening) return;
      s.hands = s.hands.map((x, i) => x.slice(0, H[i].length));
      if (previous) {
        // Tribute was settled on the full deal: the lesson's hands never cancel it
        const t = s.tribute;
        if (t?.anti) Object.assign(s, { phase: 'tribute', turn: t.payers[0], tribute: { ...t, anti: false, queue: t.payers.slice() } });
        return;
      }
      const held = new Set(s.hands.flat());
      s.played = ALL.filter((c) => !held.has(c));
      Object.assign(s, { phase: 'play', tribute: null, turnUp: null });
      engine.start(s, turn);
      s.leads = 1;
      s.out = out.slice();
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
const passed = (events) => events.some((e) => e.type === 'pass' && e.seat === 0);
const ok = [['OK', true]];
const as = (cards, level) => interpret(parseCards(cards), L[level])[0];
const hide = (lesson) => { lesson.unglow(); lesson.coach.hideBubble(); };

export const LESSONS = [
  {
    id: 'level', title: 'Two decks and the level', sub: '108 cards, two teams, and the rank that beats an ace',
    async run(lesson) {
      await lesson.say(['Welcome to Throwing Eggs, Guandan in Chinese! I’m Pip.', 'Four players in two teams: your partner sits opposite you. The aim is for your team to get rid of its cards first, hand after hand, and climb the levels from 2 to A.']);
      await lesson.say(['Throwing Eggs uses two decks with all four jokers: 108 cards, 27 each.', 'Every hand is played at a level. The first is at 2.']);
      await lesson.say('Let’s deal one.', { buttons: ok });
      lesson.coach.hideBubble();
      const { game, play, name } = lessonGame(lesson, { hands: ['2c As', '', '', 'Kd'], opening: true, turn: 3 });
      game.script.robots = { 3: [{ type: 'play', cards: [C('Kd')] }] };
      game.beforeHuman = async () => {
        await lesson.say(['The badge at the top shows each team’s level, and the level of this hand in the middle.', 'At level 2 the 2s are special: they rank above the aces, just below the jokers.']);
        lesson.glow([C('Kd')]);
        await lesson.say([`${name(3)}, on your left, led the K♦: a single card.`, 'Beat a single with a higher single. Your A♠ does it, and so does your 2♣, which is higher still at this level. Select a card and press Play, or double-tap it.'], { buttons: ok });
        hide(lesson);
      };
      game.vet = (m) => (m.type === 'pass' ? 'You can pass, but you can beat it: try your A♠.' : null);
      game.afterEvents = async (events) => {
        const m = mine(events);
        if (!m) return;
        const c = m.cards[0];
        await lesson.say(c === C('As') ? 'The A♠ beats the K♦, and you kept your 2♣, the level card, for later.' : c === C('2c') ? 'Your 2♣ beats it: at level 2 the 2s are above the aces. The A♠ would have done too, and the 2 is worth keeping.' : `${describe(m.combo, 0, m.cards)} beats the K♦.`);
        throw new Step();
      };
      await until(play());
      await lesson.quiz('The level is 7. Which single is higher?', ['A♠', '7♣'], 1, ['At level 7 the 7s rank above the aces. Only jokers beat them.']);
      await lesson.say('The ranks at any level: 2 3 4 … K A, then the level’s rank, then the black jokers, then the red jokers. Two cards of one rank and suit tie: neither beats the other.');
    }
  },
  {
    id: 'wilds', title: 'Level cards and the wild heart', sub: 'Two hearts stand for any card',
    async run(lesson) {
      await lesson.say(['The two hearts of the level’s rank are wild: at level 5, both 5♥.', 'A wild can stand for any card except a joker, and it wears a gold badge.']);
      await lesson.quiz('The level is 5. Which cards are wild?', ['Both 5♥', 'All eight 5s', 'The jokers'], 0, [null, 'Only the hearts of the level’s rank are wild: the other 5s are ordinary (high) cards.', 'Jokers are high cards, never wild.']);
      const { game, play, name } = lessonGame(lesson, { hands: ['9c 9d 5h Qs 6c 3d 3s Jd', '10c 4h 7c Kd', 'Ks 2d 6s Ac', '8c 8d 8s Jc 4d'], levels: [5, 3], declarers: 0, turn: 3 });
      game.script.robots = { 3: [{ type: 'play', cards: parseCards('8c 8d 8s') }] };
      game.beforeHuman = async () => {
        lesson.glow(parseCards('8c 8d 8s'));
        await lesson.say([`${name(3)} led three 8s: a triple.`, 'You have only two 9s, but your 5♥ is wild: with them it makes three 9s.']);
        lesson.glow(parseCards('9c 9d 5h'));
        await lesson.say('Select the two 9s and the 5♥. The Play button names the play, and which wild it uses. Then press Play.', { buttons: ok });
        hide(lesson);
      };
      game.vet = (m) => (m.type === 'pass' ? 'You can beat it: two 9s and your wild 5♥ make three 9s.' : null);
      game.afterEvents = async (events) => {
        const m = mine(events);
        if (!m) return;
        await lesson.say([explainBeat(m.combo, as('8c 8d 8s', 5), L[5]), 'On its own a wild is a card of the level’s rank: a high single. Keep wilds to finish a bomb, a straight or a triple.']);
        throw new Step();
      };
      await until(play());
    }
  },
  {
    id: 'sets', title: 'Singles to full houses', sub: 'Pairs, triples, and a triple with a pair',
    async run(lesson) {
      await lesson.say(['The simplest plays: a single, a pair (two of a rank) and a triple (three of a rank). Two jokers make a pair only if they’re the same colour.', 'A full house is a triple and a pair together, and it’s ranked by its triple: the pair doesn’t matter.']);
      const { game, play, name } = lessonGame(lesson, { hands: ['9d 9s Jc Jd Js 4h 4c 6d', '10c 6h 3h 7c 8d', 'Kd Kc 5s 4d', '7h 7s Qc 6c 3d'], turn: 3 });
      game.script.robots = { 3: [{ type: 'play', cards: parseCards('7h 7s') }, { type: 'pass' }], 1: [{ type: 'pass' }, { type: 'pass' }], 2: [{ type: 'pass' }, { type: 'pass' }] };
      let turn = 0;
      game.beforeHuman = async () => {
        if (turn++ === 0) {
          lesson.glow(parseCards('7h 7s'));
          await lesson.say([`${name(3)} led a pair of 7s.`, 'Only a higher pair (or a bomb) beats a pair. Your two 9s do.'], { buttons: ok });
        } else {
          lesson.glow(parseCards('Jc Jd Js 4h 4c'));
          await lesson.say(['Everyone passed, so you lead again: anything you like.', 'Lead a full house: your three jacks with your pair of 4s. Five cards gone at once.'], { buttons: ok });
        }
        hide(lesson);
      };
      game.vet = (m, s) => {
        if (s.top && m.type === 'pass') return 'Your pair of 9s beats the 7s: try it.';
        if (s.top && m.cards.some((c) => [C('Jc'), C('Jd'), C('Js')].includes(c))) return 'That works, but it breaks up your three jacks. Your pair of 9s beats the 7s too.';
        if (!s.top && m.cards?.length !== 5) return 'Lead the three jacks and the two 4s together: select all five and press Play.';
        return null;
      };
      game.afterEvents = async (events) => {
        const m = mine(events);
        if (!m) return;
        if (m.cards.length === 2) { await lesson.say(explainBeat(m.combo, as('7h 7s', 2), 0)); return; }
        await lesson.say('A full house of jacks: only a full house with a higher triple (or a bomb) beats it, whatever its pair.');
        throw new Step();
      };
      await until(play());
      await lesson.quiz('Which full house is higher?', ['8 8 8 with A A', '9 9 9 with 3 3'], 1, ['Full houses go by the triple: three 9s beat three 8s, whatever the pairs.']);
    }
  },
  {
    id: 'runs', title: 'Straights, tubes and plates', sub: 'Five in a row, three pairs in a row, two triples in a row',
    async run(lesson) {
      await lesson.say(['Three kinds of run:', 'a straight is exactly five ranks in a row (A can be low, A2345, or high, 10JQKA, but never both); a tube is three pairs in a row, like 33 44 55; a plate is two triples in a row, like 777 888.']);
      await lesson.say('The level’s rank sits in its natural place in a run: at level K, 10-J-Q-K-A is a straight. Runs go by their place in that order.');
      const { game, play } = lessonGame(lesson, { hands: ['3c 3d 4h 4s 5c 5d 8d 9s 10c Jh Qs', '6c 6d 9c Kd 2s', 'Qc Qd 7s 7c Ah', 'Jd 10d 4c 2c 8s'], levels: ['K', 9], declarers: 0, turn: 0 });
      game.script.robots = { 1: [{ type: 'pass' }], 2: [{ type: 'pass' }], 3: [{ type: 'pass' }] };
      game.beforeHuman = async () => {
        lesson.glow(parseCards('8d 9s 10c Jh Qs'));
        await lesson.say('You lead. Your hand holds a straight, 8 to Q…');
        lesson.glow(parseCards('3c 3d 4h 4s 5c 5d'));
        await lesson.say(['…and a tube: 33 44 55.', 'Lead the tube: six low cards in one go, and only a higher tube or a bomb can beat it.'], { buttons: ok });
        hide(lesson);
      };
      game.vet = (m) => (m.type === 'play' && m.cards.length !== 6 ? 'Lead all six: 33 44 55, the tube.' : null);
      game.afterEvents = async (events) => {
        if (!mine(events)) return;
        await lesson.say('Six cards gone. A tube is beaten only by a higher tube, like 44 55 66, or by a bomb.');
        throw new Step();
      };
      await until(play());
      await lesson.quiz('Which of these is a plate?', ['7 7 7 8 8 8', '7 7 8 8 9 9', '7 8 9 10 J'], 0, [null, 'Three pairs in a row: that’s a tube.', 'Five in a row: that’s a straight.']);
      await lesson.quiz('Can a straight have six cards?', ['Yes', 'No'], 1, ['In Throwing Eggs a straight is always exactly five cards.']);
    }
  },
  {
    id: 'bombs', title: 'Bombs and their order', sub: 'Four of a kind beats anything ordinary',
    async run(lesson) {
      await lesson.say(['A bomb beats any ordinary play: four or more of a kind, a straight flush (five in a row of one suit), or all four jokers.', BOMB_ORDER]);
      const { game, play, name } = lessonGame(lesson, { hands: ['6c 6d 6s 6c#1 7d 8d 9d 10d Jd 3d', '4c 4d 4s 4c#1 4d#1 Js', '2c 3c 10h', '8c 9s 10s Jc Qc 2d'], levels: ['K', 'K'], declarers: 1, turn: 3 });
      game.script.robots = { 3: [{ type: 'play', cards: parseCards('8c 9s 10s Jc Qc') }, { type: 'pass' }], 1: [{ type: 'play', cards: parseCards('4c 4d 4s 4c#1 4d#1') }], 2: [{ type: 'pass' }] };
      let turn = 0;
      game.beforeHuman = async () => {
        if (turn++ === 0) {
          lesson.glow(parseCards('8c 9s 10s Jc Qc'));
          await lesson.say([`${name(3)} led a straight, 8 to Q. You have no higher straight…`, '…but you have four 6s: a bomb. Play them.'], { buttons: ok });
        } else {
          await lesson.say([`${name(1)} bombed back with five 4s. Five of a kind beats four, however low.`, 'Your 7♦ 8♦ 9♦ 10♦ J♦ is a straight flush, which beats five of a kind. Play it.'], { buttons: ok });
        }
        hide(lesson);
      };
      game.vet = (m) => {
        if (m.type === 'pass') return 'You have a bomb that beats it: try it.';
        if (turn === 1 && m.cards.length === 5) return 'Your straight flush would win too, but the four 6s are enough: save the bigger bomb.';
        return null;
      };
      game.afterEvents = async (events) => {
        const m = mine(events);
        if (!m) return;
        if (turn === 1) { await lesson.say(explainBeat(m.combo, as('8c 9s 10s Jc Qc', 'K'), L.K)); return; }
        await lesson.say(explainBeat(m.combo, as('4c 4d 4s 4c#1 4d#1', 'K'), L.K));
        throw new Step();
      };
      await until(play());
      await lesson.quiz('Which bomb is higher?', ['Five 2s', 'Four aces'], 0, ['More cards make a bigger bomb, whatever their rank: five 2s beat four aces.']);
      await lesson.quiz('And these?', ['A straight flush', 'Six 3s'], 1, ['Six of a kind beats a straight flush; five of a kind doesn’t.']);
    }
  },
  {
    id: 'teams', title: 'Teams and finishing order', sub: 'Let your partner’s play stand',
    async run(lesson) {
      await lesson.say(['You and your partner win or lose together.', 'So when your partner’s play is winning the round, don’t beat it: pass, and keep your cards for when they’re needed.']);
      const { game, play, name } = lessonGame(lesson, { hands: ['Ac Ad 10s 3h 8c 6d', '4s 4c Jd 9h 7d', 'Ks Kd Qc 5s 3d', '9c 5h 7s 2c 10d'], levels: [6, 6], declarers: 1, turn: 1 });
      game.script.robots = { 1: [{ type: 'play', cards: parseCards('4s 4c') }, { type: 'pass' }], 2: [{ type: 'play', cards: parseCards('Ks Kd') }], 3: [{ type: 'pass' }] };
      game.beforeHuman = async () => {
        lesson.glow(parseCards('Ks Kd'));
        await lesson.say([`${name(1)} led a pair of 4s, and your partner ${name(2)} beat it with a pair of kings.`, 'You could beat the kings with your aces, but the round is already your team’s. Pass.'], { buttons: ok });
        hide(lesson);
      };
      game.vet = (m) => (m.type === 'play' ? `Your partner ${name(2)} is winning this round: let the kings stand and keep your aces.` : null);
      game.afterEvents = async (events) => {
        if (!passed(events)) return;
        await lesson.say(['Good: your aces are still there for when your team needs the lead.', 'The order players go out in decides the hand. It ends as soon as both players of one team are out, and the team with the first player out wins it.']);
        await lesson.say('What it’s worth depends on where the partner finishes: second (a 1-2 finish), third (a 1-3) or last (a 1-4).');
        throw new Step();
      };
      await until(play());
      await lesson.quiz('You go out first and your partner third. What’s your team’s finish?', ['1-2', '1-3', '1-4'], 1, ['Your partner was third, not second.', null, 'A 1-4 is when your partner is last.']);
    }
  },
  {
    id: 'levels', title: 'Going up levels', sub: '1-2 is worth three, 1-3 two, 1-4 one',
    async run(lesson) {
      const { game, play, name } = lessonGame(lesson, { hands: ['Qc Qd', '3c 5d 6s 8h 9c Jd', '', '4c 7d 7s 10h Kc 2d'], levels: [6, 4], declarers: 0, turn: 0, out: [2] });
      game.script.robots = { 1: [{ type: 'pass' }], 3: [{ type: 'pass' }] };
      game.beforeHuman = async () => {
        game.table.plates.set(2, { winner: true, note: '1st out!' });
        await lesson.say([`Your partner ${name(2)} is already out, first.`, 'Your last two cards are a pair of queens. Play them both to go out second: a 1-2 finish!'], { buttons: ok });
        hide(lesson);
      };
      game.vet = (m) => (m.type === 'play' && m.cards.length === 1 ? 'Play both queens together, as a pair, to go out at once.' : null);
      const s = await play();
      game.check();
      const entry = addResult(game.match, s.order, game.options);
      game.updateBadge();
      await lesson.say(['Both of your team are out first and second: a 1-2 finish, worth three levels. Your team goes up from 6 to 9.', 'The losers stay where they are.']);
      lesson.coach.hideBubble();
      await game.showHandResult(s, entry);
      await lesson.say(['The team that wins a hand becomes the declarers: the next hand is played at their level, and their level’s ♥ are wild.', 'A 1-3 finish is worth two levels, a 1-4 one. (A setting makes a 1-2 worth four.)']);
      await lesson.quiz('Your team is at 9 and finishes 1-3. Where do you go?', ['10', 'J', 'Q'], 1, ['A 1-3 is worth two levels: 9, 10, J.', null, 'Three levels is a 1-2.']);
    }
  },
  {
    id: 'tribute', title: 'Tribute', sub: 'The last player gives up their best card',
    async run(lesson) {
      await lesson.say(['From the second hand on, the loser pays tribute before play: whoever finished last gives their highest card (never a wild) to whoever finished first.', 'The winner gives back any other card they like.']);
      // You finished last: your highest card goes to the winner
      {
        const { game, play, name } = lessonGame(lesson, { hands: ['Ks Qd 9c 9d 6h 4s 4c 3d', 'Ah Ac Jd 10s 8c 7d 4h 2c', 'Qs Jc 8d 7s 6c 3c 2s 10c', 'As Kh Js 9s 8s 6d 3s 2h'], levels: [3, 5], declarers: 1, previous: [1, 2, 3, 0] });
        game.script.robots = { 1: [{ type: 'return', card: C('4h') }] };
        game.beforeHuman = async (s) => {
          if (s.tribute.step === 'return') return;
          lesson.glow([C('Ks')]);
          await lesson.say([`Last hand ${name(1)} went out first and you finished last, so you pay ${name(1)} tribute.`, 'Your highest card, the K♠, is ready selected. Press Give.'], { buttons: ok });
          hide(lesson);
        };
        game.afterEvents = async (events) => {
          if (!events.some((e) => e.type === 'lead')) return;
          await lesson.say([`${name(1)} took your K♠ and gave you back the 4♥: a card they didn’t want.`, 'As the one who paid, you lead the first round.']);
          throw new Step();
        };
        await until(play());
      }
      // You finished first: a card comes to you, and you choose one to give back
      {
        const { game, play, name } = lessonGame(lesson, { hands: ['Ad Ac Kh Qs Js 10c 3c 9h 9s 7d', 'Qh 10h 8c 6s 5d 4c 2c', '6c 6d Jd 8d 7s 5c 4s', 'RJ Qc 10d 8s 7c 6h 3h 2d'], levels: [5, 3], declarers: 0, previous: [0, 1, 2, 3] });
        game.script.robots = { 3: [{ type: 'tribute', card: C('RJ') }] };
        game.beforeHuman = async (s) => {
          if (s.tribute.step !== 'return') return;
          lesson.glow([C('RJ'), C('3c')]);
          await lesson.say([`This time you went out first and ${name(3)} last: ${name(3)} had to give you a red joker!`, 'Now give a card back. Give one you don’t need: your 3♣ is in no pair or run. Select it and press Give back.'], { buttons: ok });
          hide(lesson);
        };
        game.afterEvents = async (events) => {
          const r = events.find((e) => e.type === 'return');
          if (!r) return;
          await lesson.say(r.card === C('3c') ? 'Good: a lone low card is the cheapest to give away.' : 'That works, but a lone low card like the 3♣ costs you least.');
          throw new Step();
        };
        await until(play());
      }
      await lesson.say(['After a 1-2 finish both losers pay: the higher card goes to the first player, the lower to the second, and each gives one back.', 'And in a 1-4, the last player is the winner’s own partner, who pays their partner.']);
      await lesson.quiz('The players who must pay hold both red jokers between them. What happens?', ['They pay as usual', 'No tribute this hand', 'They pay with the jokers'], 1, ['Two red jokers between the payers cancel the tribute: the winners of the last hand lead instead.', null, 'Holding both red jokers cancels the tribute altogether.']);
    }
  },
  {
    id: 'ace', title: 'The A level, and playing for your partner', sub: 'Win at your A; jiefeng hands your partner the lead',
    async run(lesson) {
      await lesson.say(['Nobody goes past A. A team at A must win a hand played at its own A, with a 1-2 or a 1-3 finish, to win the match.', 'A 1-4, or losing that hand, is a failed try. After three failed tries the team drops back to 2.']);
      const { game, play, name } = lessonGame(lesson, { hands: ['3c 3d 8s 9d Jc', '6c 7d 10s Qd 2c 5h', 'Ks Kd', '4c 4d 6s 7c 9c Jd 10h'], levels: ['A', 'J'], declarers: 0, turn: 0 });
      game.script.robots = { 1: [{ type: 'pass' }, { type: 'pass' }], 2: [{ type: 'play', cards: parseCards('Ks Kd') }], 3: [{ type: 'pass' }] };
      let turn = 0;
      game.beforeHuman = async () => {
        if (turn++ === 0) {
          lesson.glow(parseCards('3c 3d'));
          await lesson.say([`This hand is at your A: win it 1-2 or 1-3 and you win the match.`, `Your partner ${name(2)} has two cards left. Help: lead your lowest pair, the 3s, so they can beat it and go out.`], { buttons: ok });
        } else {
          await lesson.say([`${name(2)} beat it with kings and is out first!`, 'Their play stands: pass.'], { buttons: ok });
        }
        hide(lesson);
      };
      game.vet = (m, s) => (!s.top && !(m.type === 'play' && m.cards.length === 2 && m.cards.includes(C('3c'))) ? 'Lead your pair of 3s: your partner can beat a low pair and go out.' : null);
      game.afterEvents = async (events) => {
        const r = events.find((e) => e.type === 'round');
        if (!r) return;
        await lesson.say([`Nobody beat ${name(2)}’s last play. When a player goes out like that, the lead passes to their partner: you. That’s jiefeng.`, 'Now get out before both opponents do, and your team wins at A.']);
        throw new Step();
      };
      await until(play());
      await lesson.quiz('Your team is at A and finishes 1-4. What happens?', ['You win the match', 'A failed try at A', 'You drop to 2 at once'], 1, ['At A only a 1-2 or 1-3 wins the match.', null, 'You drop to 2 only after three failed tries.']);
      await lesson.say(['That’s Throwing Eggs. Play for your partner: feed them low cards when they’re nearly out, keep your bombs for an opponent about to go out, and let your partner’s winning plays stand.', 'Turn Hints on in Settings and I’ll be at the ? button in every game.']);
    }
  }
];

