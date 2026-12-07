// The robots' card play on Easy and Normal (and Hard's before the double-dummy search takes over): the rules of thumb a club player
// uses, each with the words Pip says for it. Declarer counts winners, draws trumps, cashes, finesses and sets up long suits; defenders
// lead partner's suit, top of a sequence or fourth best, return partner's suit, lead through strength and up to weakness; everyone plays
// second hand low, third hand high (the lowest of equal cards), covers an honour with an honour, wins as cheaply as possible in fourth
// seat, ruffs when partner isn't winning and discards from the suit that matters least.
// Memory: an Easy robot forgets some cards played (so it can miscount masters); mistakes: now and then the other end of the suit.
// Pure: runs in the worker, the page and Node.

import { rankOf, suitOf, cardText, SUIT_NAMES } from '@card/shared/cards/ids.js';
import { sideOf, partnerOf, lhoOf, rhoOf, isBid, strainOf, NT } from '../rules/auction.js';
import { infer } from './system.js';

const S = suitOf, R = rankOf;
const byRankUp = (a, b) => R(a) - R(b);
const lowest = (cards) => cards.slice().sort(byRankUp)[0];
const highest = (cards) => cards.slice().sort(byRankUp).pop();
const inSuit = (cards, s) => cards.filter((c) => S(c) === s);
const HONOUR = 9; // jack and up

/** Every card played so far, as [{ seat, card, trick }] */
export function playedList(v) {
  const out = [];
  v.tricks.forEach((t, k) => t.plays.forEach((p) => out.push({ seat: p.seat, card: p.cards[0], trick: k, led: t.plays[0].cards[0] })));
  const led = v.trick[0]?.cards[0];
  for (const p of v.trick) out.push({ seat: p.seat, card: p.cards[0], trick: v.tricks.length, led });
  return out;
}

/** Seats known to be void in a suit (they didn't follow): voids[seat] = Set of suits */
export function knownVoids(v) {
  const voids = [new Set(), new Set(), new Set(), new Set()];
  for (const p of playedList(v)) if (S(p.card) !== S(p.led)) voids[p.seat].add(S(p.led));
  return voids;
}

/** A cheap deterministic hash for "does this robot remember that card?" */
function hash32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
}

/** What the robot to play knows: its cards, its partner's (if it can see them), the cards it hasn't seen, the trick so far */
export function knowledge(v, { level, seed = '' } = {}) {
  const me = v.turn;
  const declSide = v.declarer >= 0 && sideOf(me) === sideOf(v.declarer);
  const hand = me === v.seat ? v.hand : v.dummyHand ?? [];
  const partner = partnerOf(me);
  // Declarer sees both hands; a defender sees dummy (an opponent's hand)
  const partnerHand = declSide ? (me === v.declarer ? v.dummyHand ?? [] : v.hand) : null;
  const dummyHand = v.dummyHand && v.dummy !== me ? (v.seat === v.dummy ? v.hand : v.dummyHand) : null;
  const trump = v.contract && v.contract.strain !== NT ? v.contract.strain : -1;
  const memory = level?.memory ?? 1;
  const played = playedList(v);
  const current = new Set(v.trick.map((p) => p.cards[0]));
  const remembered = new Set(played.filter((p) => current.has(p.card) || p.trick === v.tricks.length - 1 || memory >= 1 || hash32(`${seed}|${p.card}`) < memory).map((p) => p.card));
  const visible = new Set([...v.hand, ...(v.dummyHand ?? [])]);
  // Cards I can't account for: in the hidden hands (or played and forgotten)
  const unseen = [];
  for (let c = 0; c < 52; c++) if (!visible.has(c) && !remembered.has(c)) unseen.push(c);
  const unseenSet = new Set(unseen);
  const voids = knownVoids(v);
  const led = v.trick.length ? S(v.trick[0].cards[0]) : -1;
  const legal = led >= 0 && hand.some((c) => S(c) === led) ? inSuit(hand, led) : hand.slice();
  const k = {
    v, me, partner, declSide, hand, partnerHand, dummyHand, trump, unseen, unseenSet, voids, led, legal,
    level, played, remembered,
    lho: lhoOf(me), rho: rhoOf(me),
    dummyIsLho: v.dummy === lhoOf(me), dummyIsRho: v.dummy === rhoOf(me),
    needed: v.contract ? v.contract.level + 6 : 7,
    ourTricks: declSide ? v.won[v.declarer] + v.won[v.dummy] : v.won[(v.declarer + 1) & 3] + v.won[(v.declarer + 3) & 3],
    left: 13 - v.tricks.length
  };
  k.toDefeat = 14 - k.needed; // tricks the defenders need
  return k;
}

