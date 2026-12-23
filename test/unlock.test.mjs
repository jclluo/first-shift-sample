// The guided start: six stages, buildings and panels opening one by one, and the way out of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DT } from '../src/sim.js';
import { BUILD } from '../src/data.js';
import { makeGuided, makeScenario, makeYard } from '../src/scenario.js';
import { guide, stageOf } from '../src/guide.js';
import { UNLOCK_AT, newlyOpen, showBuild, showItem, showPanel } from '../src/unlock.js';
import { COPY } from '../src/copy.js';
import { playthrough } from './bot.mjs';

const shown = s => Object.keys(BUILD).filter(k => showBuild(s, k));
const PANELS = ['map', 'power', 'wave', 'tech'];

test('a guided run starts with one building and no factory panels', () => {
  const s = makeGuided(1337);
  assert.deepEqual(shown(s), ['belt']); assert.deepEqual(PANELS.filter(k => showPanel(s, k)), []); assert.equal(showItem(s, 'iron'), true); assert.equal(showItem(s, 'circuit'), true); assert.equal(showItem(s, 'coal'), false);
});

test('every objective opens a few buildings, and all that need no research are open before the first raid', () => {
  const s = makeGuided(1337); let before = shown(s);
  for (let o = 1; o <= 5; o++) { s.obj = o; const now = shown(s), fresh = now.filter(k => !before.includes(k)); assert.deepEqual(fresh.sort(), newlyOpen(o - 1, o).sort()); assert.ok(fresh.length <= 4, `${o}: ${fresh}`); before = now; }
  assert.deepEqual(before, Object.keys(BUILD).filter(k => !BUILD[k].hidden && !BUILD[k].tech)); assert.deepEqual(PANELS.filter(k => !showPanel(s, k)), []);
  for (const k of Object.keys(UNLOCK_AT)) assert.ok(BUILD[k] && !BUILD[k].tech, k);
});

test('other ways into the game hide nothing', () => {
  for (const s of [new Sim(1337), makeScenario(0), makeScenario(2), makeYard(0)]) { assert.equal(stageOf(s), -1); assert.ok(shown(s).includes('gun') && shown(s).includes('assembler')); assert.ok(PANELS.every(k => showPanel(s, k))); }
});

test('first stage: walk over the plates, open the backpack, then the belt is next', () => {
  const s = makeGuided(1337), p = s.player; let g = guide(s, {}); assert.deepEqual([stageOf(s), g.cur, g.steps], [0, 0, COPY.steps.pack]);
  const [x, y] = [g.at[0] + 0.5, g.at[1] + 0.5]; for (let i = 0; i < 60 * 20 && !s.learn.picked; i++) { s.in.mx = Math.sign(Math.round(x - p.x)) || (x - p.x); s.in.my = Math.sign(Math.round(y - p.y)) || (y - p.y); s.step(DT); }
  s.in.mx = s.in.my = 0; assert.ok(s.learn.picked, 'picked up'); assert.ok(p.bag.iron > 0); g = guide(s, {}); assert.deepEqual([stageOf(s), g.cur, g.ui], [0, 1, 'bag']);
  s.learn.bag = true; g = guide(s, {}); assert.equal(stageOf(s), 1); assert.deepEqual([g.ui, g.cur], ['belt', 0]); assert.ok(g.ghosts.length);
});

test('skipping opens everything and removes the steps, and both survive a save', () => {
  const s = makeGuided(1337); s.learn.picked = true; const kept = Sim.load(s.serialize()); assert.equal(kept.guided, true); assert.equal(kept.learn.picked, true); assert.equal(stageOf(kept), stageOf(s));
  s.guided = false; const t = Sim.load(s.serialize()); for (const q of [s, t]) { assert.equal(stageOf(q), -1); assert.ok(shown(q).includes('gun')); assert.ok(showPanel(q, 'tech')); }
});

test('a complete guided run is winnable, its stages only move forward and never ask for something closed', () => {
  const s = makeGuided(1337), seen = []; s.learn.picked = s.learn.bag = true;
  const step = s.step.bind(s); let n = 0;
  s.step = dt => { step(dt); if (n++ % 10) return; const st = stageOf(s); if (st !== seen[seen.length - 1]) seen.push(st); const g = guide(s, {}); if (g) { assert.ok(g.steps[g.cur], `stage ${g.stage} step ${g.cur}`); if (g.ui && g.ui !== 'bag') assert.ok(showBuild(s, g.ui), g.ui); } };
  playthrough(s, () => {}); assert.ok(s.won);
  const f = s.metrics.first; assert.ok(f.crate > 0 && f.crate < f.autoLoot && f.claim < f.autoLoot, JSON.stringify(f)); assert.deepEqual(Sim.load(s.serialize()).metrics.first, f);
  // The bot may have its guns ready, or its cores at home, before that objective comes up, so these two stages may be skipped.
  assert.deepEqual(seen.filter(q => q !== 4 && q !== 5), [1, 2, 3, -1]);
});
