// The pause gate (prompt 2's issue 3): a pause with the pause screen or a panel up waits for Resume; a pause left behind with the table
// showing and nothing on screen to end it (a sheet's Back that forgot to resume) resumes at the next gate, and says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Controller } from '../src/game/controller.js';

const app = (screen) => ({ screen, table: {}, actions: { cancel() {} } });
const settled = (promise) => Promise.race([promise.then(() => true), new Promise((r) => setTimeout(() => r(false), 30))]);

test('a pause with the pause screen up waits for Resume', async () => {
  const c = new Controller(app('paused'));
  c.pause();
  const gate = c.gate();
  assert.equal(await settled(gate), false, 'still waiting');
  c.resume();
  assert.equal(await settled(gate), true);
});

test('a pause with nothing on screen to end it resumes at the next gate, with an error logged', async () => {
  const c = new Controller(app('playing'));
  const logged = [];
  const error = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    c.pause();
    assert.equal(await settled(c.gate()), true);
    assert.equal(c.paused, false);
    assert.equal(logged.length, 1);
  } finally {
    console.error = error;
  }
});
