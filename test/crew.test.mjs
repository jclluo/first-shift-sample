// Construction crew: range, build times, payment, cancelling, belts through planned belts, save games.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DT } from '../src/sim.js';
import { BUILD } from '../src/data.js';

const run = (s, sec) => { for (let i = 0; i < Math.round(sec / DT); i++) s.step(DT); };
function fresh() {
  const s = new Sim(1337); s.cheat.noWaves = true; s.enemies = []; s.crates = []; s.drops = [];
  Object.assign(s.stock, { iron: 500, copper: 200, core: 5 }); Object.assign(s.player, { x: 30, y: 31 }); s.tune.minerRate = 0; return s;
}
const type = (s, x, y) => (s.at(x, y) || {}).type;
const belt = (s, a, b) => s.cmdPlanBelt(s.planBelt(s.route(...a, ...b), 'belt'));

test('a plan takes nothing until work starts, then becomes a building with the same id', () => {
  const s = fresh(); assert.equal(s.cmdPlan('smelter', 30, 28), null); const id = s.plans[0].id;
  assert.equal(s.stock.iron, 500); assert.equal(s.at(30, 28), undefined);
  run(s, 0.3); assert.equal(s.stock.iron, 485); assert.equal(s.planState(s.plans[0])[0], 'building'); assert.equal(s.at(30, 28), undefined);
  run(s, BUILD.smelter.time); assert.equal(type(s, 30, 28), 'smelter'); assert.equal(s.at(30, 28).id, id); assert.equal(s.plans.length, 0); assert.equal(s.stock.iron, 485);
});

test('two drones work at once, the rest waits in line', () => {
  const s = fresh(); for (let i = 0; i < 4; i++) s.cmdPlan('generator', 26 + i * 2, 28);
  run(s, 0.5); assert.equal(s.plans.filter(p => p.by >= 0).length, 2); assert.equal(s.stock.iron, 500 - 30); assert.deepEqual(s.planState(s.plans[3]), ['queued', 3]);
  run(s, BUILD.generator.time + 0.4); assert.equal(s.countBuildings(b => b.type === 'generator'), 2);
  run(s, BUILD.generator.time + 0.5); assert.equal(s.countBuildings(b => b.type === 'generator'), 4);
});

test('belts are close to instant', () => {
  const s = fresh(), n = belt(s, [24, 33], [36, 33]); assert.equal(n, 13); run(s, 0.8); assert.equal(s.plans.length, 0); assert.equal(type(s, 36, 33), 'belt'); assert.equal(s.stock.iron, 487);
});

test('out of range a plan waits and starts once the player comes closer', () => {
  const s = fresh(); s.player.x = 16; assert.equal(s.cmdPlan('smelter', 33, 31), null); assert.equal(s.planState(s.plans[0])[0], 'tooFar');
  run(s, 5); assert.equal(s.at(33, 31), undefined); assert.equal(s.stock.iron, 500); s.player.x = 28; run(s, 4); assert.equal(type(s, 33, 31), 'smelter');
});

test('walking away pauses the work without losing progress or materials', () => {
  const s = fresh(); s.cmdPlan('assembler', 30, 28); run(s, 2); const left = s.plans[0].left; assert.ok(left < 2); s.player.x = 12; run(s, 2);
  assert.equal(s.plans[0].by, -1); assert.ok(Math.abs(s.plans[0].left - left) < 0.1); assert.equal(s.stock.iron, 480); s.player.x = 30; run(s, left + 1.5); assert.equal(type(s, 30, 28), 'assembler'); assert.equal(s.stock.iron, 480);
});

test('cancelling refunds everything, before, during and for the whole list', () => {
  const s = fresh(), before = JSON.stringify([s.stock.iron, s.stock.copper, s.stock.core]), now = () => JSON.stringify([s.stock.iron, s.stock.copper, s.stock.core]);
  s.cmdPlan('assembler', 30, 28); s.cmdPlan('assembler', 33, 28); s.cmdPlan('assembler', 36, 28); run(s, 1); assert.notEqual(now(), before);
  assert.equal(s.cmdTear(31, 29), null); assert.equal(s.plans.length, 2); assert.equal(s.cmdClearPlans(), 2); assert.equal(now(), before); run(s, 3); assert.equal(s.countBuildings(b => b.type === 'assembler'), 0); assert.ok(s.crew.every(c => !c.job));
});

