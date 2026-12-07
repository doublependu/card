// Guandan's match: each team's level, 2 to A, and who the declarers are (the team whose level the next hand is played at). Pure: runs in
// Node. The match is plain data, saved after every hand so it resumes after a reload.
//
//   Both teams start at 2 (a short match: at 10). The team that goes out first goes up: 3 levels for a 1-2 finish (Pagat's 4 as an
//   option), 2 for a 1-3, 1 for a 1-4, and becomes the declarers. No one goes past A.
//   At A: the declarers win the match with a 1-2 or 1-3 finish in a hand played at their A. A 1-4, or losing the hand, is a failed try;
//   after three (not necessarily in a row) they drop back to 2.
//   Simple A (an option): the first team to go past A wins: any win while at A, or a jump past it.

import { RANKS } from '@card/shared/cards/ids.js';
import { handResult } from './guandan.js';

export const ACE_LEVEL = 12;
export const SHORT_START = 8; // the 10

/** A new match: options { jump, simpleA, short, returnRule } */
export function newMatch(options = {}) {
  const start = options.short ? SHORT_START : 0;
  return { levels: [start, start], declarers: null, failures: [0, 0], hands: [], previous: null, over: false, winner: -1, start };
}

/** The level the next hand is played at: the declarers' (both teams' start level in the first hand) */
export const handLevel = (m) => (m.declarers === null ? m.levels[0] : m.levels[m.declarers]);

export const levelName = (level) => RANKS[level];

/**
 * Records a hand from its finishing order: the winning team goes up (or wins the match), the declarers at A may fail, and the winners
 * become the declarers. Returns what changed: { team, finish, gain, played (the level), declarers (before), before, after, won, failed
 * (the team that failed at A), dropped (the team sent back to 2), tries (their failures so far) }.
 */
export function addResult(m, order, options = {}) {
  const r = handResult(order, options);
  const { team, finish } = r;
  let gain = r.gain;
  const played = handLevel(m);
  const decl = m.declarers;
  const before = m.levels.slice();
  let won = false, failed = null, dropped = null;
  if (options.simpleA) {
    if (m.levels[team] + gain > ACE_LEVEL) won = true;
    else m.levels[team] += gain;
  } else {
    // The declarers playing their own A
    const atA = decl !== null && played === ACE_LEVEL && m.levels[decl] === ACE_LEVEL;
    if (atA && team === decl && finish <= 3) won = true;
    else {
      if (atA) {
        m.failures[decl]++;
        failed = decl;
        if (m.failures[decl] >= 3) { m.levels[decl] = 0; m.failures[decl] = 0; dropped = decl; }
      }
      if (dropped !== team) m.levels[team] = Math.min(ACE_LEVEL, m.levels[team] + gain);
      else gain = 0;
    }
  }
  const entry = {
    order: order.slice(), team, finish, gain, played, declarers: decl, before, after: m.levels.slice(), won, failed, dropped,
    tries: failed !== null ? (dropped !== null ? 3 : m.failures[failed]) : 0
  };
  m.hands.push(entry);
  m.previous = order.slice();
  if (won) { m.over = true; m.winner = team; }
  else m.declarers = team;
  return entry;
}

/** The finish in words: '1-2', '1-3', '1-4' */
export const finishText = (finish) => `1-${finish}`;