/** Does card a beat card b in a trick where `led` was led? */
export function beats(a, b, led, trump) {
  const sa = S(a), sb = S(b);
  if (sa === sb) return R(a) > R(b);
  if (sa === trump) return true;
  if (sb === trump) return false;
  return false;
}

/** The winning play so far: { seat, card } */
export function trickWinner(trick, trump) {
  if (!trick.length) return null;
  const led = S(trick[0].cards[0]);
  let w = { seat: trick[0].seat, card: trick[0].cards[0] };
  for (const p of trick.slice(1)) if (beats(p.cards[0], w.card, led, trump)) w = { seat: p.seat, card: p.cards[0] };
  return w;
}

/** Unseen cards above c in its suit */
const higherOut = (k, c) => k.unseen.filter((x) => S(x) === S(c) && R(x) > R(c)).length;
/** A master: nothing unseen beats it in its suit */
const isMaster = (k, c) => higherOut(k, c) === 0;
/** Unseen cards in suit s (defenders' trumps for declarer) */
const outIn = (k, s) => k.unseen.filter((x) => S(x) === s).length;

/** The lowest card in `cards` (same suit) that's as good as the highest: no unseen card between them */
function lowestOfTop(k, cards) {
  const sorted = cards.slice().sort((a, b) => R(b) - R(a));
  let pick = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const hi = sorted[i - 1], lo = sorted[i];
    if (k.unseen.some((x) => S(x) === S(lo) && R(x) > R(lo) && R(x) < R(hi))) break;
    pick = lo;
  }
  return pick;
}

/** The top of a sequence of honours (KQ, QJ, JT…) in a suit, or null */
function sequenceTop(cards) {
  const r = cards.map(R).sort((a, b) => b - a);
  for (let i = 0; i + 1 < r.length; i++) if (r[i] >= HONOUR - 1 && r[i] - r[i + 1] === 1 && r[i] >= 9) return cards.find((c) => R(c) === r[i]);
  return null;
}

/** Fourth best (or lowest from three or fewer) */
function fourthBest(cards) {
  const d = cards.slice().sort((a, b) => R(b) - R(a));
  return d.length >= 4 ? d[3] : d[d.length - 1];
}

// --- the choice ---

/** The robot's card: { card, reason } */
export function chooseCard(v, ctx = {}) {
  const k = knowledge(v, ctx);
  if (!k.legal.length) return null;
  let out;
  if (k.legal.length === 1) out = { card: k.legal[0], reason: k.led >= 0 && S(k.legal[0]) === k.led ? 'The only card that follows suit.' : 'Your last card.' };
  else if (!v.trick.length) {
    if (k.declSide) out = declarerLead(k);
    else if (!v.tricks.length) out = openingLead(k);
    else out = defenderLead(k);
  } else out = follow(k);
  if (!out || !k.legal.includes(out.card)) out = { card: lowest(k.legal), reason: 'A low card.' };
  // A slip: the other end of the suit
  const rng = ctx.rng;
  if (rng && (ctx.level?.mistakes ?? 0) > 0 && rng() / 4294967296 < ctx.level.mistakes * 0.6) {
    const same = k.legal.filter((c) => S(c) === S(out.card) && c !== out.card);
    if (same.length) {
      const flip = R(out.card) <= R(lowest(same)) ? highest(same) : lowest(same);
      out = { card: flip, reason: out.reason, slip: true };
    }
  }
  return out;
}