test('without materials a plan waits and does not hold up what can be paid', () => {
  const s = fresh(); s.stock.core = 0; s.cmdPlan('assembler', 30, 28); s.cmdPlan('smelter', 33, 28); run(s, 3.2);
  assert.equal(type(s, 33, 28), 'smelter'); assert.equal(s.planState(s.plans[0])[0], 'noMaterial'); s.player.bag = { core: 1 }; run(s, 4.2); assert.equal(type(s, 30, 28), 'assembler'); assert.ok(!s.player.bag.core, 'the backpack pays as well');
});

test('machines planned over belts leave them running until the work is done', () => {
  const s = fresh(); for (let x = 28; x < 34; x++) s.cmdBuild('belt', x, 30, 0); const iron = s.stock.iron; s.cmdPlan('smelter', 30, 30); run(s, 1); assert.equal(type(s, 30, 30), 'belt');
  run(s, 2.2); assert.equal(type(s, 30, 30), 'smelter'); assert.equal(s.stock.iron, iron - 15 + 2);
});

test('lines cross and join belts that are only planned', () => {
  const s = fresh(); s.player.x = 12; belt(s, [28, 30], [34, 30]); belt(s, [31, 27], [31, 33]); assert.equal(s.planAt(31, 30).type, 'junction');
  belt(s, [33, 30], [33, 33]); assert.equal(s.planAt(33, 30).type, 'router'); assert.equal(s.cmdPlan('smelter', 35, 30), null); assert.equal(s.route(35, 27, 35, 30).length, 4); assert.equal(s.cmdPlan('gun', 35, 30), s.whyPlan('gun', 35, 30)); assert.ok(s.whyPlan('gun', 35, 30));
  s.player.x = 30; run(s, 5); assert.equal(s.plans.length, 0); assert.equal(type(s, 31, 30), 'junction'); assert.equal(type(s, 33, 30), 'router'); assert.equal(type(s, 35, 30), 'smelter');
});

test('turning a belt costs nothing', () => {
  const s = fresh(); s.cmdBuild('belt', 30, 30, 0); const iron = s.stock.iron; s.cmdPlan('belt', 30, 30, 1); run(s, 0.4); assert.equal(s.at(30, 30).dir, 1); assert.equal(s.stock.iron, iron); assert.equal(s.plans.length, 0);
});

test('the preview tells far cells from missing materials', () => {
  const s = fresh(); s.stock.iron = 45; s.player.bag = {}; const row = s.planLine('smelter', 24, 28, 32, 28); assert.equal(row.length, 5); assert.deepEqual(row.map(q => q.short), [false, false, false, true, true]); assert.ok(row.every(q => !q.why && !q.far));
  s.cmdPlan('smelter', 24, 33); assert.deepEqual(s.planLine('smelter', 24, 28, 32, 28).map(q => q.short), [false, false, true, true, true], 'waiting plans count'); assert.ok(s.planLine('smelter', 14, 31, 14, 31)[0].far);
});

test('taking down is limited to the same range', () => {
  const s = fresh(); s.cmdBuild('smelter', 30, 28); s.player.x = 12; assert.ok(s.cmdTear(30, 28)); assert.equal(type(s, 30, 28), 'smelter'); s.player.x = 28; assert.equal(s.cmdTear(30, 28), null); assert.equal(s.at(30, 28), undefined);
});

test('destroyed buildings can be planned again with their settings', () => {
  const s = fresh(); s.cmdBuild('assembler', 30, 28, 0, { recipe: 'ammo' }); s.hurtBuilding(s.at(30, 28), 1e6); assert.equal(s.ghosts.length, 1); assert.equal(s.cmdPlanGhosts(), 1); assert.equal(s.cmdPlanGhosts(), 0);
  run(s, 4); assert.equal(s.at(30, 28).recipe, 'ammo'); assert.equal(s.ghosts.length, 0);
});

