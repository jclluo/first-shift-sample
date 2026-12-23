// Backpack payment, handling goods by hand, material slots, mixed belts and filter warnings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DT } from '../src/sim.js';
import { BUILD } from '../src/data.js';
import { lay, makeGuided, makeScenario, makeYard } from '../src/scenario.js';

const run = (s, sec, f) => { for (let i = 0; i < sec / DT; i++) { if (f) f(i); s.step(DT); } };
const fresh = () => { const s = new Sim(1337); s.cheat.noWaves = true; s.enemies = []; s.crates = []; s.drops = []; s.tune.alertGain = 0; return s; };
const at = (s, x, y) => { s.player.x = x; s.player.y = y; s.player.vx = s.player.vy = 0; };
const placed = (s, type, x, y, opt) => { const f = s.cheat.free; s.cheat.free = true; assert.equal(s.cmdBuild(type, x, y, 0, opt), null, type); s.cheat.free = f; return s.at(x, y); };
const loot = (s, k, n) => { s.player.bag[k] = (s.player.bag[k] || 0) + n; };
const load = (b, items) => { b.items = items.map((i, n) => ({ i, p: 1 - n * 0.4, e: b.dir })); };
// Everything that exists of one item: stock, backpack, ground, belts and machines.
const total = (s, k) => { let n = (s.stock[k] || 0) + (s.player.bag[k] || 0); for (const d of s.drops) if (d.i === k) n += d.n; for (const b of s.buildings.values()) n += s.contents(b)[k] || 0; return n; };
const tidy = s => { for (const k in s.player.hand) assert.ok(s.player.hand[k] > 0 && s.player.hand[k] <= (s.player.bag[k] || 0), `hand ${k} ${s.player.hand[k]} of ${s.player.bag[k] || 0}`); };

test('building empties the backpack first and takes the rest from the station', () => {
  const s = fresh(), cost = BUILD.smelter.cost.iron; s.stock.iron = 100; loot(s, 'iron', 6);
  assert.deepEqual(s.split(BUILD.smelter.cost), [['iron', cost, 6, 100, 6]]);
  assert.equal(s.cmdBuild('smelter', 25, 30), null); assert.equal(s.player.bag.iron, undefined); assert.equal(s.stock.iron, 100 - (cost - 6));
  loot(s, 'iron', cost); const before = s.stock.iron; assert.equal(s.cmdBuild('smelter', 28, 30), null); assert.equal(s.stock.iron, before); assert.equal(s.player.bag.iron, undefined);
});

test('both sources together must cover the cost, and a refusal takes nothing', () => {
  const s = fresh(), n = BUILD.smelter.cost.iron; s.stock.iron = n - 5; loot(s, 'iron', 4);
  assert.equal(s.cmdBuild('smelter', 25, 30), '材料不足'); assert.equal(s.stock.iron, n - 5); assert.equal(s.player.bag.iron, 4);
  loot(s, 'iron', 1); assert.equal(s.cmdBuild('smelter', 25, 30), null); assert.equal(s.stock.iron, 0); assert.equal(s.player.bag.iron, undefined);
});

test('research, upgrades and overclocking also use the backpack, and refuse without taking anything', () => {
  const s = fresh(); s.stock.data = 1; loot(s, 'data', 2); assert.ok(s.cmdTech('metallurgy')); assert.equal(s.player.bag.data, 2); assert.equal(s.stock.data, 1);
  loot(s, 'data', 1); assert.equal(s.cmdTech('metallurgy'), null); assert.equal(s.player.bag.data, undefined); assert.equal(s.stock.data, 0); assert.equal(s.stats.manual.data, 3);
  loot(s, 'data', 2); loot(s, 'circuit', 3); s.stock.circuit = 2; assert.equal(s.cmdUpgrade('bag'), null); assert.equal(s.up.bag, 1); assert.equal(s.stock.circuit, 0); assert.equal(s.player.bag.circuit, undefined);
  s.tech.overclock = true; loot(s, 'catalyst', 3); const m = placed(s, 'smelter', 25, 30); assert.equal(s.cmdOverclock(m.id), null); assert.ok(m.oc); assert.equal(s.player.bag.catalyst, undefined); tidy(s);
});