// --- declarer ---

/** Top tricks the declaring side can cash in suit s from the two hands (masters, limited by the longer hand) */
function topTricks(k, s) {
  const mine = inSuit(k.hand, s), his = inSuit(k.partnerHand ?? [], s);
  const ours = [...mine, ...his].sort((a, b) => R(b) - R(a));
  // Masters counted from the top: stop at the first card an unseen card beats
  let n = 0;
  for (const c of ours) {
    if (k.unseen.some((x) => S(x) === s && R(x) > R(c))) break;
    n++;
  }
  return Math.min(n, Math.max(mine.length, his.length));
}

export function sureTricks(k) {
  let n = 0;
  for (let s = 0; s < 4; s++) n += topTricks(k, s);
  return n;
}

function declarerLead(k) {
  const { hand, trump } = k;
  const other = k.partnerHand ?? [];
  const need = k.needed - k.ourTricks;
  const sure = sureTricks(k);
  // 1. Draw trumps while the opponents have some and we have more
  if (trump >= 0) {
    const out = outIn(k, trump);
    const mine = inSuit(hand, trump), his = inSuit(other, trump);
    if (out > 0 && mine.length && mine.length + his.length > out) {
      const masters = [...mine, ...his].filter((c) => isMaster(k, c));
      const mm = mine.filter((c) => isMaster(k, c));
      if (mm.length) {
        // From the short hand first, to keep the long hand's trumps; cash the higher of equal masters from the short side
        const shortMine = mine.length <= his.length;
        return { card: shortMine ? highest(mm) : lowest(mm), reason: `Draw trumps: the opponents still have ${out} trump${out === 1 ? '' : 's'}, and this one is a winner.` };
      }
      if (masters.length || mine.length + his.length >= 8) {
        return { card: lowest(mine), reason: `Draw trumps: lead them until the opponents have none, so they can’t ruff your winners (${out} still out).` };
      }
    }
  }
  // 2. Enough sure tricks: cash them
  if (sure >= need) {
    const c = cashCard(k);
    if (c) return { card: c, reason: `Count your winners: you have ${sure} sure trick${sure === 1 ? '' : 's'} and need ${need}. Take them.` };
  }
  // 3. A finesse: lead toward a tenace in the other hand (A-Q, K-J with the ace gone)
  for (let s = 0; s < 4; s++) {
    if (s === trump && outIn(k, trump) === 0) continue;
    const mine = inSuit(hand, s), his = inSuit(other, s);
    if (!mine.length || his.length < 2) continue;
    const t = tenace(k, his);
    if (t && !mine.some((c) => R(c) > R(t.low))) {
      return { card: lowest(mine), reason: `A finesse: lead towards the ${cardText(t.low)} in the other hand. If the ${cardText(t.missing)} is on your left, it can’t win.` };
    }
  }
  // 4. Ruff a loser in the hand with fewer trumps
  if (trump >= 0) {
    for (let s = 0; s < 4; s++) {
      if (s === trump) continue;
      const mine = inSuit(hand, s), his = inSuit(other, s);
      if (mine.length && !his.length && inSuit(other, trump).length && !mine.some((c) => isMaster(k, c))) {
        return { card: lowest(mine), reason: `Ruff a loser: the other hand has no ${SUIT_NAMES[s]} but has trumps.` };
      }
    }
  }
  // 5. Set up a long suit: lead an honour from a sequence, or low towards honours
  let best = null, bestScore = -1;
  for (let s = 0; s < 4; s++) {
    const mine = inSuit(hand, s), his = inSuit(other, s);
    if (!mine.length) continue;
    const score = mine.length + his.length + [...mine, ...his].filter((c) => R(c) >= HONOUR).length * 0.7 - (s === trump ? 3 : 0);
    if (score > bestScore) { bestScore = score; best = s; }
  }
  if (best !== null) {
    const mine = inSuit(hand, best), his = inSuit(other, best);
    const top = sequenceTop(mine);
    if (top && !isMaster(k, top)) return { card: top, reason: `Set up your long ${SUIT_NAMES[best]}: lead the top of your sequence to force out their high card.` };
    const masters = mine.filter((c) => isMaster(k, c));
    if (masters.length && his.length <= mine.length) return { card: highest(masters), reason: `Cash your winner in ${SUIT_NAMES[best]}.` };
    return { card: lowest(mine), reason: `Set up your ${SUIT_NAMES[best]}: lead low towards the high cards.` };
  }
  return { card: lowest(hand), reason: 'A low card.' };
}

