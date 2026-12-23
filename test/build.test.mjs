// Mixed alloy belts, building over logistics, rows, taking finished goods, and the power summary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DT } from '../src/sim.js';
import { BUILD, OBJECTIVES } from '../src/data.js';
import { lay } from '../src/scenario.js';
import { statusOf } from '../src/guide.js';

const run = (s, sec, f) => { for (let i = 0; i < sec / DT; i++) { if (f) f(i); s.step(DT); } };
const fresh = () => { const s = new Sim(1337); s.cheat.noWaves = true; s.enemies = []; s.crates = []; s.drops = []; s.stock.iron = 500; s.stock.copper = 200; return s; };
const at = (s, x, y) => { s.player.x = x; s.player.y = y; s.player.vx = s.player.vy = 0; };
const free = (s, type, x, y, opt) => { const f = s.cheat.free; s.cheat.free = true; assert.equal(s.cmdBuild(type, x, y, 0, opt), null, type); s.cheat.free = f; return s.at(x, y); };
const total = (s, k) => { let n = (s.stock[k] || 0) + (s.player.bag[k] || 0); for (const b of s.buildings.values()) n += s.contents(b)[k] || 0; return n; };

// One belt carrying a repeating pattern of goods into a smelter at (30, 30), whose outlet belt runs to (outX, 30).
function alloyLine(pattern, home) {
  const s = fresh(); s.tech.metallurgy = true; s.cheat.free = true; lay(s, [[24, 30], [29, 30]]); const m = free(s, 'smelter', 30, 30), hq = s.hq();
  if (home) { lay(s, [[32, 30], [33, 30], [33, 34], [hq.x + 1, 34], [hq.x + 1, hq.y - 1]]); assert.equal(s.beltEnd(s.at(32, 30)).type, 'hq'); }
  s.cheat.free = false; const first = s.at(24, 30); let n = 0; const fed = {};
  return { s, m, fed, feed: () => { const k = pattern[n % pattern.length]; if (s.offer(first, k, 23, 30)) { n++; fed[k] = (fed[k] || 0) + 1; } } };
}

for (const [name, pattern] of [['twice as much scrap', ['scrap', 'scrap', 'coal']], ['four times as much coal', ['coal', 'coal', 'coal', 'coal', 'scrap']], ['long runs of one kind', [...Array(20).fill('scrap'), ...Array(20).fill('coal')]]])
  test('a mixed alloy belt with ' + name + ' never stops, and nothing is lost', () => {
    const { s, fed, feed } = alloyLine(pattern, true), start = { scrap: s.stock.scrap || 0, coal: s.stock.coal || 0 }; let mark = 0;
    run(s, 120, i => { if (i % 15 === 0) feed(); }); mark = s.stats.auto.alloy; assert.ok(mark >= 8, 'alloy after 120 s: ' + mark);
    run(s, 120, i => { if (i % 15 === 0) feed(); }); const made = s.stats.auto.alloy; assert.ok(made - mark >= 15, 'alloy in the second 120 s: ' + (made - mark));
    const all = total(s, 'alloy');
    for (const k of ['scrap', 'coal']) assert.equal(total(s, k) + all, start[k] + fed[k], k + ' adds up');
  });

test('surplus is only handed on when the outlet leads to the station', () => {
  const { s, m, feed } = alloyLine(['scrap', 'scrap', 'coal'], false); s.cheat.free = true; lay(s, [[32, 30], [36, 30]]); s.cheat.free = false; run(s, 60, i => { if (i % 15 === 0) feed(); });
  assert.ok([32, 33, 34, 35, 36].every(x => s.at(x, 30).items.every(i => i.i === 'alloy'))); assert.equal(m.jam.block, 'scrap'); assert.ok(m.jam.n > 1);
});

test('materials on lines of their own simply wait, nothing is sent away', () => {
  const s = fresh(), hq = s.hq(); s.tech.metallurgy = true; s.cheat.free = true; const m = free(s, 'smelter', 30, 30); lay(s, [[25, 30], [29, 30]]); lay(s, [[30, 26], [30, 29]]); lay(s, [[32, 30], [33, 30], [33, 34], [hq.x + 1, 34], [hq.x + 1, hq.y - 1]]); s.cheat.free = false;
  const scrap = s.stock.scrap || 0; run(s, 40, i => { if (i % 15 === 0) s.offer(s.at(25, 30), 'scrap', 24, 30); }); assert.equal(s.stock.scrap || 0, scrap); assert.equal(m.inv.scrap, s.invCap('alloy', 'scrap')); assert.match(statusOf(s, m)[0], /缺少煤|煤/);
  run(s, 30, i => { if (i % 15 === 0) s.offer(s.at(30, 26), 'coal', 30, 25); }); assert.ok(s.stats.auto.alloy > 3); assert.equal(s.stock.scrap || 0, scrap);
});