test('looted cores spent on a building count towards the first raid, hand-taken ones do not', () => {
  const s = fresh(); Object.assign(s.stock, { iron: 200, copper: 100, core: 0 }); loot(s, 'core', 1);
  assert.equal(s.cmdBuild('assembler', 25, 30), null); assert.equal(s.stats.manual.core, 1); assert.equal(s.player.bag.core, undefined);
  s.addBag('core', true); assert.equal(s.cmdBuild('assembler', 28, 30), null); assert.equal(s.stats.manual.core, 1); tidy(s);
});

test('loot is banked at the station, goods taken by hand stay in the backpack', () => {
  const s = fresh(), b = placed(s, 'belt', 21, 38); load(b, ['core']); at(s, 20, 38); loot(s, 'core', 2);
  assert.equal(s.cmdTake(b.id, 'core'), null); assert.equal(s.player.bag.core, 3); const had = s.stock.core; assert.ok(s.nearHq());
  run(s, 3); assert.equal(s.stock.core, had + 2); assert.equal(s.player.bag.core, 1); assert.equal(s.stats.manual.core, 2); tidy(s);
  s.cmdStoreKit('core'); assert.equal(s.stock.core, had + 3); assert.equal(s.player.bag.core, undefined); assert.equal(s.stats.manual.core, 2); tidy(s);
});

test('dropping or losing the backpack does not turn hand-taken goods into loot', () => {
  const s = fresh(); at(s, 30, 30); s.addBag('iron', true); s.cmdDrop('iron'); assert.equal(s.player.bag.iron, undefined); run(s, 4); assert.equal(s.player.bag.iron, 1); assert.equal(s.player.hand.iron, 1);
  loot(s, 'core', 1); s.hurtPlayer(1e6, true); assert.deepEqual(s.player.hand, {}); run(s, 5); at(s, 30, 30); run(s, 0.3); assert.equal(s.player.hand.iron, 1); assert.equal(s.player.hand.core, undefined);
  const iron = s.stock.iron, core = s.stock.core; at(s, 19.5, 38); run(s, 2); assert.equal(s.stock.iron, iron); assert.equal(s.stock.core, core + 1); assert.equal(s.player.bag.iron, 1); tidy(s);
});

test('a beacon kit carried by hand leaves no trace after it is deployed', () => {
  const s = fresh(), a = placed(s, 'assembler', 30, 30, { recipe: 'relay_kit' }); a.out = 'relay_kit'; a.on = 1; at(s, 29, 31);
  assert.equal(s.cmdTake(a.id, 'relay_kit'), null); assert.equal(a.on, 0); assert.equal(s.player.bag.relay_kit, 1); s.startDeploy(1); assert.equal(s.player.bag.relay_kit, undefined); tidy(s);
});

test('belts can only be handled from close by, and never beyond the weight limit', () => {
  const s = fresh(), b = placed(s, 'belt', 30, 30); load(b, ['iron', 'iron']);
  at(s, 25, 30.5); assert.ok(s.cmdTake(b.id, 'iron')); loot(s, 'copper', 1); assert.ok(s.cmdPut(b.id, 'copper')); assert.equal(b.items.length, 2); assert.equal(s.player.bag.copper, 1);
  at(s, 26.7, 30.5); assert.equal(s.cmdTake(b.id, 'iron'), null); assert.equal(s.player.bag.iron, 1); assert.equal(b.items.length, 1);
  s.player.bag = { coal: s.bagCap() }; s.player.hand = {}; assert.ok(s.cmdTake(b.id, 'iron')); assert.equal(b.items.length, 1);
  s.player.bag = { coal: s.bagCap() - 1 }; load(b, ['iron', 'iron']); assert.equal(s.cmdTake(b.id, 'iron', 9), null); assert.equal(s.player.bag.iron, 1); assert.equal(b.items.length, 1); assert.ok(s.cmdTake(b.id, 'core'));
});

