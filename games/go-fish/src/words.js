// What Go Fish says, in one place: plain words, as large text for the children who play it. The table's speech (on the plates), the
// buttons, the asks log and the announcements for screen readers.

import { RANKS, RANK_NAMES, RANK_PLURALS } from '@card/shared/cards/ids.js';

/** "7s", "10s", "jacks", "aces" */
export const many = (r) => (r <= 8 ? `${RANKS[r]}s` : RANK_PLURALS[r]);
/** "a 7", "an 8", "a jack", "an ace" */
export const one = (r) => `${r === 6 || r === 12 ? 'an' : 'a'} ${r <= 8 ? RANKS[r] : RANK_NAMES[r]}`;

export const W = {
  ask: (to, r) => `${to}, any ${many(r)}?`,
  here: (n) => (n === 1 ? 'Here you are!' : `Here you are: ${n}!`),
  goFish: 'Go fish!',
  lucky: (r) => `Lucky! ${one(r)[0].toUpperCase()}${one(r).slice(1)}!`,
  book: (r) => `A book of ${many(r)}!`,
  again: 'Goes again',
  draws: 'Draws one',
  books: (n) => (n === 1 ? '1 book' : `${n} books`),
  // Buttons and the action bar's line
  askButton: (name) => `Ask ${name}`,
  askFor: (r) => `for ${many(r)}`,
  pickRank: 'Tap one of your cards to choose what to ask for.',
  pickPlayer: (r) => `Ask a player for ${many(r)}: tap their name or a button.`,
  drawOne: 'You have no cards: draw one from the pond.',
  drawNobody: 'Nobody else has cards: draw one from the pond.',
  // The asks log: a line per ask
  logLine: (who, to, r, got, lucky) => `${who} → ${to}: ${many(r)} ${got ? `✓ ${got}` : lucky ? '✗ fished one!' : '✗ go fish'}`,
  // Screen readers
  said: (who, to, r) => `${who} asks ${to} for ${many(r)}.`,
  gave: (who, to, n, r) => `${who} gives ${to} ${n === 1 ? one(r) : `${n} ${many(r)}`}.`,
  fished: (who, lucky, r) => (lucky ? `${who} fishes ${one(r)}: lucky, and goes again.` : `${who} fishes a card.`)
};