test('a circuit assembler on one mixed belt keeps going too', () => {
  const s = fresh(), hq = s.hq(); s.cheat.free = true; lay(s, [[24, 30], [29, 30]]); const g = free(s, 'generator', 36, 26); free(s, 'assembler', 30, 30, { recipe: 'circuit' }); lay(s, [[32, 30], [33, 30], [33, 34], [hq.x + 1, 34], [hq.x + 1, hq.y - 1]]); s.cheat.free = false; s.stats.auto = {};
  let n = 0; run(s, 150, i => { g.coal = 8; if (i % 15 === 0 && s.offer(s.at(24, 30), ['iron', 'iron', 'iron', 'copper'][n % 4], 23, 30)) n++; }); assert.ok(s.stats.auto.circuit >= 25, 'circuits ' + s.stats.auto.circuit);
});

test('a splitter right in front of the smelter neither stalls the line nor swallows the products', () => {
  for (const type of ['router', 'junction']) {
    const { s, feed } = alloyLine(['scrap', 'scrap', 'coal'], true); s.cheat.free = true; s.cmdRemove(29, 30); assert.equal(s.cmdBuild(type, 29, 30), null); s.cheat.free = false;
    run(s, 90, i => { if (i % 15 === 0) feed(); }); const half = s.stats.auto.alloy || 0; run(s, 60, i => { if (i % 15 === 0) feed(); }); assert.ok(s.stats.auto.alloy - half >= 8, `${type}: ${half} then ${s.stats.auto.alloy}`);
  }
});

test('chained splitters and crossings in front of the smelter do not take the products back', () => {
  for (const chain of [['router', 'router'], ['router', 'junction'], ['junction', 'router'], ['junction', 'junction'], ['router', 'router', 'junction']]) for (const gap of [15, 40]) {
    const { s, feed } = alloyLine(['scrap', 'scrap', 'coal'], true); s.cheat.free = true; chain.forEach((type, i) => { const x = 30 - chain.length + i; s.cmdRemove(x, 30); assert.equal(s.cmdBuild(type, x, 30), null); }); s.cheat.free = false;
    run(s, 90, i => { if (i % gap === 0) feed(); }); const half = s.stats.auto.alloy || 0; run(s, 60, i => { if (i % gap === 0) feed(); }); assert.ok(s.stats.auto.alloy - half >= 8, `${chain.join(' > ')} every ${gap} steps: ${half} then ${s.stats.auto.alloy}`);
  }
});

test('without the research a smelter says what is missing', () => {
  const s = fresh(), m = free(s, 'smelter', 30, 30); at(s, 29, 31); s.player.bag = { scrap: 1, core: 1 }; const w = s.cmdPut(m.id, 'scrap'); assert.match(w, /冶金学/); assert.doesNotMatch(s.cmdPut(m.id, 'core'), /冶金学/);
  const b = free(s, 'belt', 29, 30); b.items = [{ i: 'scrap', p: 1, e: 0 }]; run(s, 0.7); assert.match(statusOf(s, m)[0], /冶金学/); s.tech.metallurgy = true; assert.equal(s.cmdPut(m.id, 'scrap'), null);
});

test('buildings replace the logistics under them and give everything back', () => {
  const s = fresh(); lay(s, [[28, 30], [33, 30]]); s.at(30, 30).items = [{ i: 'core', p: 0.5, e: 0 }, { i: 'iron', p: 0, e: 0 }]; const iron = s.stock.iron, core = s.stock.core || 0;
  assert.equal(s.covers('smelter', 30, 30).length, 2); assert.equal(s.cmdBuild('smelter', 30, 30), null); assert.equal(s.at(31, 31).type, 'smelter'); assert.equal(s.stock.core, core + 1); assert.equal(s.stock.iron, iron - BUILD.smelter.cost.iron + 2 + 1);
  assert.equal(s.at(29, 30).type, 'belt'); assert.equal(s.at(32, 30).type, 'belt'); assert.equal([...s.buildings.values()].filter(b => b.y === 30 && b.items).length, 4);
  assert.equal(s.cmdBuild('generator', 31, 31), '已有建筑', 'machines never replace machines'); assert.equal(s.cmdBuild('belt', 30, 30), '已有建筑');
  s.stock.iron = 0; s.player.bag = {}; assert.equal(s.cmdBuild('smelter', 28, 30), '材料不足'); assert.equal(s.at(28, 30).type, 'belt', 'a refusal removes nothing');
});

test('goods on a belt survive its replacement by a junction', () => {
  const s = fresh(), b = free(s, 'belt', 30, 30); b.items = [{ i: 'core', p: 0.5, e: 0 }]; const core = s.stock.core || 0; assert.equal(s.cmdBuild('junction', 30, 30), null); assert.equal(s.stock.core, core + 1);
});

