// The race's log (net/race.js) without a server, on Klondike's race module: who may start, begin and finish a race; every result is
// replayed on the deal, so a tampered one is dropped with its reason; the times come from the server; and the board's order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRace, raceApply, board } from '../src/net/race.js';
import { RACE, encode, decode } from '../../games/solitaire/src/room.js';
import { solve } from '../../games/solitaire/src/bots/solver.js';
import { seededRng } from '../src/rules/deck.js';
import { UNDO } from '../src/patience/history.js';

function room() {
  const r = { net: createRace({ mode: '1' }, RACE), ts: 1_000_000 };
  r.op = (pid, op, dt = 0) => {
    r.ts += dt;
    const out = raceApply(r.net, op, { pid, ts: r.ts }, RACE);
    r.net = out.net;
    return out.error;
  };
  return r;
}

/** A winning trail for a deal, from the solver */
function winFor(mode, seed) {
  const s = RACE.start(mode, seed);
  const r = solve(s, { budget: 400000 });
  assert.ok(r.won, `deal ${seed} solves`);
  return r.moves;
}

test('the moves’ text reads back as the same moves, undos included', () => {
  const trail = [{ type: 'draw' }, { type: 'recycle' }, UNDO, { type: 'move', src: 'w', dst: 't3' }, { type: 'move', src: 't2', at: 4, dst: 'f0' }, { type: 'move', src: 'f1', dst: 't6' }];
  assert.deepEqual(decode(encode(trail)), trail);
  assert.throws(() => decode('d,x9'));
});

test('races start in order; a begin and one result each; the time is the server’s', () => {
  const r = room();
  const seed = RACE.pickSeed('1', seededRng('race'));
  assert.ok(RACE.winnable('1', seed));
  assert.equal(r.op('ada', { t: 'race', no: 2, mode: '1', seed }), 'that race has started already');
  assert.equal(r.op('ada', { t: 'race', no: 1, mode: '9', seed }), 'no such mode');
  assert.equal(r.op('ada', { t: 'race', no: 1, mode: '1', seed }), null);
  assert.equal(r.op('bo', { t: 'race', no: 1, mode: '1', seed: seed + 1 }), 'that race has started already', 'two at once: the log’s order decides');
  assert.equal(r.op('ada', { t: 'result', no: 1, won: false, score: 0, moves: '' }), 'not begun');
  assert.equal(r.op('ada', { t: 'begin', no: 1 }), null);
  assert.equal(r.op('ada', { t: 'begin', no: 1 }), 'already begun');
  const win = winFor('1', seed);
  const seconds = 95;
  const s = win.reduce((st, m) => RACE.apply(st, m).state, RACE.start('1', seed));
  const score = RACE.score(s, seconds, true);
  assert.equal(r.op('ada', { t: 'result', no: 1, won: true, score, moves: encode(win) }, seconds * 1000), null);
  const res = r.net.races[0].results.ada;
  assert.equal(res.won, true);
  assert.equal(res.dropped, null);
  assert.equal(res.seconds, seconds);
  assert.equal(res.score, score);
  assert.equal(res.moves, win.length);
  assert.equal(r.op('ada', { t: 'result', no: 1, won: true, score, moves: encode(win) }), 'already finished');
});