test('putting goods on a belt keeps them spaced and in order until it is full', () => {
  const s = fresh(); lay(s, [[30, 30], [34, 30]]); const b = s.at(32, 30); at(s, 32, 32); loot(s, 'iron', 9); let n = 0;
  while (n < 9 && !s.cmdPut(b.id, 'iron')) n++;
  assert.ok(n >= 2 && n <= 3, 'fits ' + n); assert.equal(s.player.bag.iron, 9 - n); for (let k = 1; k < b.items.length; k++) assert.ok(b.items[k - 1].p - b.items[k].p >= 0.4 - 1e-9);
  assert.ok(s.cmdPut(b.id, 'core')); run(s, 5); assert.equal(s.at(34, 30).items[0].i, 'iron');
});

test('random handling neither creates nor destroys goods', () => {
  const s = fresh(); s.tech.metallurgy = true; s.stock.iron = 500; lay(s, [[24, 30], [29, 30]]); const m = placed(s, 'smelter', 30, 30), a = placed(s, 'assembler', 26, 32, { recipe: 'circuit' }), g = placed(s, 'generator', 22, 32);
  const things = [m, a, g, ...[...s.buildings.values()].filter(b => b.items && b.y === 30)], kinds = ['scrap', 'data', 'core', 'catalyst']; at(s, 27, 31.4); for (const k of kinds) loot(s, k, 2);
  const start = kinds.map(k => total(s, k)); let moved = 0;
  for (let i = 0; i < 1500; i++) { const b = things[s.ri(0, things.length - 1)], k = kinds[s.ri(0, 3)]; if (!(s.rand() < 0.5 ? s.cmdTake(b.id, k, s.ri(1, 3)) : s.cmdPut(b.id, k))) moved++; if (s.rand() < 0.02) s.cmdDrop(k); s.step(DT); tidy(s); assert.ok(s.bagW() <= s.bagCap()); }
  assert.ok(moved > 50, 'moved ' + moved); assert.deepEqual(kinds.map(k => total(s, k)), start);
});

test('machines take and give goods by hand, one slot per material', () => {
  const s = fresh(), a = placed(s, 'assembler', 30, 30, { recipe: 'circuit' }); at(s, 29, 31); s.player.bag = {}; loot(s, 'copper', 9);
  const cap = s.invCap('circuit', 'copper'); let n = 0; while (!s.cmdPut(a.id, 'copper')) n++; assert.equal(n, cap); assert.equal(a.inv.copper, cap);
  loot(s, 'iron', 1); assert.equal(s.cmdPut(a.id, 'iron'), null, 'a full copper slot must not block iron'); assert.equal(a.inv.iron, 1);
  loot(s, 'coal', 1); assert.ok(s.cmdPut(a.id, 'coal')); assert.equal(s.player.bag.coal, 1); assert.equal(s.cmdTake(a.id, 'copper', 2), null); assert.equal(a.inv.copper, cap - 2); tidy(s);
});

test('a blocked smelter product does not stop the other one', () => {
  const s = fresh(), m = placed(s, 'smelter', 30, 30); m.outs.iron = 8; m.inv = { iron_ore: 2, copper_ore: 4 }; run(s, 6);
  assert.equal(m.outs.copper, 4); assert.equal(m.outs.iron, 8); assert.equal(m.inv.copper_ore, 0); assert.equal(m.inv.iron_ore, 2);
  placed(s, 'belt', 32, 30); lay(s, [[32, 30], [38, 30]]); run(s, 2); const got = new Set([...s.buildings.values()].filter(b => b.items && b.y === 30).flatMap(b => b.items.map(i => i.i))); assert.deepEqual([...got].sort(), ['copper', 'iron']);
});

test('a full slot at the belt head lets the next needed item through', () => {
  const s = fresh(), a = placed(s, 'assembler', 30, 30, { recipe: 'circuit' }), b = placed(s, 'belt', 29, 30); a.inv.copper = s.invCap('circuit', 'copper'); load(b, ['copper', 'iron']); run(s, 0.2);
  assert.equal(a.inv.iron || (a.cur ? 1 : 0), 1); assert.equal(a.st === 'noin' && !!a.jam, false);
});

