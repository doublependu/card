// Levels and the match: how the defenders' points move the teams up, who starts next, and when the match ends. Pure: runs in Node.
//
// Pagat's table (the defenders' points): 0 → the declarers go up 3 levels; 5-35 → 2; 40-75 → 1; 80-115 → the defenders become the
// declarers, no level change; 120-155 → they go up 1; 160-195 → 2; 200-235 → 3, and one more for each 40 beyond. In steps of 40 at an
// 80-point threshold. When the declarers win, the starter's partner starts next; when the defenders do, the player after the starter.
// Levels run 2 … 10, J, Q, K, A; a team that goes past A wins the match.
//
// Settings:
//   levels 'free'  levels may be skipped by a big win (Pagat's main rule)
//          'must'  5, 10 and K must be played: a rise stops at them, and a team passes one only by winning a hand as declarers at it
//          'every' skip no levels: every level must be played (so a team rises one level at a time, and only as declarers)
//   simpleA false  A must be played: a team passes A (and wins) only by winning a hand as declarers at A (my pick for the default,
//                  as in Guandan; the plan lists "Simple A" as the setting)
//           true   going past A by any rise wins (Pagat's main text)
//   short          both teams start at 10

export const ACE = 12;
export const START = 0;
export const SHORT_START = 8;

export function newMatch(options = {}) {
  const start = options.short ? SHORT_START : START;
  return { levels: [start, start], starter: -1, hands: [], over: false, winner: -1, first: 0, kind: 'shengji' };
}

/** The level being played this hand: the starter's team's (both teams' in the first hand, which are equal) */
export const levelFor = (m) => (m.starter < 0 ? m.levels[0] : m.levels[m.starter & 1]);

/** What the defenders' points mean: { defendersWin, rise } */
export function band(points) {
  const p = Math.max(0, points);
  if (p === 0) return { defendersWin: false, rise: 3 };
  if (p < 40) return { defendersWin: false, rise: 2 };
  if (p < 80) return { defendersWin: false, rise: 1 };
  if (p < 120) return { defendersWin: true, rise: 0 };
  if (p < 160) return { defendersWin: true, rise: 1 };
  if (p < 200) return { defendersWin: true, rise: 2 };
  return { defendersWin: true, rise: 3 + Math.floor((p - 200) / 40) };
}

/** Must this level be played (won as declarers) before a team passes it? */
export function compulsory(level, options = {}) {
  if (level === ACE) return !options.simpleA;
  if (options.levels === 'every') return true;
  if (options.levels === 'must') return level === 3 || level === 8 || level === 11;
  return false;
}

/** A team's rise from `from` by `by`: { level, won, stopped } (stopped: a compulsory level held it) */
export function rise(from, by, { declaredAt = -1, options = {} } = {}) {
  let cur = from, stopped = false;
  for (let i = 0; i < by; i++) {
    if (compulsory(cur, options) && cur !== declaredAt) { stopped = true; break; }
    cur++;
    if (cur > ACE) return { level: cur, won: true, stopped: false };
    if (compulsory(cur, options) && i < by - 1) { stopped = true; break; }
  }
  return { level: cur, won: false, stopped };
}

/**
 * Settles a hand into the match: { team (that rose), from, to, by, defendersWin, nextStarter, won, stopped }. hand: { starter, level,
 * points }. Mutates the match.
 */
export function settle(m, hand, options = {}) {
  const decl = hand.starter & 1, def = 1 - decl;
  const b = band(hand.points);
  const team = b.defendersWin ? def : decl;
  const from = m.levels[team];
  const r = rise(from, b.rise, { declaredAt: b.defendersWin ? -1 : hand.level, options });
  m.levels[team] = Math.min(r.level, ACE + 1);
  const nextStarter = b.defendersWin ? (hand.starter + 1) % 4 : (hand.starter + 2) % 4;
  const row = {
    starter: hand.starter, level: hand.level, trump: hand.trump ?? null, points: hand.points, team, from, to: m.levels[team], by: m.levels[team] - from,
    defendersWin: b.defendersWin, nextStarter, won: r.won, stopped: r.stopped, levels: m.levels.slice()
  };
  m.hands.push(row);
  m.starter = nextStarter;
  if (r.won) { m.over = true; m.winner = team; }
  return row;
}

/** In words: 'The defenders took 85: they become the declarers.' */
export function bandText(points) {
  const b = band(points);
  if (!b.defendersWin) return `${Math.max(0, points)} for the defenders: under 80, so the declarers go up ${b.rise} level${b.rise === 1 ? '' : 's'}.`;
  if (!b.rise) return `${points} for the defenders: 80 or more, so they become the declarers (no level change).`;
  return `${points} for the defenders: they become the declarers and go up ${b.rise} level${b.rise === 1 ? '' : 's'}.`;
}
