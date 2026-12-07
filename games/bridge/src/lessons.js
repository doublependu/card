// The Learn screen's fourteen lessons in two tracks: MiniBridge first (tricks, trumps, dummy, points, the contract, declarer play, the
// opening lead), then the bidding (opening, responding, fits, game and slam, Stayman and transfers, competing, Chicago scoring). Each runs
// a real deal from lessons/deals.js on the game's own controller: the robots' calls and key cards are scripted, Pip asks for your move
// and refuses a wrong one with the reason.

import { BridgeGame } from './play.js';
import { setContract, legal, controllerOf } from './rules/bridge.js';
import { hcp } from './rules/points.js';
import { callText } from './rules/auction.js';
import { DEALS, lessonDeck, callsBySeat, cards } from './lessons/deals.js';

class Step extends Error {}

/** Runs a deal until a lesson step throws Step (its point is made) */
async function until(promise) {
  try {
    return await promise;
  } catch (e) {
    if (!(e instanceof Step)) throw e;
    return null;
  }
}

const card = (text) => cards(text)[0];
const play = (text) => ({ type: 'play', cards: [card(text)] });
const call = (c) => ({ type: 'call', call: c });

/** Pip says something during a deal, then steps out of the way */
async function tell(lesson, text, button = 'OK') {
  await lesson.say(text, { buttons: [[button, true]] });
  lesson.coach.hideBubble();
}

/** A question until it's answered right; then the bubble goes, so the answer doesn't linger while the table gets ready */
async function quiz(lesson, ...args) {
  await lesson.quiz(...args);
  lesson.coach.hideBubble();
}

/** The lesson's table: a fresh controller in lesson mode */
function start(lesson, kind = 'bridge') {
  const game = new BridgeGame(lesson.app, { mode: 'lesson', kind, seed: `lesson-${lesson.def.id}`, rules: { scoring: 'chicago', honours: true } });
  lesson.game = game;
  lesson.app.game = game;
  return game;
}

/** A robot's card: the first of `list` it may play now, or null (it chooses for itself) */
const prefer = (list) => (s) => {
  const ok = new Set(legal(s, controllerOf(s, s.turn)).map((m) => m.cards[0]));
  const c = list.find((x) => ok.has(x));
  return c === undefined ? null : { type: 'play', cards: [c] };
};

/**
 * Plays a lesson deal (its key in DEALS): the robots' calls (or preferred cards) scripted, the contract set if it starts in the play.
 * With an auction, your calls are the ones Pip wants (game.want), and `why(call, want)` is Pip's reason when you choose another.
 */
function deal(game, key, { why = null, prepare = null } = {}) {
  const d = DEALS[key];
  const { deck } = lessonDeck(key, d);
  game.script.robots = {};
  // A deal that starts in the play keeps the lesson's own want and vet; an auction brings its own
  if (d.auction) {
    const by = callsBySeat(d);
    for (const seat of [1, 2, 3]) game.script.robots[seat] = by[seat].map(call);
    game.want = (s) => {
      if (s.phase !== 'auction') return null;
      const c = by[0][s.auction.filter((a) => a.seat === 0).length];
      return c ? call(c) : null;
    };
    game.vet = (m, s) => {
      const want = game.want(s);
      if (m.type !== 'call' || !want || m.call === want.call) return null;
      return why?.(m.call, want.call, s) ?? `Try ${callText(want.call)} here.`;
    };
  }
  for (const [seat, list] of Object.entries(d.plays ?? {})) game.script.robots[seat] = Array(26).fill(prefer(cards(list)));
  return game.playDeal({
    deck, dealer: d.dealer,
    prepare: (s) => {
      if (d.contract) setContract(s, d.contract);
      prepare?.(s);
    }
  });
}

const won = (events) => events.find((e) => e.type === 'trick');
const contractSet = (events) => events.some((e) => e.type === 'contract');
const myCall = (s) => s.auction.filter((a) => a.seat === 0).length;

