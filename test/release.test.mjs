// Release-mode flag, bugfix contracts, and save sanitization checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEV } from '../src/flags.js';
import { Sim } from '../src/sim.js';
import { TUNE_DEF } from '../src/data.js';

test('flags.js defaults DEV to true for dev build and unit tests', () => {
  assert.equal(DEV, true);
});

test('ui.js fixes settings volume handler and guards developer hooks behind DEV', () => {
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  assert.ok(!ui.includes('volume(act,'), 'volume bug must be fixed');
  assert.ok(ui.includes('volume(a, +v)'), 'volume handler uses action parameter a');
  assert.ok(ui.includes("import { DEV } from './flags.js'"), 'ui.js imports DEV flag');
  assert.ok(ui.includes('if (DEV) window.FL = app;'), 'window.FL guarded by DEV');
});

test('style.css hides cursor during dive, ride, and disembark', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  for (const sel of ['body.dive', 'body.ride', 'body.disembark']) {
    assert.ok(css.includes(sel) && /body\.dive[\s\S]*cursor:none/.test(css), sel + ' hides cursor');
  }
});

test('Sim.load preserves cheat/tune in dev mode and guards release cleanup behind !DEV', () => {
  const s = new Sim(42);
  s.cheat.god = true;
  s.tune.minerRate = 4;
  const loaded = Sim.load(s.serialize());
  assert.equal(loaded.cheat.god, true);
  assert.equal(loaded.tune.minerRate, 4);
  const src = readFileSync(new URL('../src/sim.js', import.meta.url), 'utf8');
  assert.match(src, /if \(!DEV\) \{[\s\S]*s\.cheat = \{[\s\S]*for \(const k in TUNE_DEF\) s\.tune\[k\] = TUNE_DEF\[k\]\[0\];/);
  assert.equal(TUNE_DEF.minerRate[0], 1);
});