test('a tampered result is dropped, with its reason: a win its moves don’t reach, a move that isn’t legal, a score too high', () => {
  const r = room();
  const seed = RACE.pickSeed('1', seededRng('tamper'));
  r.op('ada', { t: 'race', no: 1, mode: '1', seed });
  for (const p of ['bo', 'cy', 'di', 'ed']) r.op(p, { t: 'begin', no: 1 });
  const win = winFor('1', seed);
  r.op('bo', { t: 'result', no: 1, won: true, score: 9000, moves: encode(win.slice(0, 20)) }, 60000);
  r.op('cy', { t: 'result', no: 1, won: true, score: 9000, moves: `${encode(win.slice(0, 5))},t0f3,${encode(win.slice(5))}` });
  r.op('di', { t: 'result', no: 1, won: true, score: 999999, moves: encode(win) });
  r.op('ed', { t: 'result', no: 1, won: false, score: 0, moves: `${encode(win.slice(0, 10))},u,u` });
  const res = r.net.races[0].results;
  assert.match(res.bo.dropped, /claims a win its moves don’t reach/);
  assert.match(res.cy.dropped, /^move 6:/);
  assert.match(res.di.dropped, /claims 999999 points; its moves make \d+ at most/);
  assert.equal(res.ed.dropped, null, 'giving up after two undos is fine');
  assert.equal(res.ed.moves, 12, 'an undo counts as a move');
  const rows = board(r.net, r.net.races[0]);
  assert.deepEqual(rows.map((x) => x.status), ['out', 'dropped', 'dropped', 'dropped']);
});

test('the board: wins by time, then the rest by score; ranked by score, every finisher by score; racers in between', () => {
  const r = room();
  const seed = RACE.pickSeed('1', seededRng('board'));
  r.op('ada', { t: 'race', no: 1, mode: '1', seed });
  for (const [p, n] of [['ada', 'Ada'], ['bo', 'Bo'], ['cy', 'Cy'], ['di', 'Di']]) r.op(p, { t: 'name', name: n });
  const win = winFor('1', seed);
  r.op('ada', { t: 'begin', no: 1 });
  r.op('bo', { t: 'begin', no: 1 }, 20000);
  r.op('cy', { t: 'begin', no: 1 }, 5000);
  r.op('di', { t: 'begin', no: 1 });
  const end = win.reduce((st, m) => RACE.apply(st, m).state, RACE.start('1', seed));
  // Ada wins in 125 s, Bo in 100 s (he started 20 s later), Cy gives up; Di is still going
  r.op('ada', { t: 'result', no: 1, won: true, score: RACE.score(end, 125, true), moves: encode(win) }, 100000);
  r.op('bo', { t: 'result', no: 1, won: true, score: RACE.score(end, 100, true), moves: encode(win) });
  r.op('cy', { t: 'result', no: 1, won: false, score: 0, moves: encode(win.slice(0, 30)) });
  const rows = board(r.net, r.net.races[0], { live: (p) => (p === 'di' ? { home: 20, moves: 80 } : null), now: r.ts });
  assert.deepEqual(rows.map((x) => `${x.name} ${x.status}`), ['Bo won', 'Ada won', 'Cy out', 'Di racing']);
  assert.equal(rows[3].home, 20);
  r.op('cy', { t: 'rank', by: 'score' });
  assert.equal(r.net.settings.rank, 'score');
  const byScore = board(r.net, r.net.races[0]).map((x) => x.name);
  assert.deepEqual(byScore.slice(0, 2), ['Bo', 'Ada'], 'the faster win scores more');
});

test('a race’s moves leave the state once a dozen newer races have started; their results stay', () => {
  const r = room();
  const rng = seededRng('keep');
  r.op('ada', { t: 'race', no: 1, mode: '1', seed: RACE.pickSeed('1', rng) });
  r.op('ada', { t: 'begin', no: 1 });
  r.op('ada', { t: 'result', no: 1, won: false, score: 0, moves: 'd,d,d' });
  assert.equal(r.net.races[0].results.ada.trail, 'd,d,d');
  for (let no = 2; no <= 14; no++) r.op('bo', { t: 'race', no, mode: no % 2 ? '3' : '1', seed: RACE.pickSeed('1', rng) });
  assert.equal(r.net.races[0].results.ada.trail, null);
  assert.equal(r.net.races[0].results.ada.moves, 3);
  assert.equal(r.net.races.at(-1).mode, '1');
  assert.equal(r.net.settings.mode, '1', 'the room’s mode is the last race’s');
});