const MINI = [
  {
    id: 'tricks', title: 'Tricks and following suit', sub: 'Four cards make a trick; follow suit if you can',
    async run(lesson) {
      await lesson.say(['Welcome to bridge! I’m Pip.', 'Bridge is played by four players in two partnerships. You sit South, and your partner, North, sits opposite you. West and East are partners on the other side.']);
      await lesson.say(['All 52 cards are dealt, 13 each, and the game is all about tricks.', 'A trick is one card from each player, clockwise. The first card is the lead, and everyone else must follow suit: play a card of the same suit if they have one.', 'The highest card of the suit led wins the trick (aces are high), and whoever wins it leads to the next one.']);
      const game = start(lesson, 'mini');
      const wants = ['As', 'Ks', '5h', '5c'];
      game.want = (s) => play(wants[s.tricks.length] ?? '5c');
      game.vet = (m, s) => {
        const k = s.tricks.length;
        if (k === 0 && m.cards[0] !== card('As')) return 'Lead the A♠: the highest spade, so it’s sure to win.';
        if (k === 1 && m.cards[0] !== card('Ks')) return 'With the ace gone, your K♠ is the highest spade left: lead it.';
        if (k === 2 && m.cards[0] % 4 !== 2) return 'Lead a heart this time: let’s see someone else win a trick.';
        return null;
      };
      game.beforeHuman = async (s) => {
        const k = s.tricks.length;
        if (k === 0) {
          await lesson.say(['This time East and West won the right to choose the contract: East is the declarer, and West’s cards lie face up on the table. Those are dummy’s: more about dummy in lesson 3.', 'There are no trumps (notrumps), so the highest card of the suit led always wins.']);
          lesson.glow([card('As')]);
          await tell(lesson, 'You lead first. Tap your A♠ to lead it.');
          lesson.unglow();
        } else if (k === 1) await tell(lesson, 'You won, so you lead again. The A♠ is gone: now your K♠ is the top spade. Lead it.');
        else if (k === 2) await tell(lesson, 'Now lead a heart, and watch who wins.');
        else if (k === 3) await tell(lesson, ['East leads a diamond, and you have none.', 'When you can’t follow suit, you may play any card: that’s a discard. It can’t win the trick. Play one of your small clubs.']);
      };
      game.afterEvents = async (events, s) => {
        const t = won(events);
        if (!t) return;
        const k = s.tricks.length;
        if (k === 1) await tell(lesson, ['Your ace won! The four cards go face down in your side’s pile, at the top right. East-West’s tricks pile up at the top left.', 'Everyone followed suit with a spade: they had to.'], 'Next');
        else if (k === 3) await tell(lesson, `${t.winner === 3 ? 'East' : 'They'} won with the A♥: the highest heart. The winner leads next.`, 'Next');
        else if (k === 4) {
          await tell(lesson, 'East’s A♦ won: your discard couldn’t. Your partner and dummy followed with diamonds because they had some.', 'Next');
          throw new Step();
        }
      };
      await until(deal(game, 'tricks'));
      await quiz(lesson, 'Hearts are led. You hold the K♥ and the A♠. Which may you play?', ['Only the K♥', 'Either card'], 0, [null, 'You have a heart, so you must follow suit with it: the K♥.']);
      await quiz(lesson, 'With no trumps, the cards in a trick are: 9♦ led, then the K♣, the 10♦ and the A♠. Which wins?', ['The 10♦', 'The A♠', 'The K♣'], 0,
        [null, 'The A♠ isn’t a diamond: only cards of the suit led can win (with no trumps).', 'The K♣ isn’t a diamond: only cards of the suit led can win.']);
      await lesson.say('That’s the heart of bridge: follow suit, and the highest card of the suit led wins.');
    }
  },
  {
    id: 'trumps', title: 'Trumps', sub: 'A trump beats any card of the other suits',
    async run(lesson) {
      await lesson.say(['In most contracts one suit is trumps. A trump beats any card of the other suits, even an ace.', 'But you can only play a trump on another suit when you have none of the suit led: following suit always comes first.']);
      const game = start(lesson, 'mini');
      game.want = (s) => play(s.tricks.length === 0 ? 'Ah' : '4s');
      game.vet = (m, s) => {
        if (s.tricks.length === 0 && m.cards[0] !== card('Ah')) return 'Lead the A♥: it’s the highest heart.';
        if (s.tricks.length === 1 && m.cards[0] % 4 !== 3) return 'You could discard, but a trump wins this trick: play one of your spades.';
        return null;
      };
      game.beforeHuman = async (s) => {
        if (s.tricks.length === 0) {
          await lesson.say('East is declarer, and spades are trumps (see the contract at the top).');
          lesson.glow([card('Ah')]);
          await tell(lesson, 'You lead. The A♥ is the highest heart: lead it.');
          lesson.unglow();
        } else if (s.tricks.length === 1) {
          await tell(lesson, ['East leads the A♦. You have no diamonds… but you have trumps!', 'Play a spade: even your little trump beats the ace.']);
        }
      };
      game.afterEvents = async (events, s) => {
        const t = won(events);
        if (!t) return;
        if (s.tricks.length === 1) {
          const ruffed = t.winner === 3;
          await tell(lesson, ruffed ? ['Your ace lost! East had no hearts, so East could play a trump, the 9♠, and a trump beats any heart.', 'That’s called trumping, or ruffing.'] : 'Your ace held this time.', 'Next');
        } else {
          await tell(lesson, t.winner === 0 ? 'Your 4♠ beat the A♦: you trumped it.' : 'A higher trump won that one.', 'Next');
          throw new Step();
        }
      };
      await until(deal(game, 'trumps'));
      await quiz(lesson, 'Hearts are trumps. The A♣ is led, and a player with no clubs plays the 2♥. If nobody plays a higher heart, which wins?', ['The 2♥', 'The A♣'], 0, [null, 'The 2♥ is a trump: it beats any club, even the ace.']);
      await quiz(lesson, 'May you play a trump when you still hold a card of the suit led?', ['No: follow suit first', 'Yes, any time'], 0, [null, 'Following suit comes first. Only when you have none of the suit led may you trump.']);
      await lesson.say('In notrumps (NT) there are no trumps, and the highest card of the suit led always wins.');
    }
  },
  {
    id: 'dummy', title: 'Partners and dummy', sub: 'The declarer plays both hands',
    async run(lesson) {
      await lesson.say(['Partners win tricks together: a trick your partner wins counts for you too.', 'Each deal, one side plays the contract: a promise to take a number of tricks. One of them is the declarer; the declarer’s partner is dummy.', 'After the opening lead, dummy’s cards go face up on the table, and the declarer plays them as well as their own.']);
      await lesson.say('This time you’re the declarer, in 1NT: you need seven tricks. North is your dummy. West, on your left, leads first.');
      const game = start(lesson, 'mini');
      game.want = (s) => {
        if (s.tricks.length === 0) return play(s.turn === 2 ? 'Ah' : '3h');
        return play(s.turn === 2 ? '3d' : 'Ad');
      };
      game.vet = (m, s) => (s.tricks.length === 0 && s.turn === 2 && ![card('Ah'), card('Kh')].includes(m.cards[0]) ? 'Win the trick: tap dummy’s A♥ (or K♥), on the table.' : null);
      game.beforeHuman = async (s) => {
        const k = s.tricks.length;
        if (k === 0 && s.turn === 2) {
          lesson.glow([card('Ah'), card('Kh')]);
          await tell(lesson, ['West led the Q♥. Now it’s dummy’s turn, and you choose dummy’s card: tap it on the table.', 'Dummy has the A♥ and K♥: take the trick with one of them.']);
          lesson.unglow();
        } else if (k === 0) await tell(lesson, 'Now your own card, from your hand at the bottom: follow with a heart.');
        else if (k === 1 && s.turn === 2) await tell(lesson, ['Dummy won, and whoever wins a trick leads next. So now you lead from dummy: tap one of dummy’s cards.', 'A small diamond, toward your A K Q, is a good idea.']);
        else if (k === 1) await tell(lesson, s.trick[0].cards[0] % 4 === 1 ? 'Your hand’s turn: win the trick with a high diamond.' : 'Your hand’s turn: follow suit if you can.');
      };
      game.afterEvents = async (events, s) => {
        const t = won(events);
        if (!t) return;
        if (s.tricks.length === 2) {
          await tell(lesson, t.winner === 0 ? 'Your diamond won, so the next lead comes from your own hand.' : 'Notice who won: they lead next.', 'Next');
          throw new Step();
        }
      };
      await until(deal(game, 'dummy'));
      await quiz(lesson, 'Who chooses which card dummy plays?', ['The declarer', 'Dummy', 'The defenders'], 0, [null, 'Dummy takes no part in the play: the declarer chooses dummy’s cards.', 'The defenders play their own cards; the declarer plays dummy’s.']);
      await quiz(lesson, 'Dummy wins a trick. Where does the next lead come from?', ['Dummy (the declarer picks the card)', 'The declarer’s own hand'], 0, [null, 'The winner of a trick leads next: if dummy won, the lead is from dummy.']);
      await lesson.say('In these games you’re always declarer when your side wins the contract: if North should declare, you take North’s seat for the play.');
    }
  },
  {
    id: 'points', title: 'Counting points and who declares', sub: 'Ace 4, king 3, queen 2, jack 1',
    async run(lesson) {
      await lesson.say(['MiniBridge is bridge without the bidding: a great way to start.', 'First, count your high-card points: ace 4, king 3, queen 2, jack 1. There are 40 in the pack, so 10 is an average hand.']);
      await quiz(lesson, 'How many points in ♠A K 7 ♥Q J 4?', ['10', '7', '13'], 0, [null, 'Ace 4 and king 3 make 7, and the queen and jack add 3 more.', 'Count again: ace 4, king 3, queen 2, jack 1.']);
      await lesson.say('Right: the ace, king, queen and jack make 10, and the small cards count nothing. Now a deal.');
      const game = start(lesson, 'mini');
      game.want = (s) => ({ type: 'announce', points: hcp(s.hands[0]) });
      game.beforeHuman = async () => {
        await tell(lesson, ['Starting with the dealer, West, each player says how many points they hold.', 'Count yours and say it: the button shows the total.']);
      };
      game.afterEvents = async (events, s) => {
        const e = events.find((x) => x.type === 'declarer');
        if (!e) return;
        await tell(lesson, [`North-South have ${e.ns} points and East-West ${e.ew}. The side with more declares.`, `Of the two partners, the one with more points is declarer: that’s you, with ${s.announced[0]}. North, with ${s.announced[2]}, is dummy, and dummy’s cards go face up for everyone to see.`], 'Next');
        throw new Step();
      };
      await until(deal(game, 'points'));
      await quiz(lesson, 'North-South have 23 points and East-West 17. North has 12 and South 11. Who declares?', ['North', 'South', 'East or West'], 0, [null, 'The partner with more points declares: North, with 12.', 'North-South have more points, so one of them declares.']);
      await quiz(lesson, 'Both sides have 20 points. What happens?', ['The cards are dealt again', 'The dealer declares'], 0, [null, 'With 20 each, nobody has the edge: it’s a new deal.']);
      await lesson.say('Next: as declarer, you choose the contract.');
    }
  },
  {
    id: 'choose', title: 'Choosing the contract', sub: 'Trumps or notrumps; game or a part score',
    async run(lesson) {
      await lesson.say(['As declarer you choose the contract after seeing dummy: first the trumps, then game or a part score.', 'Trumps: a suit where you and dummy hold eight or more cards together (a fit). Hearts and spades score more. With no fit, choose notrumps.']);
      await lesson.say(['Game needs about 25 points between you: nine tricks in notrumps, ten in hearts or spades, eleven in clubs or diamonds. It scores 300 more.', 'With fewer points, a part score: seven tricks, for 50 more.']);
      const game = start(lesson, 'mini');
      game.want = () => ({ type: 'contract', strain: 2, game: true });
      game.vet = (m) => {
        if (m.strain !== 2) return 'You and dummy have nine hearts: a fine trump suit. Choose hearts (♥).';
        if (!m.game) return '25 points together is enough for game: choose Game, 4♥.';
        return null;
      };
      game.beforeHuman = async () => {
        await tell(lesson, ['You have 15 points and dummy has 10: 25 together.', 'Count your hearts: five in your hand and four in dummy. Choose the trumps, then game or a part score.']);
      };
      game.afterEvents = async (events) => {
        if (!contractSet(events)) return;
        await tell(lesson, '4♥: you need ten tricks. Make them and you score 300 for game, plus 30 a trick over six.', 'Next');
        throw new Step();
      };
      await until(deal(game, 'choose', {
        prepare: (s) => {
          s.announced = s.hands.map((x) => hcp(x));
          s.declarer = 0;
          s.dummy = 2;
          s.dummyShown = true;
          s.phase = 'choose';
          s.turn = 0;
        }
      }));
      await quiz(lesson, 'You and dummy have 22 points, seven spades and seven hearts. Which contract?', ['A part score in notrumps', 'Game in spades', 'Game in notrumps'], 0,
        [null, 'Seven cards isn’t a fit (eight is), and 22 points is short of game.', '22 points is short of the 25 for game.']);
      await quiz(lesson, 'You and dummy have 26 points and eight spades. Which contract?', ['4♠: game in spades', 'A part score in spades', '3NT'], 0,
        [null, 'With 26 points, go for game: it scores 300 more.', 'You have an eight-card spade fit: spades make better trumps than notrumps.']);
    }
  },
  {
    id: 'declarer', title: 'Declarer play', sub: 'Count winners, draw trumps, finesse',
    async run(lesson) {
      await lesson.say(['You’re declarer in 4♠: you need ten of the thirteen tricks.', 'Good declarers make a plan before playing to the first trick. Three tools: count your winners, draw trumps, and finesse.']);
      const game = start(lesson, 'mini');
      game.want = (s) => {
        const k = s.tricks.length;
        if (k === 0) return play(s.turn === 2 ? 'Ac' : '4c');
        if (k === 1) return play(s.turn === 2 ? '3s' : 'As');
        if (k === 2) return play(s.turn === 2 ? '6s' : 'Ks');
        if (k === 3) return play(s.turn === 2 ? '7s' : 'Qs');
        if (k === 4) return play(s.turn === 2 ? 'Qh' : '2h');
        return null;
      };
      game.vet = (m, s) => {
        const k = s.tricks.length, c = m.cards[0];
        if (k === 0 && s.turn === 2 && c !== card('Ac')) return 'Take the trick: tap dummy’s A♣.';
        if ((k === 1 || k === 2 || k === 3) && !s.trick.length && c % 4 !== 3) return 'Draw trumps first: lead spades until the defenders have none left.';
        if (k === 4 && !s.trick.length && c % 4 !== 2) return 'Lead a small heart, toward dummy’s A-Q.';
        if (k === 4 && s.turn === 2 && c === card('Ah')) return 'The ace wins this trick, but then the K♥ beats your queen later. Try the queen: the finesse.';
        if (k === 4 && s.turn === 2 && c !== card('Qh')) return 'Play the queen: if West has the king, the queen wins.';
        return null;
      };
      game.beforeHuman = async (s) => {
        const k = s.tricks.length;
        if (k === 0 && s.turn === 2) {
          await quiz(lesson, 'West led the K♣. First, count your top tricks: winners you can take straight away. How many?', ['8', '6', '10'], 0,
            [null, 'Count again: four top spades (A K Q J), the A♥, the A♦ and K♦, and dummy’s A♣.', 'Ten is what you need, not what you have on top: four spades, one heart, two diamonds and a club.']);
          await lesson.say('Eight on top, and you need ten. Your fifth spade will be a trick once the defenders’ spades are gone, and a finesse in hearts can make one more.');
          await tell(lesson, 'Win the K♣ with dummy’s A♣: tap it.');
        } else if (k === 1 && s.turn === 2) {
          await tell(lesson, ['Now draw trumps: lead spades until the defenders have none, so they can’t trump your winners.', 'You and dummy have eight spades, so they have five. Lead a spade from dummy.']);
        } else if (k === 2 && !s.trick.length) await tell(lesson, 'Two of their five spades have gone. Lead another.');
        else if (k === 3 && !s.trick.length) await tell(lesson, 'Four have gone: one spade is still out. Lead another.');
        else if (k === 4 && !s.trick.length) {
          lesson.glow([card('Ah'), card('Qh')]);
          await tell(lesson, ['Trumps are drawn: stop leading them, your last spades are winners for later.', 'Now the finesse. Dummy has the A♥ and Q♥, and the K♥ is missing. Lead a small heart toward dummy. If West has the king, the queen can win.']);
          lesson.unglow();
        } else if (k === 4 && s.turn === 2) await tell(lesson, 'West played low. Now play dummy’s Q♥: if West has the K♥, it’s too late for it to beat the queen.');
      };
      game.afterEvents = async (events, s) => {
        const t = won(events);
        if (!t) return;
        if (s.tricks.length === 4 && t.plays.some((p) => p.seat === 1 && p.cards[0] % 4 !== 3)) await tell(lesson, 'West had no spade left: they showed out.', 'Next');
        if (s.tricks.length === 5) {
          await tell(lesson, t.winner === 2 ? ['The finesse worked: West had the king. With the fifth spade, that makes ten tricks.', 'Cash your winners and the contract is home.'] : 'This time the finesse lost, but it was the best chance.', 'Next');
          throw new Step();
        }
      };
      await until(deal(game, 'declarer'));
      await quiz(lesson, 'You lead toward dummy’s A-Q and play the queen. Who must hold the king for the queen to win?', ['West, who plays before dummy', 'East, who plays after dummy'], 0,
        [null, 'If East has the king, East plays after dummy’s queen and beats it. The finesse needs the king in front of the A-Q: with West.']);
    }
  },
  {
    id: 'lead', title: 'Defence: the opening lead', sub: 'Top of a sequence, partner’s suit, fourth best',
    async run(lesson) {
      await lesson.say(['When the other side declares, you and your partner defend: you try to take enough tricks to beat the contract.', 'The first card, the opening lead, comes from the player on the declarer’s left, before dummy goes down.']);
      const game = start(lesson, 'mini');
      game.want = () => play('Ks');
      game.vet = (m, s) => {
        if (s.tricks.length || m.cards[0] === card('Ks')) return null;
        return m.cards[0] % 4 === 3 ? 'With K-Q-J-10, lead the top of the sequence, the K♠: it drives out the ace and keeps your queen, jack and ten.' : 'Lead your long suit, spades: five of them, headed by K-Q-J-10.';
      };
      game.beforeHuman = async (s) => {
        if (s.tricks.length) return;
        lesson.glow([card('Ks')]);
        await tell(lesson, ['East is declarer in 3NT and needs nine tricks. You lead.', 'Against notrumps, lead your longest suit: once its top cards are gone, its small cards win tricks. With touching honours like K-Q-J, lead the top one: the K♠.']);
        lesson.unglow();
      };
      game.afterEvents = async (events) => {
        const t = won(events);
        if (!t) return;
        await tell(lesson, t.winner === 0 ? 'Your king held! Keep leading spades when you can.' : 'Declarer had to win it. Your Q-J-10 are now all winners: when you get the lead back, you can cash them.', 'Next');
        throw new Step();
      };
      await until(deal(game, 'lead'));
      await quiz(lesson, 'Against a trump contract you hold ♥A K 7 3. Which heart do you lead?', ['The A♥ (ace from ace-king)', 'The 3♥'], 0, [null, 'Against trumps, take your ace and king before declarer can trump them: lead the ace.']);
      await quiz(lesson, 'Against notrumps you hold ♣Q 9 7 4 2 and nothing better. Which club?', ['The 4♣, fourth from the top', 'The Q♣'], 0, [null, 'With no sequence, lead the fourth card from the top: the 4♣. Keep the queen for later.']);
      await quiz(lesson, 'Your partner has bid (or shown) hearts. What do you usually lead?', ['A heart: partner’s suit', 'Your shortest suit'], 0, [null, 'Partner’s suit is usually best: it’s where your side’s strength is.']);
    }
  }
];

