// Card ids and names, for rules, robots, tests and the faces. Pure: runs in Node.
//
// A card is an integer: deck * 54 + face. A face is 0-51 for rank * 4 + suit, 52 for the black joker and 53 for the red joker.
// Ranks 0-12 are 2, 3, … 10, J, Q, K, A (natural order; each game ranks them its own way). Suits 0-3 are ♣ ♦ ♥ ♠ (bridge order).

export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const RANK_NAMES = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king', 'ace'];
export const RANK_PLURALS = ['twos', 'threes', 'fours', 'fives', 'sixes', 'sevens', 'eights', 'nines', 'tens', 'jacks', 'queens', 'kings', 'aces'];
export const SUITS = ['♣', '♦', '♥', '♠'];
export const SUIT_LETTERS = ['c', 'd', 'h', 's'];
export const SUIT_NAMES = ['clubs', 'diamonds', 'hearts', 'spades'];
export const CLUBS = 0, DIAMONDS = 1, HEARTS = 2, SPADES = 3;
export const FACES = 54;
export const BLACK_JOKER = 52;
export const RED_JOKER = 53;

export const faceOf = (card) => card % FACES;
export const deckOf = (card) => Math.floor(card / FACES);
export const rankOf = (card) => (faceOf(card) >= 52 ? -1 : faceOf(card) >> 2);
export const suitOf = (card) => (faceOf(card) >= 52 ? -1 : faceOf(card) & 3);
export const isJoker = (card) => faceOf(card) >= 52;
export const isRed = (card) => { const f = faceOf(card); return f === RED_JOKER || (f < 52 && ((f & 3) === 1 || (f & 3) === 2)); };
export const makeFace = (rank, suit) => rank * 4 + suit;
export const makeCard = (rank, suit, deck = 0) => deck * FACES + rank * 4 + suit;

/** Every card id of `decks` packs, with or without jokers */
export function packs(decks = 1, { jokers = false } = {}) {
  const out = [];
  for (let d = 0; d < decks; d++) for (let f = 0; f < (jokers ? 54 : 52); f++) out.push(d * FACES + f);
  return out;
}

/** 'A♠', '10♥', 'BJ' (black joker), 'RJ' */
export function cardText(card) {
  const f = faceOf(card);
  if (f === BLACK_JOKER) return 'BJ';
  if (f === RED_JOKER) return 'RJ';
  return RANKS[f >> 2] + SUITS[f & 3];
}

/** 'the ace of spades', 'the red joker' */
export function cardName(card) {
  const f = faceOf(card);
  if (f === BLACK_JOKER) return 'the black joker';
  if (f === RED_JOKER) return 'the red joker';
  return `the ${RANK_NAMES[f >> 2]} of ${SUIT_NAMES[f & 3]}`;
}

/** Parses 'As', 'A♠', '10h', 'Th', 'BJ', 'RJ' (optionally '#1' for the second deck) to a card id; for tests and stacked lessons */
export function parseCard(text) {
  const m = /^(BJ|RJ|10|[2-9TJQKA])([cdhs♣♦♥♠]?)(?:#(\d))?$/i.exec(String(text).trim());
  if (!m) throw new Error(`Not a card: ${text}`);
  const deck = m[3] ? Number(m[3]) : 0;
  const r = m[1].toUpperCase();
  if (r === 'BJ') return deck * FACES + BLACK_JOKER;
  if (r === 'RJ') return deck * FACES + RED_JOKER;
  const rank = r === 'T' ? 8 : RANKS.indexOf(r);
  const s = m[2].toLowerCase();
  const suit = SUIT_LETTERS.includes(s) ? SUIT_LETTERS.indexOf(s) : SUITS.indexOf(m[2]);
  if (rank < 0 || suit < 0) throw new Error(`Not a card: ${text}`);
  return deck * FACES + rank * 4 + suit;
}

/** parseCards('As Kh 10d') */
export const parseCards = (text) => String(text).trim().split(/[\s,]+/).filter(Boolean).map(parseCard);
export const cardsText = (cards) => cards.map(cardText).join(' ');
