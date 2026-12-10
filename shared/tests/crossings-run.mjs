// The crossing tests for the shuffle shows, for one deck size (crossings-52, -54 and -108.test.mjs import this, so the three run side by
// side): no card ever passes through another (crossings.mjs, every frame): no cuts, no pass-throughs, no parallel cards closer than 90% of
// a card's thickness, in every show, at High and Low, with and without the stage, from a squared deck and from a table at the end of a
// hand (tricks, a climbing game's fans, plays and held cards, Solitaire's columns), with two seeds; in Quick and Off; and skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { steppedClock, squaredPoses, endOfHandPoses, watchRun, crossed, sayCrossings, seededRng } from './crossings.mjs';

const clock = steppedClock();
const anim = await import('../src/render/anim.js');
const { shuffleShow, SHOWS, SHUFFLE_GROUP } = await import('../src/cards/shuffle.js');
const { stageFrame } = await import('../src/cards/choreo.js');
const { FELT_Y } = await import('../src/table/layout.js');

const SPOT = { x: 0.14, z: -0.06 };
const HIGH = { bend: true, edgeLight: true };
const LOW = { bend: false, edgeLight: false };
const stage = stageFrame({ position: new Vector3(0, FELT_Y + 1.2, 1.1), target: new Vector3(0, FELT_Y, 0) });
const TABLES = ['tricks', 'climbing', 'patience'];

function startPoses(count, start) {
  return start === 'squared' ? squaredPoses(count, SPOT) : endOfHandPoses(count, { kind: start, spot: SPOT });
}

function show(count, options, { start = 'squared', skipAt = Infinity } = {}) {
  const { poses, order } = startPoses(count, start);
  return watchRun(anim, clock, { poses, bendOn: !!options.quality?.bend, skipAt, group: SHUFFLE_GROUP },
    (deck) => shuffleShow(deck, order, { spot: SPOT, ...options, rng: seededRng(options.seed ?? 'show') }));
}

/** `levels`: which graphics levels this file runs ('high', 'low'); `rest`: also Quick, Off and skipping (108 cards splits in two files) */
export function crossingTests(count, { levels = ['high', 'low'], rest = true } = {}) {
  test(`${count} cards: no card passes through another in any show, at ${levels.join(' and ')}, with or without a stage, from a squared deck or a table`, async () => {
    const failures = [];
    let k = 0;
    for (const name of SHOWS) {
      for (const [q, quality] of [['high', HIGH], ['low', LOW]].filter(([q]) => levels.includes(q))) {
        for (const [where, st] of [['stage', stage], ['carpet', null]]) {
          // From a squared deck, and from one of the tables in turn, each with two seeds
          for (const start of ['squared', TABLES[k++ % TABLES.length]]) {
            for (const seed of ['show', 'second']) {
              const r = await show(count, { show: name, mode: 'full', quality, stage: st, seed }, { start });
              if (crossed(r)) failures.push(sayCrossings(`${name} ${q} ${where} from ${start} (${seed})`, r));
            }
          }
        }
      }
    }
    assert.deepEqual(failures, []);
  });

  if (!rest) return;
  test(`${count} cards: no card passes through another in Quick or Off`, async () => {
    const failures = [];
    for (const mode of ['quick', 'off']) {
      for (const start of ['squared', ...TABLES]) {
        for (const seed of ['show', 'second', 'third']) {
          const r = await show(count, { mode, quality: HIGH, stage, seed }, { start });
          if (crossed(r)) failures.push(sayCrossings(`${mode} from ${start} (${seed})`, r));
        }
      }
    }
    assert.deepEqual(failures, []);
  });

  test(`${count} cards: no card passes through another when a show is skipped`, async () => {
    const failures = [];
    for (const name of SHOWS) {
      for (const skipAt of [0.3, 0.9, 1.6, 3]) {
        const r = await show(count, { show: name, mode: 'full', quality: HIGH, stage }, { start: 'climbing', skipAt });
        if (crossed(r)) failures.push(sayCrossings(`${name} skipped at ${skipAt} s`, r));
      }
    }
    assert.deepEqual(failures, []);
  });
}