const BRIDGE = [
  {
    id: 'open', title: 'Opening the bidding', sub: '12 points to open; five-card majors; 1NT is 15-17',
    async run(lesson) {
      await lesson.say(['In bridge the contract is bid in an auction. Each call is a bid, Pass, or Double.', 'A bid is a number, 1 to 7, of tricks over six, and a strain: ♣ ♦ ♥ ♠ or NT. 2♠ promises eight tricks with spades as trumps.', 'Each bid must outrank the last: a higher number, or the same number in a higher strain. Three passes in a row end the auction, and the last bid is the contract.']);
      await lesson.say(['The first bid is the opening. In Robot Standard (the robots’ system), open with 12 or more points:', '1♥ or 1♠ with five or more cards in the suit; 1NT with 15-17 points and a balanced hand; otherwise your longer minor, 1♣ or 1♦.']);
      const game = start(lesson);
      game.beforeHuman = async (s) => {
        if (myCall(s) === 0) await tell(lesson, ['You’re the dealer, so you call first. You have 14 points and five spades.', 'Tap 1 in the bidding box, then ♠.']);
        else await tell(lesson, ['Partner raised to 2♠: three or more spades and 6-10 points. Tap a call in the auction to see what it means.', 'With your 14, the most you can have together is 24: short of the 25 for game. Pass.']);
      };
      game.afterEvents = async (events, s) => {
        if (!contractSet(events)) return;
        await tell(lesson, `Three passes end it: the contract is ${callText('2S')}, and you’re declarer, because you named spades first.`, 'Next');
        throw new Step();
      };
      await until(deal(game, 'open', {
        why: (c, want) => {
          if (want === '1S') {
            if (c === 'P') return 'With 12 or more points, open the bidding.';
            if (c === '1N') return '1NT shows 15-17 points and a balanced hand: you have 14 and five spades.';
            return 'Open your five-card major at the one level: 1♠.';
          }
          return 'Partner has at most 10: 14 + 10 = 24, short of the 25 for game. Pass.';
        }
      }));
      await quiz(lesson, 'You have 16 points and a balanced hand (4-3-3-3). You open…', ['1NT', '1♣', 'Pass'], 0, [null, 'With 15-17 and a balanced hand, 1NT says it all in one bid.', 'With 16 points, open!']);
      await quiz(lesson, 'You have 10 points and four spades. You…', ['Pass', 'Open 1♠'], 0, [null, 'Opening needs 12 points, and 1♠ promises five spades.']);
    }
  },
  {
    id: 'respond', title: 'Responding', sub: '6 points to answer; show a new suit or raise',
    async run(lesson) {
      await lesson.say(['When partner opens, you respond. With 6 or more points, keep the bidding going: partner may have up to 21.', 'A new suit at the one level shows four or more cards and 6 or more points, and partner must bid again. With support for partner’s suit, raise it.']);
      const game = start(lesson);
      game.beforeHuman = async (s) => {
        if (myCall(s) === 0) await tell(lesson, ['Partner opened 1♥: 12-21 points and five or more hearts. You have 10 points and four spades.', 'Show them: bid 1♠.']);
        else await tell(lesson, ['Partner raised to 2♠: four spades and a minimum, 12-15. Together you have 22 to 25: maybe enough for game.', 'Invite with 3♠: partner goes on to game with the top of the range.']);
      };
      game.afterEvents = async (events) => {
        if (!contractSet(events)) return;
        await tell(lesson, 'North, with a minimum, passed: the contract is 3♠, and you’re declarer.', 'Next');
        throw new Step();
      };
      await until(deal(game, 'respond', {
        why: (c, want) => {
          if (want === '1S') {
            if (c === 'P') return 'With 6 or more points, respond: partner might have enough for game.';
            if (c === '2H') return 'You have only two hearts: show your spades first.';
            if (c === '1N') return '1NT would deny four spades: bid 1♠.';
            return 'Show your four spades at the one level: 1♠.';
          }
          if (c === 'P') return 'You might have 25 together: invite with 3♠.';
          if (c === '4S') return 'Partner has 12-15: game needs the top of that. Invite with 3♠ and let partner decide.';
          return 'You’ve found a spade fit: invite game with 3♠.';
        }
      }));
      await quiz(lesson, 'Partner opens 1♦. You have 4 points.', ['Pass', '1♥'], 0, [null, 'With fewer than 6 points, pass.']);
      await quiz(lesson, 'Partner opens 1♥. You have 8 points and three hearts.', ['2♥', '1NT', 'Pass'], 0, [null, 'With three-card support, raise: 2♥ shows support and 6-10 points.', 'With 8 points, respond.']);
    }
  },
  {
    id: 'fit', title: 'Finding a fit', sub: 'Eight cards together make good trumps',
    async run(lesson) {
      await lesson.say(['The best trump suit is one where you and partner hold eight or more cards between you: a fit.', 'The bidding is a conversation to find one: each new suit says “I have four or more here”.']);
      const game = start(lesson);
      game.beforeHuman = async (s) => {
        const k = myCall(s);
        if (k === 0) await tell(lesson, 'You’re the dealer, with 13 points. No five-card major, so open your longer minor: 1♦.');
        else if (k === 1) await tell(lesson, ['Partner responded 1♥: four or more hearts. You have four too: that’s eight together, a fit!', 'Raise to 2♥.']);
        else await tell(lesson, 'Partner bid game, 4♥. Pass.');
      };
      game.afterEvents = async (events) => {
        if (!contractSet(events)) return;
        await tell(lesson, '4♥ by North, who named hearts first. In these games you take North’s seat and play it.', 'Next');
        throw new Step();
      };
      await until(deal(game, 'fit', {
        why: (c, want) => {
          if (want === '1D') return c === 'P' ? 'With 13 points, open.' : c === '1H' ? '1♥ promises five hearts; you have four. Open 1♦.' : 'Open your longer minor: 1♦.';
          if (want === '2H') return c === '2D' ? 'You could show your diamonds again, but you’ve found a heart fit: raise to 2♥.' : 'With four hearts, support partner: 2♥.';
          return 'Partner has chosen the contract: pass.';
        }
      }));
      await quiz(lesson, 'Partner opened 1♠ (five or more). You hold ♠K 7 3. How many spades together?', ['At least eight', 'Exactly six'], 0, [null, 'Partner has five or more and you have three: eight or more. A fit!']);
    }
  },
  {
    id: 'game', title: 'Game and slam', sub: '25 points for game, 33 for a small slam',
    async run(lesson) {
      await lesson.say(['Bid and make a game and you score a big bonus: 300, or 500 when vulnerable.', 'The games: 3NT (nine tricks), 4♥ or 4♠ (ten), 5♣ or 5♦ (eleven).', 'As a guide: about 25 points together for game, 33 for a small slam (twelve tricks), 37 for a grand slam (all thirteen).']);
      await quiz(lesson, 'Which of these is a game?', ['4♥', '3♥', '4♦'], 0, [null, '3♥ is nine tricks: a part score. 4♥ is game.', 'In diamonds, game is 5♦: eleven tricks.']);
      await lesson.say('Right. Now a deal where you hold a big hand.');
      const game = start(lesson);
      game.beforeHuman = async () => {
        await tell(lesson, ['Partner opened 1NT: 15-17 points, balanced. You have 18, balanced too.', 'Together that’s 33 to 35: enough for a small slam. Bid 6NT.']);
      };
      game.afterEvents = async (events) => {
        if (!contractSet(events)) return;
        await tell(lesson, ['6NT: twelve tricks, for a slam bonus of 500 (750 vulnerable) on top of the game bonus.', 'North named notrumps first, so North declares: in these games you take North’s seat.'], 'Next');
        throw new Step();
      };
      await until(deal(game, 'game', {
        why: (c) => {
          if (c === '3N') return '3NT is game, but 33 or more together is slam country: 6NT.';
          if (c === '4N') return '4NT would invite a slam; you know you have 33 at least: bid 6NT.';
          if (c === '7N') return 'A grand slam needs about 37: you could be missing an ace. 6NT.';
          if (c === 'P') return 'Pass would leave you in 1NT with a slam on!';
          return 'With 33 or more together and both hands balanced, bid 6NT.';
        }
      }));
      await quiz(lesson, 'Partner opens 1NT (15-17). You have 9 points, balanced: together 24 to 26. What do you bid?', ['2NT: invite game', '3NT', 'Pass'], 0,
        [null, 'You might have only 24: invite with 2NT, and partner bids 3NT with a maximum.', 'You might have 26: invite with 2NT.']);
    }
  },
  {
    id: 'conventions', title: 'Stayman and transfers', sub: 'Answers to 1NT that find a major fit',
    async run(lesson) {
      await lesson.say(['After partner opens 1NT, two conventions help find a fit in hearts or spades. A convention is a bid with a special meaning.', 'Transfers: 2♦ says “I have five or more hearts”, 2♥ says “five or more spades”, and partner bids that suit. Stayman: 2♣ asks partner for a four-card major.']);
      const game = start(lesson);
      game.beforeHuman = async (s) => {
        if (myCall(s) === 0) await tell(lesson, ['Partner opened 1NT. You have five hearts but only 3 points: 1NT will be hard to make, while 2♥ played by partner is a better bet.', 'Bid 2♦, a transfer: “I have five hearts, please bid 2♥”.']);
        else await tell(lesson, 'Partner bid 2♥ as asked. You have nothing more to say: pass.');
      };
      game.afterEvents = async (events) => {
        if (!contractSet(events)) return;
        await tell(lesson, '2♥ by North: the transfer makes the strong hand declarer, so its cards stay hidden and the opening lead comes up to it.', 'Next');
        throw new Step();
      };
      await until(deal(game, 'transfer', {
        why: (c, want) => {
          if (want === '2D') {
            if (c === 'P') return 'Pass leaves partner in 1NT. With five hearts, transfer: 2♦.';
            if (c === '2H') return 'Over 1NT, 2♥ is the transfer to spades! For hearts, bid the suit below: 2♦.';
            return 'Bid 2♦: the transfer to hearts.';
          }
          return 'With 3 points, stop here: pass.';
        }
      }));
      await lesson.say('Another deal.');
      game.afterEvents = async (events) => {
        if (!contractSet(events)) return;
        await tell(lesson, '4♠ by North, who named spades first: Stayman found the eight-card fit.', 'Next');
        throw new Step();
      };
      game.beforeHuman = async (s) => {
        if (myCall(s) === 0) await tell(lesson, ['Partner opened 1NT again. You have 10 points, enough for game, and four spades.', 'Bid 2♣, Stayman: it asks “do you have four hearts or four spades?”']);
        else await tell(lesson, 'Partner answered 2♠: four spades. That’s eight together, and you have enough for game: bid 4♠.');
      };
      await until(deal(game, 'stayman', {
        why: (c, want) => {
          if (want === '2C') {
            if (c === '3N') return '3NT may be fine, but with four spades ask first: partner may have four too. Bid 2♣.';
            if (c === '2H') return 'Over 1NT, 2♥ is a transfer showing five spades. With four, ask with 2♣.';
            return 'Ask with 2♣ (Stayman): partner may have four spades.';
          }
          if (c === '3N') return 'You’ve found a spade fit: play in 4♠.';
          if (c === '3S') return 'You have enough for game yourself: bid 4♠.';
          return 'Spades it is, and game: 4♠.';
        }
      }));
      await quiz(lesson, 'Partner opens 1NT. You have five spades and 2 points. You bid…', ['2♥, a transfer to spades', '2♠', 'Pass'], 0,
        [null, '2♠ isn’t used that way here: transfer with 2♥, the suit below spades.', 'Spades will play better than 1NT: transfer with 2♥.']);
    }
  },
  {
    id: 'compete', title: 'Competing', sub: 'Overcalls and takeout doubles',
    async run(lesson) {
      await lesson.say(['When the other side opens, you can still compete.', 'An overcall (a bid after they open) shows a good suit of five or more and 8-16 points.', 'A takeout double shows an opening hand, short in their suit, with support for the others: it asks partner to choose the suit.']);
      const game = start(lesson);
      game.beforeHuman = async (s) => {
        if (myCall(s) === 0) await tell(lesson, ['East opened 1♦. You have 12 points and five good spades.', 'Overcall 1♠.']);
        else await tell(lesson, 'Partner raised to 2♠: three spades and 7-10 points. With your 12 that’s not enough for game: pass.');
      };
      game.afterEvents = async (events) => {
        if (!contractSet(events)) return;
        await tell(lesson, '2♠ by you: your side pushed the opponents out of their diamonds.', 'Next');
        throw new Step();
      };
      await until(deal(game, 'compete', {
        why: (c, want) => {
          if (want === '1S') {
            if (c === 'X') return 'A takeout double asks partner to choose a suit, and needs support for all of them. You have a good spade suit: overcall 1♠.';
            if (c === 'P') return 'With 12 points and a good five-card suit, get in: overcall 1♠.';
            if (c === '1N') return '1NT over their opening shows 15-18 with their suit stopped: you have 12. Overcall 1♠.';
            if (c === '2S') return 'A jump to 2♠ shows a weak hand with six spades. 1♠ is right.';
            return 'Overcall your good spades: 1♠.';
          }
          return 'Partner has at most 10: no game. Pass.';
        }
      }));
      await quiz(lesson, 'East opens 1♥. You have ♠K J 7 3 ♥4 ♦A Q 8 2 ♣K 10 6 5: 13 points, one heart. Your call?', ['Double (takeout)', '1♠', 'Pass'], 0,
        [null, '1♠ would promise five spades. With support for every other suit, double.', 'With an opening hand, compete: double for takeout.']);
    }
  },
  {
    id: 'scoring', title: 'Chicago scoring and vulnerability', sub: 'Games, part scores and the four-deal match',
    async run(lesson) {
      await lesson.say(['A Chicago is a match of four deals. Each deal, one side may be vulnerable: deal 1 nobody, deals 2 and 3 the dealer’s side, deal 4 both.', 'Being vulnerable raises the bonuses for game and slam, and the penalties for going down.']);
      const game = start(lesson);
      game.match.played = 2;
      game.want = (s) => (s.tricks.length === 0 ? null : { type: 'claim', tricks: 13 - s.tricks.length });
      game.vet = (m, s) => (s.tricks.length && m.type !== 'claim' ? 'You could play on, but every card you hold is a winner: tap Claim.' : null);
      game.beforeHuman = async (s) => {
        if (s.tricks.length === 0 && s.turn === 2) await tell(lesson, ['Deal 3: you dealt, and North-South are vulnerable. You’re declarer in 4♠, with a dream hand.', 'Dummy’s turn: play any of dummy’s cards.']);
        else if (s.tricks.length === 0) await tell(lesson, 'Now win the trick from your hand.');
        else await tell(lesson, 'Every card you hold is a winner: no need to play them out. Tap Claim to take the rest.');
      };
      const s = await deal(game, 'scoring');
      lesson.check();
      await lesson.say(['You took all thirteen tricks in 4♠. Here’s the score:', 'Each trick bid and made over six scores 30 in spades: 4 × 30 = 120. That’s 100 or more, so it’s a game: 500 more, vulnerable (300 not).', 'The three overtricks score 30 each, and the five top trumps in one hand score 150 for honours.']);
      const row = game.scoreDeal(s);
      await game.showDealResult(s, row);
      lesson.check();
      await quiz(lesson, 'Not vulnerable, you make 4♥ exactly. You score…', ['420: 120 for the tricks and 300 for game', '120', '620'], 0,
        [null, '120 for the tricks is right, and 4♥ is a game: add 300.', '620 would be vulnerable (500 for game).']);
      await quiz(lesson, 'Vulnerable, you go two down in 3NT (not doubled). The defenders score…', ['200', '100', '500'], 0,
        [null, 'Vulnerable undertricks are 100 each: two down is 200.', 'Undoubled, it’s 100 a trick vulnerable: 200.']);
      await quiz(lesson, 'You make 2♠ (60) on deal 1, then 2♥ (60) on deal 2. What happens?', ['They add up to a game', 'Nothing special'], 0,
        [null, 'In a Chicago, part scores carry forward: 60 + 60 makes 100 or more, so you score the game bonus.']);
    }
  }
];

export const LESSONS = {
  groups: [
    { title: 'MiniBridge', list: MINI },
    { title: 'Bridge', list: BRIDGE }
  ]
};