test('rebuilding leaves newer belts alone', () => {
  const s = fresh(), m = free(s, 'smelter', 30, 30); s.hurtBuilding(m, 1e6); assert.equal(s.ghosts.length, 1); free(s, 'belt', 30, 30); s.ghosts = [{ type: 'smelter', x: 30, y: 30, dir: 0 }]; at(s, 28, 30);
  assert.equal(s.cmdRebuild(), 0); assert.equal(s.at(30, 30).type, 'belt'); s.cmdRemove(30, 30); s.ghosts = [{ type: 'smelter', x: 30, y: 30, dir: 0 }]; assert.equal(s.cmdRebuild(), 1);
  assert.equal(s.whyNot('smelter', 34, 30, true, true), null); free(s, 'belt', 34, 30); assert.equal(s.whyNot('smelter', 34, 30, true, true), '已有建筑', 'a repair tower does not either');
});

test('rows are spaced by the size of the building and stop where the materials do', () => {
  const s = fresh(), c = BUILD.smelter.cost.iron; assert.deepEqual(s.planRow('smelter', 24, 30, 31, 31).map(q => [q.x, q.y, q.why]), [[24, 30, null], [26, 30, null], [28, 30, null], [30, 30, null]]);
  assert.deepEqual(s.planRow('smelter', 30, 34, 30, 30).map(q => q.y), [34, 32, 30]); assert.equal(s.planRow('wall', 24, 30, 24, 30).length, 1); assert.equal(s.planRow('salvager', 24, 30, 34, 30).length, 1);
  s.stock.iron = c * 2 + 3; s.player.bag = { iron: c - 3 }; const plan = s.planRow('smelter', 24, 30, 31, 30); assert.deepEqual(plan.map(q => q.why), [null, null, null, '材料不足']);
  let n = 0; for (const q of plan) if (!q.why && !s.cmdBuild('smelter', q.x, q.y)) n++; assert.equal(n, 3); assert.equal(s.stock.iron, 0);
  for (const type of Object.keys(BUILD)) if (!BUILD[type].hidden && type !== 'salvager') { const g = fresh(); g.cheat.free = true; for (const k in g.tech) g.tech[k] = true; const D = BUILD[type]; if (D.tech) g.tech[D.tech] = true; const p = g.planRow(type, 24, 30, 24 + D.size * 2, 30); assert.equal(p.length, 3, type); }
});

test('finished goods go into the backpack with one action, up to the weight limit', () => {
  const s = fresh(), m = free(s, 'smelter', 30, 30), a = free(s, 'assembler', 33, 30, { recipe: 'circuit' }); m.outs = { iron: 5, copper: 3 }; m.inv = { iron_ore: 0 }; a.out = 'circuit'; a.on = 4; at(s, 29, 31);
  assert.equal(s.cmdGrab(m.id), null); assert.deepEqual(s.player.bag, { iron: 5, copper: 3 }); assert.deepEqual(s.made(m), {}); assert.ok(s.cmdGrab(m.id)); assert.ok(s.cmdGrab(a.id), 'too far away');
  at(s, 32.5, 32.5); assert.equal(s.grabTarget(), a); s.player.bag = { coal: s.bagCap() - 2 }; s.player.hand = {}; assert.equal(s.cmdGrab(a.id), null); assert.equal(s.player.bag.circuit, 2); assert.equal(a.on, 2); assert.ok(s.cmdGrab(a.id)); assert.equal(a.on, 2);
});

test('miners give up their ore by hand', () => {
  const s = fresh(); let p = null; for (let y = 20; y < 32 && !p; y++) for (let x = 3; x < 16 && !p; x++) if (!s.whyNot('miner', x, y, true)) p = [x, y]; const m = free(s, 'miner', ...p); m.on = 3; at(s, p[0] - 0.5, p[1] + 1); assert.equal(s.cmdGrab(m.id), null); assert.equal(Object.values(s.player.bag).reduce((a, b) => a + b, 0), 3); assert.equal(m.on, 0);
});

test('the power summary separates what is drawn now from everything at work', () => {
  const s = fresh(), a = free(s, 'assembler', 30, 30), g = free(s, 'generator', 34, 30); free(s, 'assembler', 26, 30); g.coal = 5; run(s, 0.5); let u = s.powerUse(); assert.equal(u.full, 40); assert.deepEqual(u.list.map(q => q.slice(0, 2)), [['assembler', 2]]); assert.ok(Math.abs(u.list[0][2] - 4) < 1e-9);
  assert.equal(s.power.supply, 60); s.cmdRecipe(a.id, 'ammo'); a.inv.iron = 4; run(s, 0.5); u = s.powerUse(); assert.ok(Math.abs(u.list.reduce((n, q) => n + q[2], 0) - s.power.demand) < 1e-9); assert.ok(Math.abs(s.power.demand - 22) < 1e-9);
});

test('goals that only count automatic deliveries are marked', () => { assert.deepEqual(OBJECTIVES.map((o, i) => (o.auto ? i : -1)).filter(i => i >= 0), [0, 1, 3, 6, 9, 10]); });

test('sound cues are bounded and never saved', () => {
  const s = fresh(); s.in.fire = true; s.player.ammo = 20; run(s, 20); assert.ok(s.cues.length > 0 && s.cues.length <= 48); assert.equal('cues' in JSON.parse(s.serialize()), false); assert.deepEqual(Sim.load(s.serialize()).cues, []);
});