test('nothing is built while the player is down or in frozen land', () => {
  const s = fresh(); s.cmdPlan('smelter', 30, 28); s.player.dead = 3; run(s, 1); assert.equal(s.plans[0].paid, null); s.player.dead = 0; Object.assign(s.player, { x: 30, y: 31, hp: 100 }); run(s, 3); assert.equal(type(s, 30, 28), 'smelter');
  s.cmdPlan('smelter', 38, 19); Object.assign(s.player, { x: 45, y: 19 }); s.cheat.god = true; run(s, 1); assert.equal(s.plans[0].paid, null);
});

test('plans and half finished work survive a save, and older saves load', () => {
  const s = fresh(); s.cmdPlan('assembler', 30, 28, 0, { recipe: 'ammo' }); s.cmdPlan('smelter', 12, 28); run(s, 1.5); const t = Sim.load(s.serialize()); assert.equal(t.plans.length, 2); assert.ok(t.planAt(30, 28)); run(t, 3); assert.equal(t.at(30, 28).recipe, 'ammo'); assert.equal(t.stock.iron, s.stock.iron);
  const o = JSON.parse(fresh().serialize()); delete o.plans; delete o.crew; delete o.tune.crew; delete o.tune.buildRange; delete o.tune.buildTime; const old = Sim.load(JSON.stringify(o)); old.cmdPlan('smelter', 30, 28); run(old, 3.2); assert.equal(old.at(30, 28).type, 'smelter');
});

test('random planning, cancelling and walking never creates or loses materials', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const s = new Sim(seed); s.cheat.noWaves = true; s.enemies = []; s.crates = []; s.drops = []; s.tune.minerRate = 0; Object.assign(s.stock, { iron: 900, copper: 600, core: 40, ammo: 200 }); for (const b of [...s.buildings.values()]) if (!BUILD[b.type].hidden) s.cmdRemove(b.x, b.y);
    let q = seed * 7919; const R = n => (q = (q * 48271) % 2147483647) % n, kinds = ['belt', 'junction', 'router', 'smelter', 'assembler', 'gun', 'wall', 'miner', 'unloader'];
    const total = () => { const o = { iron: 0, copper: 0, core: 0 }, add = (c, n = 1) => { for (const k in o) o[k] += (c[k] || 0) * n; }; add(s.stock); add(s.player.bag); for (const p of s.plans) if (p.paid) add(p.paid); for (const b of s.buildings.values()) { add(BUILD[b.type].cost); add(s.contents(b)); } return o; };
    // Off: the emergency iron supply. Ammunition is left out, the station hands it to the player.
    s.everySecond = () => {}; const before = total();
    for (let i = 0; i < 400; i++) {
      const x = 22 + R(16), y = 24 + R(14), a = R(10);
      if (a < 4) s.cmdPlan(kinds[R(kinds.length)], x, y, R(4)); else if (a < 6) { const path = s.route(x, y, 22 + R(16), 24 + R(14)); if (path) s.cmdPlanBelt(s.planBelt(path, 'belt')); }
      else if (a < 7) s.cmdTear(x, y); else if (a < 8) Object.assign(s.player, { x: 14 + R(24), y: 26 + R(12) }); else if (a === 8 && i % 5 === 0) s.cmdClearPlans();
      run(s, 0.05 + R(20) / 10); for (const c of s.crew) if (c.job) assert.ok(s.planOf(c.job)); assert.ok(new Set(s.crew.map(c => c.job).filter(Boolean)).size === s.crew.filter(c => c.job).length, 'one drone per job');
    }
    s.cmdClearPlans(); assert.deepEqual(total(), before, 'seed ' + seed);
    for (const b of s.buildings.values()) { const n = BUILD[b.type].size; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) assert.equal(s.at(b.x + i, b.y + j), b, 'no overlaps'); }
  }
});
