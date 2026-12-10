// Why? after a game: who made which books, and how the asks went: how many were answered, how many fished, and the asks the winner made
// from what the table had heard (someone asked for that rank before).
import { many } from './words.js';

export function explainGame(state, names) {
  const lines = [];
  const best = Math.max(...state.books.map((b) => b.length));
  state.books.forEach((b, s) => {
    lines.push(`${names[s]}: ${b.length ? `${b.length} book${b.length === 1 ? '' : 's'} (${b.map(many).join(', ')})` : 'no books'}${b.length === best ? ', the most' : ''}.`);
  });
  for (let s = 0; s < state.n; s++) {
    const asks = state.log.filter((e) => e.type === 'ask' && e.seat === s);
    if (!asks.length) continue;
    const got = asks.filter((e) => e.got).length;
    // An ask "from memory": someone had asked for that rank earlier (they must hold one), and it was asked of them
    const remembered = asks.filter((e) => e.got && state.log.some((x, i) => i < state.log.indexOf(e) && x.type === 'ask' && x.seat === e.target && x.rank === e.rank)).length;
    lines.push(`${names[s]} asked ${asks.length} time${asks.length === 1 ? '' : 's'} and was handed cards ${got} time${got === 1 ? '' : 's'}${remembered ? `, ${remembered} of them by remembering who had asked for that rank` : ''}.`);
  }
  lines.push('Remember who asks for what: a player who asks for 7s is holding a 7. And every ask tells the others what you hold.');
  return lines;
}