test('a machine names the item that blocks its belt and the one it is missing', () => {
  const s = fresh(), a = placed(s, 'assembler', 30, 30, { recipe: 'circuit' }), b = placed(s, 'belt', 29, 30); a.inv.copper = s.invCap('circuit', 'copper'); load(b, ['copper', 'copper', 'copper']); run(s, 1.2);
  assert.equal(b.items.length, 3); assert.equal(a.jam.block, 'copper'); assert.equal(a.jam.need, 'iron'); assert.ok(a.jam.full);
  load(b, ['coal', 'coal', 'coal']); run(s, 1.2); assert.equal(a.jam.block, 'coal'); assert.ok(!a.jam.full);
  at(s, 28, 32); assert.equal(s.cmdTake(b.id, 'coal', 3), null); load(b, ['iron']); run(s, 1.2); assert.equal(a.jam, null);
});

test('a smelter waiting for coal names the scrap that blocks its belt', () => {
  const s = fresh(); s.tech.metallurgy = true; const m = placed(s, 'smelter', 30, 30), b = placed(s, 'belt', 29, 30); m.inv.scrap = s.invCap('alloy', 'scrap'); load(b, ['scrap', 'scrap', 'scrap']); run(s, 1.2);
  assert.ok(m.jam, 'jam reported'); assert.equal(m.jam.block, 'scrap'); assert.equal(m.jam.need, 'coal');
});

test('filter warnings follow the total including spares, and clear on thawed ground', () => {
  const s = fresh(), p = s.player; s.cheat.god = true; at(s, 39, 19); p.air = 45; p.filter = 3; run(s, 0.1); assert.equal(p.airStage, 0); assert.ok(Math.abs(p.airRef - 90) < 1, 'ninety seconds in all');
  // Just beyond the edge of the thawed ground, so that the walk back never triggers a warning early.
  at(s, 45, 19); assert.equal(s.clean(p.x, p.y), false); const seen = {}, said = s.evN; run(s, 40, () => {}); assert.equal(s.evN, said, 'nothing is said while plenty is left'); run(s, 55, () => { const pct = s.airTotal() / p.airRef; if (!(p.airStage in seen)) seen[p.airStage] = pct; });
  assert.ok(!s.events.some(e => /过半/.test(e.msg))); for (const [k, v] of [[1, 0.5], [2, 0.25], [3, 0.1]]) assert.ok(Math.abs(seen[k] - v) < 0.02, `stage ${k} at ${seen[k]}`);
  at(s, 39, 19); run(s, 0.1); assert.equal(p.airStage, 0);
});

test('far from thawed ground the evacuation warning comes earlier', () => {
  const s = fresh(), p = s.player; s.cheat.god = true; at(s, 74, 22); p.filter = 0; const back = s.airInfo().back; assert.ok(back > 4, 'walk ' + back);
  // Well above 50 % of what the player set out with, so only the walking time can trigger these.
  p.air = back * 3 + 10; p.airRef = p.air; run(s, 0.1); assert.equal(p.airStage, 0); p.air = p.airRef = back * 1.4 + 4; run(s, 0.1); assert.equal(p.airStage, 2); p.air = p.airRef = back + 1; run(s, 0.1); assert.equal(p.airStage, 3);
});

test('the way back leads to the nearest thawed ground, not always to the station', () => {
  const s = fresh(); at(s, 60, 45); const far = s.wayBack().dist; s.claim(1); const near = s.wayBack(); assert.ok(near.dist < far && near.dist >= 0, near.dist + ' < ' + far); assert.ok(near.y < 45 || near.dist === 0);
});

