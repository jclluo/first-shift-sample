import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.js';
import { playthrough } from './bot.mjs';

// Separate files so that node --test runs the seeds in parallel.
test('seed 1337 can be finished from a fresh start without cheats', () => {
  const s = new Sim(1337); playthrough(s, () => {});
  assert.ok(s.won); assert.ok(s.t > 15 * 60 && s.t < 50 * 60, 'length ' + Math.round(s.t / 60) + ' min');
});
