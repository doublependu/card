// The strategy calculator (src/rules/strategy.js) against a published chart for the same rules: 2 decks, the dealer stands on soft 17
// and peeks, double any two and after a split, no surrender. Source: BlackjackInfo's strategy engine
// (blackjackinfo.com/blackjack-basic-strategy-engine/?numdecks=2&soft17=s17&dbl=all&das=yes&surr=ns&peek=yes), read 2026-12-10; it
// gives the house edge as 0.20%.
//
// Every cell must agree, but for the close calls listed: cells where the published play is within 0.75% of a point of the calculator's
// best. The calculator draws from a fixed composition after the first three cards and doesn't resplit, so on a hair's-breadth play it
// can come down on the other side; those cells are named here, so a change that moves any other cell fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chart, playTable, houseEdge, dealerOdds } from '../src/rules/strategy.js';
import { EDGES, RULE_SETS, edgeKey, edgeFor } from '../src/rules/edges.js';

const UPS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const row = (s) => Object.fromEntries(s.trim().split(/\s+/).map((c, i) => [UPS[i], c === 'D' ? 'Dh' : c === 'DS' ? 'Ds' : c]));
const PUBLISHED = {
  hard: {
    8: row('H H H H H H H H H H'), 9: row('D D D D D H H H H H'), 10: row('D D D D D D D D H H'), 11: row('D D D D D D D D D D'),
    12: row('H H S S S H H H H H'), 13: row('S S S S S H H H H H'), 14: row('S S S S S H H H H H'), 15: row('S S S S S H H H H H'),
    16: row('S S S S S H H H H H'), 17: row('S S S S S S S S S S')
  },
  soft: {
    13: row('H H H D D H H H H H'), 14: row('H H H D D H H H H H'), 15: row('H H D D D H H H H H'), 16: row('H H D D D H H H H H'),
    17: row('H D D D D H H H H H'), 18: row('S DS DS DS DS S S H H H'), 19: row('S S S S S S S S S S'), 20: row('S S S S S S S S S S')
  },
  pairs: {
    2: row('P P P P P P H H H H'), 3: row('P P P P P P H H H H'), 4: row('H H H P P H H H H H'), 5: row('D D D D D D D D H H'),
    6: row('P P P P P P H H H H'), 7: row('P P P P P P P H H H'), 8: row('P P P P P P P P P P'), 9: row('P P P P P S P P S S'),
    10: row('S S S S S S S S S S'), 11: row('P P P P P P P P P P')
  }
};
// The close calls: [kind, total, up]
const CLOSE = new Set(['hard 11 11', 'soft 14 4', 'soft 17 2', 'pairs 6 7', 'pairs 7 8']);

test('the chart agrees with the published one, but for the named close calls', () => {
  const ch = chart({ decks: 2, h17: false, peek: true, das: true, surrender: false });
  const differ = [];
  for (const kind of ['hard', 'soft', 'pairs']) {
    for (const [t, cells] of Object.entries(PUBLISHED[kind])) {
      for (const up of UPS) if (ch[kind][t][up] !== cells[up]) differ.push(`${kind} ${t} ${up}`);
    }
  }
  assert.deepEqual(differ.filter((d) => !CLOSE.has(d)), [], 'cells that differ and aren’t close calls');
  assert.ok(differ.length <= CLOSE.size, `${differ.length} cells differ`);
});

test('each close call is close: the published play within 0.75% of a point of the best', () => {
  const t = playTable({});
  const playOf = { H: 'hit', S: 'stand', Dh: 'double', Ds: 'double', P: 'split' };
  const weighed = (up, keys, play) => { let w = 0, v = 0; for (const k of keys) { const r = t.get(up).get(k); w += r.weight; v += r.weight * r[play]; } return v / w; };
  const handsFor = (kind, total) => {
    const out = [];
    for (let a = 2; a <= 11; a++) for (let b = a; b <= 11; b++) {
      if (kind === 'pairs' ? a === b && a === total : kind === 'soft' ? (b === 11 && a !== 11 && a + b === total) : (a !== b || a !== 11) && a !== 11 && b !== 11 && a + b === total) out.push(`${a},${b}`);
    }
    return out;
  };
  for (const c of CLOSE) {
    const [kind, total, up] = c.split(' ');
    const keys = handsFor(kind, Number(total));
    const plays = kind === 'pairs' ? ['stand', 'hit', 'double', 'split'] : ['stand', 'hit', 'double'];
    const best = Math.max(...plays.map((p) => weighed(Number(up), keys, p)));
    const published = weighed(Number(up), keys, playOf[PUBLISHED[kind][total][up]]);
    assert.ok(best - published < 0.0075, `${c}: the published play is ${((best - published) * 100).toFixed(2)}% of a point behind`);
  }
});

test('the dealer’s odds add up, and a peeked ace never makes blackjack', () => {
  const p = { 2: 1 / 13, 3: 1 / 13, 4: 1 / 13, 5: 1 / 13, 6: 1 / 13, 7: 1 / 13, 8: 1 / 13, 9: 1 / 13, 10: 4 / 13, 11: 1 / 13 };
  for (const up of UPS) {
    for (const peek of [true, false]) {
      const D = dealerOdds(up, p, { peek });
      const sum = Object.values(D).reduce((a, x) => a + x, 0);
      assert.ok(Math.abs(sum - 1) < 1e-9, `up ${up}: ${sum}`);
      if (peek) assert.equal(D.bj, 0);
    }
  }
  // Infinite deck, stand on soft 17: a 6 busts about 42% of the time (Wizard of Odds: 42.3%)
  assert.ok(Math.abs(dealerOdds(6, p, {}).bust - 0.423) < 0.005);
});

test('the house edge: about 0.2% for the default rules; worse when the dealer hits soft 17, with one deck better', () => {
  const base = houseEdge({});
  assert.ok(base > 0.1 / 100 && base < 0.35 / 100, `${(base * 100).toFixed(3)}%`);
  assert.ok(houseEdge({ h17: true }) > base, 'hitting soft 17 costs the player');
  assert.ok(houseEdge({ decks: 1 }) < base, 'one deck helps the player');
  assert.ok(houseEdge({ surrender: true }) < base, 'surrender helps the player');
  assert.ok(houseEdge({ peek: false }) > base, 'the no-hole-card game costs the player');
});

test('the menu’s house edges (rules/edges.js) are the calculator’s, for every set of rules the Settings offer', () => {
  assert.equal(Object.keys(EDGES).length, RULE_SETS.length);
  for (const r of RULE_SETS) assert.ok(Math.abs(edgeFor(r) - houseEdge(r)) < 1e-12, `${edgeKey(r)}: run npm run bake-edges`);
});

test('late surrender in the no-hole-card game helps a little: a dealer blackjack still takes the whole point', () => {
  const base = houseEdge({ peek: false });
  const late = houseEdge({ peek: false, surrender: true });
  assert.ok(late < base, 'it helps');
  assert.ok(base - late < 0.001, `by ${((base - late) * 100).toFixed(3)}%, not early surrender's half a percent or more`);
});