/** A master to cash, from the short side of the suit first (so the suit doesn't block) */
function cashCard(k) {
  const other = k.partnerHand ?? [];
  let best = null, score = -1;
  for (const c of k.hand) {
    if (!isMaster(k, c)) continue;
    const s = S(c);
    const mineLen = inSuit(k.hand, s).length, hisLen = inSuit(other, s).length;
    // Prefer the short side's masters, and suits where the other hand has winners to follow
    const sc = (mineLen <= hisLen ? 2 : 1) + (s === k.trump ? 0.5 : 0) + R(c) / 20;
    if (sc > score) { score = sc; best = c; }
  }
  return best;
}

/** A tenace in cards: { low, missing } where the card above `low` is unseen and the one above that is ours */
function tenace(k, cards) {
  const sorted = cards.slice().sort((a, b) => R(b) - R(a));
  for (let i = 0; i + 1 < sorted.length; i++) {
    const hi = sorted[i], lo = sorted[i + 1];
    if (!isMaster(k, hi)) return null;
    const between = k.unseen.filter((x) => S(x) === S(hi) && R(x) < R(hi) && R(x) > R(lo));
    if (between.length === 1 && R(lo) >= 8) return { low: lo, missing: between[0] };
  }
  return null;
}

// --- defence ---

function openingLead(k) {
  const { hand, trump, v } = k;
  const models = infer(v.auction);
  const partnerSuits = v.auction.filter((a) => a.seat === k.partner && isBid(a.call) && strainOf(a.call) < 4).map((a) => strainOf(a.call));
  const theirSuits = v.auction.filter((a) => sideOf(a.seat) !== sideOf(k.me) && isBid(a.call) && strainOf(a.call) < 4).map((a) => strainOf(a.call));
  // Partner's suit
  for (const s of partnerSuits.reverse()) {
    const cs = inSuit(hand, s);
    if (!cs.length || s === trump) continue;
    const top = sequenceTop(cs);
    const card = cs.length <= 2 ? highest(cs) : top ?? (cs.some((c) => R(c) >= HONOUR) ? lowest(cs) : highest(cs));
    return { card, reason: `Lead partner’s suit: they bid ${SUIT_NAMES[s]}, so they have length and probably high cards there.` };
  }
  const suits = [0, 1, 2, 3].filter((s) => inSuit(hand, s).length && s !== trump);
  if (!suits.length) return { card: lowest(hand), reason: 'Only trumps to lead.' };
  if (trump < 0) {
    // Notrumps: the longest, strongest suit they didn't bid; top of a sequence, else fourth best
    const score = (s) => inSuit(hand, s).length * 2 + inSuit(hand, s).filter((c) => R(c) >= HONOUR).length - (theirSuits.includes(s) ? 4 : 0);
    const s = suits.sort((a, b) => score(b) - score(a))[0];
    const cs = inSuit(hand, s);
    const seq = sequenceTop(cs);
    const three = seq && cs.filter((c) => R(c) >= R(seq) - 2 && R(c) <= R(seq)).length >= 3;
    if (three || (seq && cs.length <= 4)) return { card: seq, reason: `Top of a sequence against notrumps: the ${cardText(seq)} from your ${SUIT_NAMES[s]}, to set up the suit.` };
    return { card: fourthBest(cs), reason: `Fourth best from your longest suit against notrumps: you hope to set up the ${SUIT_NAMES[s]} as winners.` };
  }
  // Suit contracts: ace from A-K, top of a sequence, a singleton, avoid leading away from an ace
  for (const s of suits) {
    const cs = inSuit(hand, s);
    const r = cs.map(R);
    if (r.includes(12) && r.includes(11)) return { card: cs.find((c) => R(c) === 12), reason: 'Ace from ace-king: you win the trick and see dummy, and you keep the king as a winner.' };
  }
  for (const s of suits) {
    const top = sequenceTop(inSuit(hand, s));
    if (top && R(top) < 12) return { card: top, reason: `Top of a sequence: the ${cardText(top)} is safe, and sets up the cards below it.` };
  }
  const myTrumps = inSuit(hand, trump).length;
  const single = suits.find((s) => inSuit(hand, s).length === 1 && R(inSuit(hand, s)[0]) < 12 && myTrumps >= 1 && myTrumps <= 3);
  if (single !== undefined) return { card: inSuit(hand, single)[0], reason: `A singleton: when the suit comes again you can ruff with a small trump.` };
  const score = (s) => {
    const cs = inSuit(hand, s);
    const hasAce = cs.some((c) => R(c) === 12);
    return -(hasAce ? 5 : 0) - (theirSuits.includes(s) ? 3 : 0) + (cs.length === 2 ? 1 : 0) + (cs.some((c) => R(c) >= HONOUR) ? 0.5 : 0) + cs.length * 0.3;
  };
  const s = suits.sort((a, b) => score(b) - score(a))[0];
  const cs = inSuit(hand, s);
  if (cs.length === 2) return { card: highest(cs), reason: 'High from a doubleton: partner can tell you have two.' };
  if (!cs.some((c) => R(c) >= HONOUR)) return { card: highest(cs), reason: 'Top of nothing: a safe lead that gives nothing away.' };
  return { card: lowest(cs), reason: 'Low from an honour: partner’s high card may win, and your honour stays to take a trick later.' };
}

