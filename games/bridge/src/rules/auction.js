// The auction: calls, what may be called now, when it's over and the contract it ends in. Pure: runs in Node, the worker and the page.
//
// A call is a short string: '1C' … '7N' for bids (strains C D H S N: clubs, diamonds, hearts, spades, notrumps), 'P' pass, 'X' double,
// 'XX' redouble. The auction is a list of { seat, call } in the order made, starting with the dealer. Seats: 0 South (you), 1 West,
// 2 North, 3 East; play and bidding go round clockwise, seat + 1. A side is seat & 1 (0 North-South, 1 East-West).

export const STRAINS = ['C', 'D', 'H', 'S', 'N'];
export const STRAIN_SYMBOLS = ['♣', '♦', '♥', '♠', 'NT'];
export const STRAIN_NAMES = ['clubs', 'diamonds', 'hearts', 'spades', 'notrumps'];
export const STRAIN_SINGULAR = ['club', 'diamond', 'heart', 'spade', 'notrump'];
export const NT = 4;
export const SEAT_NAMES = ['South', 'West', 'North', 'East'];
export const SEAT_LETTERS = ['S', 'W', 'N', 'E'];

export const sideOf = (seat) => seat & 1;
export const partnerOf = (seat) => (seat + 2) % 4;
export const lhoOf = (seat) => (seat + 1) % 4;
export const rhoOf = (seat) => (seat + 3) % 4;
export const SIDE_NAMES = ['North-South', 'East-West'];

export const isBid = (call) => /^[1-7][CDHSN]$/.test(call);
export const levelOf = (call) => Number(call[0]);
export const strainOf = (call) => STRAINS.indexOf(call[1]);
export const bidRank = (call) => (levelOf(call) - 1) * 5 + strainOf(call);
export const makeBid = (level, strain) => `${level}${STRAINS[strain]}`;

/** Every bid, cheapest first */
export const ALL_BIDS = Array.from({ length: 35 }, (_, i) => makeBid(Math.floor(i / 5) + 1, i % 5));

/** '1♣', '3NT', 'Pass', 'Double', 'Redouble' (short: 'X', 'XX') */
export function callText(call, { short = false } = {}) {
  if (call === 'P') return 'Pass';
  if (call === 'X') return short ? 'X' : 'Double';
  if (call === 'XX') return short ? 'XX' : 'Redouble';
  return `${call[0]}${STRAIN_SYMBOLS[strainOf(call)]}`;
}

/** The highest bid so far ({ seat, call, index }) or null */
export function lastBid(auction) {
  for (let i = auction.length - 1; i >= 0; i--) if (isBid(auction[i].call)) return { ...auction[i], index: i };
  return null;
}

/** 0 undoubled, 1 doubled, 2 redoubled: the state of the last bid */
export function doubledState(auction) {
  let d = 0;
  for (let i = auction.length - 1; i >= 0; i--) {
    const c = auction[i].call;
    if (isBid(c)) return d;
    if (c === 'XX') d = Math.max(d, 2);
    else if (c === 'X') d = Math.max(d, 1);
  }
  return d;
}

/** The auction is over after four passes at the start, or three in a row after a bid */
export function auctionOver(auction) {
  return auction.length >= 4 && auction.slice(-3).every((a) => a.call === 'P');
}

/** Whose call it is: the dealer's, then round clockwise */
export const nextCaller = (auction, dealer) => (dealer + auction.length) % 4;

/** The calls `seat` may make now (none once the auction is over) */
export function legalCalls(auction, seat) {
  if (auctionOver(auction)) return [];
  const out = ['P'];
  const last = lastBid(auction);
  const from = last ? bidRank(last.call) + 1 : 0;
  // A double: of the last bid, made by an opponent, not yet doubled. A redouble: of an opponent's double of your side's bid.
  if (last) {
    const d = doubledState(auction);
    let lastNonPass = null;
    for (let i = auction.length - 1; i >= 0; i--) if (auction[i].call !== 'P') { lastNonPass = auction[i]; break; }
    if (d === 0 && sideOf(last.seat) !== sideOf(seat)) out.push('X');
    if (d === 1 && lastNonPass?.call === 'X' && sideOf(lastNonPass.seat) !== sideOf(seat)) out.push('XX');
  }
  for (let i = from; i < 35; i++) out.push(ALL_BIDS[i]);
  return out;
}

/** Why `call` can't be made by `seat` now, or null */
export function callError(auction, seat, call) {
  if (auctionOver(auction)) return 'The auction is over.';
  if (call === 'P') return null;
  if (call === 'X') {
    if (legalCalls(auction, seat).includes('X')) return null;
    return lastBid(auction) ? 'You can only double an opponent’s bid that isn’t doubled yet.' : 'There’s no bid to double.';
  }
  if (call === 'XX') return legalCalls(auction, seat).includes('XX') ? null : 'You can only redouble when an opponent has doubled your side’s bid.';
  if (!isBid(call)) return 'That isn’t a call.';
  const last = lastBid(auction);
  if (last && bidRank(call) <= bidRank(last.call)) return `A bid must be higher than ${callText(last.call)}.`;
  return null;
}

/**
 * The contract an auction ended in: { level, strain, declarer, doubled } or null if it was passed out. The declarer is the first player
 * of the side that won the auction to name the final strain.
 */
export function finalContract(auction) {
  const last = lastBid(auction);
  if (!last) return null;
  const strain = strainOf(last.call);
  const side = sideOf(last.seat);
  const first = auction.find((a) => isBid(a.call) && strainOf(a.call) === strain && sideOf(a.seat) === side);
  return { level: levelOf(last.call), strain, declarer: first.seat, doubled: doubledState(auction) };
}

/** '4♠X by South' */
export function contractText(c, { by = true } = {}) {
  if (!c) return 'Passed out';
  const d = c.doubled === 2 ? 'XX' : c.doubled === 1 ? 'X' : '';
  return `${c.level}${STRAIN_SYMBOLS[c.strain]}${d}${by ? ` by ${SEAT_NAMES[c.declarer]}` : ''}`;
}

/** Tricks the declarer needs: the level plus six */
export const tricksNeeded = (c) => c.level + 6;
