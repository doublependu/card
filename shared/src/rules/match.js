// Hands into a match: the score sheet, the dealer's turn, and when the match ends. Pure: runs in Node. A game keeps one of these in its
// state between hands (and in the save, so a match resumes after a reload).
//
//   const m = newMatch({ players: 4, target: 100, names })
//   addHand(m, { scores: [0, 12, 0, 5], note: 'West went out' })
//   m.totals, m.hands, m.dealer, matchOver(m)

export function newMatch({ players, target = null, dealer = 0, teams = null, names = null, lowWins = false } = {}) {
  return { players, target, dealer, teams, names, lowWins, hands: [], totals: Array(teams ? teams.length : players).fill(0), over: false, winner: -1 };
}

/** Records a hand's scores (per player, or per team when the match has teams) and moves the deal on */
export function addHand(m, { scores, note = '', extra = null, nextDealer = null }) {
  m.hands.push({ scores: scores.slice(), note, extra });
  scores.forEach((s, i) => { m.totals[i] += s; });
  m.dealer = nextDealer ?? (m.dealer + 1) % m.players;
  if (m.target !== null) {
    const reached = m.totals.map((t, i) => [t, i]).filter(([t]) => t >= m.target);
    if (reached.length) {
      m.over = true;
      if (m.lowWins) {
        const best = Math.min(...m.totals);
        m.winner = m.totals.indexOf(best);
      } else {
        reached.sort((a, b) => b[0] - a[0]);
        m.winner = reached[0][1];
      }
    }
  }
  return m;
}

export const matchOver = (m) => m.over;

/** Ends the match now, with the best total winning */
export function endMatch(m) {
  m.over = true;
  const best = m.lowWins ? Math.min(...m.totals) : Math.max(...m.totals);
  m.winner = m.totals.indexOf(best);
  return m;
}