test('the rig speeds up and brakes briefly, and stops dead at a wall', () => {
  const s = fresh(), p = s.player, v = () => Math.hypot(p.vx, p.vy); at(s, 25, 38); s.in.mx = 1; s.step(DT); const first = v(); assert.ok(first > 0 && first < 3, 'first frame ' + first); run(s, 0.2); assert.ok(Math.abs(v() - 5.6) < 0.05, 'full speed ' + v());
  s.in.mx = 0; s.step(DT); assert.ok(v() > 0 && v() < 5.6); run(s, 0.2); assert.equal(v(), 0); s.in.mx = -1; at(s, 3, 60); run(s, 1); assert.equal(p.vx, 0);
});

test('backpack, hand-taken goods and machine slots survive saving', () => {
  const s = fresh(), m = placed(s, 'smelter', 30, 30); m.outs = { iron: 3, copper: 2 }; s.addBag('iron', true); loot(s, 'core', 1); s.player.airStage = 1; const j = s.serialize(), l = Sim.load(j);
  assert.equal(l.serialize(), j); assert.deepEqual(l.player.hand, { iron: 1 }); assert.deepEqual(l.at(30, 30).outs, { iron: 3, copper: 2 });
  // A v0.1 save has one shared smelter output and no record of hand-taken goods.
  const o = JSON.parse(j); o.player = o.players[0]; for (const k of ['players', 'squad', 'squadNext', 'helper']) delete o[k]; delete o.player.hand; delete o.player.vx; const q = o.b.find(b => b.id === m.id); delete q.outs; q.out = 'iron'; q.on = 4; const old = Sim.load(JSON.stringify(o)); assert.equal(old.at(30, 30).outs.iron, 4); run(old, 2); assert.ok(Number.isFinite(old.player.x));
});

test('first times are kept once, and saves without them stay without', () => {
  const s = fresh(); run(s, 3); s.mark('claim:1'); const t = s.metrics.first.claim; assert.equal(t, 3); run(s, 3); s.mark('claim:2'); s.mark('death'); assert.deepEqual(s.metrics.first, { claim: 3, offline: 6 });
  const o = JSON.parse(s.serialize()); delete o.metrics.first; const q = Sim.load(JSON.stringify(o)); q.mark('claim:1'); assert.equal(q.metrics.first, undefined);
});

test('the way back is estimated from distance and load', () => {
  const s = fresh(); at(s, 55, 17); const a = s.airInfo(); assert.ok(a.back > 0 && a.back < a.sec); loot(s, 'iron', 18); const b = s.airInfo(); assert.ok(b.back > a.back); assert.equal(Math.round(b.sec), Math.round(a.sec));
  // Following the arrow takes as long as the panel says, also around walls and from the far end of the map.
  for (const [x, y] of [[55, 17], [60, 30], [62, 57], [100, 36]]) for (const n of [0, 18]) {
    const w = fresh(); at(w, x + 0.5, y + 0.5); if (n) loot(w, 'iron', n); const est = w.airInfo().back; let t = 0;
    for (; t < 60 && !w.clean(w.player.x, w.player.y); t += DT) { const h = w.airInfo(), l = Math.hypot(h.x - w.player.x, h.y - w.player.y) || 1; w.in.mx = (h.x - w.player.x) / l; w.in.my = (h.y - w.player.y) / l; w.step(DT); }
    assert.ok(Math.abs(t - est) < 0.8, `${x},${y} load ${n}: walked ${t.toFixed(1)} s, estimated ${est.toFixed(1)} s`);
  }
});

test('prepared scenarios start their own record at zero and name themselves', () => {
  for (const [s, mode] of [[makeGuided(7), 'guided'], [new Sim(7), 'plain'], [makeScenario(1), 'scenario 2'], [makeScenario(2), 'scenario 3'], [makeYard(0), 'yard 0'], [makeYard(2), 'yard 2']]) {
    assert.deepEqual([s.metrics.mode, s.metrics.first, s.metrics.timeline, s.played()], [mode, {}, [], 0]); s.cheat.god = s.cheat.noWaves = true; run(s, 5); assert.equal(s.metrics.first.claim, undefined, mode);
    s.openCrate(s.crates[0]); assert.equal(s.metrics.first.crate, 5, mode); const t = Sim.load(s.serialize()); assert.equal(t.metrics.first.crate, 5); assert.equal(t.played(), s.played());
  }
});