function defenderLead(k) {
  const { hand, trump, v } = k;
  const declarer = v.declarer;
  const left = k.toDefeat - k.ourTricks;
  const suitsHeld = [0, 1, 2, 3].filter((s) => inSuit(hand, s).length);
  // Masters that beat the contract: cash them
  const masters = hand.filter((c) => isMaster(k, c) && !(trump >= 0 && S(c) !== trump && (k.voids[declarer].has(S(c)) || k.voids[v.dummy].has(S(c))) && outIn(k, trump) > 0));
  if (masters.length && (masters.length >= left || k.left <= 4)) {
    return { card: highest(masters), reason: `Cash your winners: ${masters.length >= left ? 'they beat the contract' : 'before declarer can throw them away'}.` };
  }
  // Return partner's suit
  const partnerLeads = v.tricks.filter((t) => t.plays[0].seat === k.partner).map((t) => S(t.plays[0].cards[0]));
  for (const s of partnerLeads.reverse()) {
    const cs = inSuit(hand, s);
    if (!cs.length || s === trump) continue;
    const dummyMasters = (k.dummyHand ?? []).filter((c) => S(c) === s && isMaster(k, c)).length;
    if (dummyMasters >= 2) continue;
    return { card: cs.length <= 2 ? highest(cs) : lowest(cs), reason: `Return partner’s suit: they led ${SUIT_NAMES[s]}, so they want it back.` };
  }
  // No ruff and discard: don't lead a suit both declarer and dummy are out of
  const safe = suitsHeld.filter((s) => !(trump >= 0 && s !== trump && k.voids[declarer].has(s) && (k.dummyHand ?? []).every((c) => S(c) !== s)));
  const choices = safe.length ? safe : suitsHeld;
  const dummy = k.dummyHand ?? [];
  if (k.dummyIsLho) {
    // Up to weakness: the suit dummy is weakest in
    const weak = choices.filter((s) => s !== trump).sort((a, b) => dummyStrength(dummy, a) - dummyStrength(dummy, b))[0];
    if (weak !== undefined) {
      const cs = inSuit(hand, weak);
      return { card: cs.length <= 2 ? highest(cs) : lowest(cs), reason: `Lead up to weakness: dummy, on your left, has little in ${SUIT_NAMES[weak]}.` };
    }
  }
  if (k.dummyIsRho) {
    // Through strength: a suit where dummy, on your right, has a tenace or honours
    const strong = choices.filter((s) => s !== trump && dummyStrength(dummy, s) >= 3).sort((a, b) => dummyStrength(dummy, b) - dummyStrength(dummy, a))[0];
    if (strong !== undefined) {
      const cs = inSuit(hand, strong);
      const top = sequenceTop(cs);
      return { card: top ?? lowest(cs), reason: `Lead through strength: dummy, on your right, has honours in ${SUIT_NAMES[strong]} and must play before partner.` };
    }
  }
  const s = choices.filter((x) => x !== trump).sort((a, b) => inSuit(hand, b).length - inSuit(hand, a).length)[0] ?? choices[0];
  const cs = inSuit(hand, s);
  const top = sequenceTop(cs);
  return { card: top ?? (cs.length <= 2 ? highest(cs) : lowest(cs)), reason: top ? 'Top of a sequence: safe, and it sets up the next card.' : `A safe lead in your longest suit.` };
}

function dummyStrength(dummy, s) {
  return inSuit(dummy, s).reduce((a, c) => a + Math.max(0, R(c) - 8), 0);
}

// --- following ---

function follow(k) {
  const { v, legal, trump, led } = k;
  const pos = v.trick.length; // 1 second hand, 2 third, 3 fourth
  const w = trickWinner(v.trick, trump);
  const partnerWins = w && sideOf(w.seat) === sideOf(k.me);
  const following = legal.some((c) => S(c) === led);
  const nextSeat = (v.trick[v.trick.length - 1].seat + 1) & 3;
  // What the players after me could hold that beats a card: visible if it's dummy, else unseen
  const visibleAfter = (seat) => (seat === v.dummy && v.seat !== v.dummy ? v.dummyHand : seat === v.dummy ? v.hand : null);
  if (following) {
    const beaters = legal.filter((c) => beats(c, w.card, led, trump)).sort(byRankUp);
    if (pos === 3) {
      if (partnerWins) return { card: lowest(legal), reason: 'Partner is winning the trick: play low.' };
      if (beaters.length) return { card: beaters[0], reason: 'Fourth hand: win as cheaply as you can.' };
      return { card: lowest(legal), reason: 'You can’t win this trick: keep your higher cards and play low.' };
    }
    if (pos === 2) {
      const after = visibleAfter(nextSeat);
      const afterHolds = after ? inSuit(after, led) : null;
      const ruffAfter = trump >= 0 && led !== trump && k.voids[nextSeat].has(led) && outIn(k, trump) > 0;
      if (partnerWins) {
        // Partner's card is safe if nothing after can beat it
        const safe = after ? !afterHolds.some((c) => R(c) > R(w.card)) && !(afterHolds.length === 0 && inSuit(after, trump).length && led !== trump)
          : isMaster(k, w.card);
        if (safe) return { card: lowest(legal), reason: 'Partner’s card is winning the trick: play low.' };
      }
      if (!beaters.length) return { card: lowest(legal), reason: 'You can’t beat the card played: play low.' };
      if (after) {
        const top = afterHolds.length ? highest(afterHolds) : null;
        const enough = beaters.filter((c) => !top || R(c) > R(top));
        if (enough.length && !(afterHolds.length === 0 && inSuit(after, trump).length && led !== trump)) return { card: enough[0], reason: 'Third hand: play just high enough to beat everything, dummy’s cards included.' };
        if (!enough.length && top) return { card: lowest(legal), reason: 'Dummy can beat anything you play: keep your high card.' };
      }
      if (ruffAfter) return { card: lowest(legal), reason: 'The next player is out of the suit and can ruff: play low.' };
      // A finesse: we hold the master and a card just below the missing one
      if (k.declSide) {
        const t = tenace(k, legal);
        if (t && beats(t.low, w.card, led, trump)) return { card: t.low, reason: `A finesse: play the ${cardText(t.low)}, hoping the ${cardText(t.missing)} is with the player who has already played.` };
      }
      const card = lowestOfTop(k, beaters);
      return { card, reason: 'Third hand high: play your highest card (the lowest of equal cards) to win the trick or force out a higher one.' };
    }
    // Second hand
    const ledCard = v.trick[0].cards[0];
    if (R(ledCard) >= HONOUR && beaters.some((c) => R(c) >= HONOUR)) {
      const leaderVisible = v.trick[0].seat === v.dummy;
      const leaderHas = leaderVisible ? inSuit(visibleAfter(v.trick[0].seat) ?? [], led) : [];
      const touching = leaderHas.some((c) => R(c) === R(ledCard) - 1);
      if (!touching) {
        const cover = beaters.find((c) => R(c) >= HONOUR);
        return { card: cover, reason: 'Cover an honour with an honour: it costs them two high cards for your one, and may promote your partner’s cards.' };
      }
    }
    // A master that the side would otherwise lose: take it when it's the setting trick or near the end
    const sureWin = beaters.find((c) => isMaster(k, c));
    if (sureWin && (k.left <= 2 || (!k.declSide && k.toDefeat - k.ourTricks === 1 && k.left <= 4))) {
      return { card: sureWin, reason: 'Take the trick while you can: your card is a winner.' };
    }
    return { card: lowest(legal), reason: 'Second hand low: let your partner (or the last player) decide the trick.' };
  }
  // Can't follow: ruff or discard
  const trumps = trump >= 0 ? inSuit(legal, trump) : [];
  if (trumps.length) {
    const lastToPlay = pos === 3;
    const partnerSafe = partnerWins && (lastToPlay || isMaster(k, w.card) && !(trump !== led && k.voids[nextSeat].has(led) && outIn(k, trump) > 0));
    if (!partnerSafe) {
      const ruffs = trumps.filter((c) => beats(c, w.card, led, trump)).sort(byRankUp);
      if (ruffs.length) {
        // Ruff high enough that the next player can't overruff, if we can see them
        const after = pos < 3 ? visibleAfter(nextSeat) : null;
        let card = ruffs[0];
        if (after && !inSuit(after, led).length) {
          const theirs = inSuit(after, trump);
          const over = ruffs.filter((c) => !theirs.some((t) => R(t) > R(c)));
          if (over.length) card = over[0];
        }
        return { card, reason: w && S(w.card) === trump ? 'Overruff: beat their trump with a higher one.' : `Ruff: you have no ${SUIT_NAMES[led]}, so a trump wins the trick.` };
      }
    }
  }
  return { card: discard(k), reason: partnerWins ? 'Partner is winning: throw away a card you won’t need.' : `You have no ${led >= 0 ? SUIT_NAMES[led] : 'cards of that suit'}: throw away a card you won’t need.` };
}

/** The card to throw away: the lowest of the suit that matters least (not trumps, not masters, not a guard for an honour) */
function discard(k) {
  const { legal, trump } = k;
  let best = null, bestScore = Infinity;
  for (const c of legal) {
    const s = S(c);
    const cs = inSuit(k.hand, s);
    let score = R(c) * 0.3;
    if (s === trump) score += 30;
    if (isMaster(k, c)) score += 12;
    // Keep guards: a king needs one card with it, a queen two
    const honours = cs.filter((x) => R(x) >= 10 && !isMaster(k, x));
    if (honours.length && cs.length <= 3) score += 8;
    // Keep length where the opponents have a long suit that dummy shows
    const dummyLen = k.dummyHand && !k.declSide ? inSuit(k.dummyHand, s).length : 0;
    if (dummyLen >= cs.length && dummyLen >= 4) score += 5;
    // Declarer: keep the long suit being set up
    if (k.declSide) score += inSuit(k.partnerHand ?? [], s).length * 0.5;
    score -= cs.length * 0.2;
    if (score < bestScore) { bestScore = score; best = c; }
  }
  return best;
}
