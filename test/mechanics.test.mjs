import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DT, zoneAt } from '../src/sim.js';
import { ZONES, NODES, BUILD, ITEMS, RECIPES, TECH, MAP_W, MAP_H } from '../src/data.js';
import { lay, layRoute, makeScenario } from '../src/scenario.js';
import { COPY } from '../src/copy.js';

const run = (s, sec) => { for (let i = 0; i < sec / DT; i++) s.step(DT); };
const quiet = (seed = 1337) => { const s = new Sim(seed); s.cheat.noWaves = true; s.cheat.free = true; return s; };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: got ${a}, expected ${b} ± ${tol}`);

test('every point of interest is reachable on 60 seeds', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const s = new Sim(seed), r = s.floodFrom(20, 38), ok = (x, y) => r[Math.floor(y) * MAP_W + Math.floor(x)];
    for (let z = 1; z < 4; z++) { assert.ok(ok(ZONES[z].pad[0], ZONES[z].pad[1]), `pad ${z} seed ${seed}`); for (const n of ZONES[z].nests) assert.ok(ok(...n), `nest ${z} seed ${seed}`); assert.ok(s.crates.filter(c => c.z === z).length >= 8, `crates ${z} seed ${seed}`); }
    for (const n of NODES) assert.equal(s.whyNot('salvager', n.x, n.y, true) === '有岩石', false);
    for (const c of s.crates) assert.ok(ok(c.x, c.y), `crate seed ${seed}`);
  }
});

test('starter line works once the gap is filled, at the stated rate', () => {
  const s = quiet(); lay(s, [[12, 35], [15, 35]]); run(s, 30); const a = s.stats.auto.iron; run(s, 60);
  near(s.stats.auto.iron - a, 60, 3, 'iron per minute');
});

test('a saturated belt carries about 4.6 items per second and nothing is lost', () => {
  const s = quiet(); s.stock.coal = 1000; s.cmdBuild('unloader', 18, 34, 0, { filter: 'coal', keep: 0 });
  lay(s, [[19, 34], [30, 34], [30, 38], [16, 38], [16, 36]]); run(s, 40); const a = s.stats.auto.coal; run(s, 20);
  near(s.stats.auto.coal - a, 92, 6, 'coal in 20 s');
  let belt = 0; for (const b of s.buildings.values()) if (b.items) belt += b.items.filter(i => i.i === 'coal').length; assert.equal(s.stock.coal + belt, 1000);
});

test('junction keeps crossing lines apart, sorter splits by item', () => {
  const s = quiet(); const J = s.put('junction', 25, 40); lay(s, [[26, 40], [28, 40]]); lay(s, [[25, 41], [25, 43]]);
  for (let i = 0; i < 5; i++) { s.offer(J, 'iron', 24, 40); s.offer(J, 'coal', 25, 39); run(s, 0.6); }
  const got = (x, y) => new Set([...s.buildings.values()].filter(b => b.items && (y ? b.x === 25 : b.y === 40)).flatMap(b => b.items.map(i => i.i)));
  assert.deepEqual([...got(1, 0)], ['iron']); assert.deepEqual([...got(0, 1)], ['coal']);
  const S = s.put('sorter', 30, 50, 0, { filter: 'core' }); s.put('belt', 31, 50, 0); s.put('belt', 30, 49, 3); s.put('belt', 30, 51, 1);
  s.offer(S, 'core', 29, 50); run(s, 0.4); s.offer(S, 'iron', 29, 50); run(s, 0.4); s.offer(S, 'iron', 29, 50); run(s, 0.4);
  assert.deepEqual(s.at(31, 50).items.map(i => i.i), ['core']); assert.equal(s.at(30, 49).items.length, 1); assert.equal(s.at(30, 51).items.length, 1);
});

test('unloader reserve stops automation from draining construction stock', () => {
  const s = quiet(); s.stock.iron = 100; s.cmdBuild('unloader', 17, 33, 3, { filter: 'iron' }); lay(s, [[17, 32], [17, 5]]); run(s, 90);
  near(s.stock.iron, 50, 1, 'iron floor');
});

test('dragging a belt crosses with a junction and branches with a router', () => {
  const s = quiet(); lay(s, [[22, 50], [30, 50]]); layRoute(s, 26, 47, 26, 53); assert.equal(s.at(26, 50).type, 'junction');
  layRoute(s, 24, 50, 24, 54); assert.equal(s.at(24, 50).type, 'router'); assert.equal(s.at(24, 51).dir, 1);
});

test('building rules: contaminated land, nodes, ore, refunds', () => {
  const s = new Sim(1); s.cheat.noWaves = true;
  assert.equal(s.cmdBuild('wall', 50, 20), COPY.hints.buildBlocked); assert.equal(s.cmdBuild('miner', 25, 30), '需要放在矿上'); assert.equal(s.cmdBuild('salvager', 20, 20), '尚未解锁');
  const before = JSON.stringify(s.stock); s.cmdBuild('smelter', 25, 30); assert.notEqual(JSON.stringify(s.stock), before); s.cmdRemove(26, 31); assert.equal(JSON.stringify(s.stock), before);
  s.claim(1); s.crates = []; assert.equal(s.whyNot('salvager', 74, 19, true), null); assert.equal(s.whyNot('salvager', 60, 20, true), `只能装在${COPY.landmarks.node}上`); assert.equal(s.whyNot('wall', 74, 19, true), `${COPY.landmarks.node}只能装${BUILD.salvager.n}`);
});

test('beacon: deploy, claim, stabilise, relapse shuts the zone down', () => {
  const s = quiet(); s.cheat.god = true; s.enemies = []; s.player.bag.relay_kit = 1; s.player.x = 62; s.player.y = 13.5; s.in.use = true; s.tune.waveStrength = 0; s.tune.turretDmg = 100;
  run(s, 2.5); assert.ok(s.zones[1].deploy); s.in.use = false; const id = s.zones[1].deploy.id;
  for (let i = 0; i < 45 / DT; i++) { s.buildings.get(id).hp = 800; s.step(DT); } assert.ok(s.zones[1].claimed); assert.ok(s.tech.salvager);
  s.crates = []; s.cmdBuild('salvager', 74, 19); for (let i = 0; i < 6; i++) s.cmdBuild('generator', 24 + (i % 3) * 2, 28 + 2 * Math.floor(i / 3)); for (const b of s.buildings.values()) if (b.type === 'generator') b.coal = 1e6;
  run(s, 125); assert.equal(s.zones[1].stab, 100); assert.ok(s.at(74, 19).on > 0);
  s.hurtBuilding(s.at(...ZONES[1].pad), 1e6); assert.equal(s.zones[1].claimed, false); run(s, 1); assert.equal(s.at(74, 19).st, 'inert');
});

test('raid: looting, weight limit, banking, death drops the bag and it can be recovered', () => {
  const s = quiet(); s.enemies = []; const c = s.crates.find(q => q.z === 1); s.player.x = c.x; s.player.y = c.y; s.in.use = true; run(s, 4); s.in.use = false;
  assert.ok(!s.crates.includes(c)); s.player.bag = {}; s.drops = [{ x: s.player.x, y: s.player.y, i: 'core', n: 30, cd: 0 }]; run(s, 0.2); assert.equal(s.player.bag.core, 6); assert.ok(s.bagW() <= s.bagCap());
  s.drops = []; const [dx, dy] = [s.player.x, s.player.y]; s.hurtPlayer(1e5, true); assert.equal(s.metrics.deaths, 1); run(s, 5); assert.equal(s.player.dead, 0); assert.ok(s.nearHq());
  s.player.x = dx; s.player.y = dy; run(s, 0.3); assert.equal(s.player.bag.core, 6);
  const had = s.stock.core; s.player.x = 19.5; s.player.y = 38; run(s, 2); assert.equal(s.stock.core, had + 6); assert.equal(s.stats.manual.core, 6);
});

test('air runs out, filters extend it, then health drops', () => {
  const s = quiet(); s.enemies = []; s.tune.alertGain = 0; s.player.filter = 1; s.player.x = 50; s.player.y = 18; run(s, 58); assert.equal(s.player.filter, 0); assert.ok(s.player.hp >= 100); run(s, 8); assert.ok(s.player.hp < 100);
});

test('enemy preferences: runners bite belts, brutes go for turrets', () => {
  const s = quiet(); s.cheat.god = true; s.player.dead = 1e9; lay(s, [[30, 18], [38, 18]]); s.cmdBuild('wall', 39, 30); const g = s.put('gun', 36, 26); g.nr = 0;
  const r = s.spawnEnemy('runner', 40, 19, 'wave'), b = s.spawnEnemy('brute', 40, 19, 'wave'); let rt, bt;
  for (let i = 0; i < 20 / DT; i++) { s.step(DT); if (r.tg && !rt) rt = (s.buildings.get(r.tg) || {}).type; const q = s.buildings.get(b.tg); if (q && q.type === 'gun') bt = 'gun'; }
  assert.equal(rt, 'belt'); assert.equal(bt, 'gun');
});

test('armour makes piercing ammo matter', () => {
  const s = quiet(), hit = (d, p) => { const e = s.spawnEnemy('brute', 30, 30, 'wave'); s.hurtEnemy(e, d, p); return e.max - e.hp; };
  assert.ok(hit(20, 12) / hit(9, 0) > 7);
});

test('save and load round-trips and keeps running', () => {
  const s = makeScenario(2); run(s, 20); const j = s.serialize(), l = Sim.load(j); assert.equal(l.serialize(), j); run(l, 20); assert.ok(l.t > s.t); assert.equal(l.lost, false);
});


test('deploying next to a living boss enrages it, and arc turrets can still win the holdout', () => {
  const s = makeScenario(3); s.cheat.god = true; s.cheat.noWaves = true; s.player.bag.purifier = 1; s.player.x = 103.2; s.player.y = 36; s.in.use = true; run(s, 2.5); s.in.use = false;
  const boss = s.enemies.find(e => e.k === 'boss'); assert.ok(s.zones[3].deploy); assert.equal(boss.max, 3900);
  s.cheat.free = true; for (const [dx, dy] of [[-1, 0], [2, 1], [0, -1], [1, 2], [-1, 2], [2, -1], [3, 1], [-2, 1]]) s.cmdBuild('arc', 104 + dx, 35 + dy, s.facing(104 + dx, 35 + dy));
  run(s, 8); assert.ok(boss.hp > 0, 'boss should survive the first 8 s'); run(s, 55); assert.ok(s.won);
});

test('unloader keeps building materials in reserve by default but not intermediates', () => {
  const s = quiet(); s.cmdBuild('unloader', 18, 34, 0, { filter: 'copper' }); const u = s.at(18, 34);
  assert.equal(s.keepOf(u), 50); s.cmdFilter(u.id, 'iron'); assert.equal(s.keepOf(u), 50); s.cmdFilter(u.id, 'circuit'); assert.equal(s.keepOf(u), 0); s.cmdKeep(u.id, 200); assert.equal(s.keepOf(u), 200); s.cmdKeep(u.id, 0); s.cmdFilter(u.id, 'copper'); assert.equal(s.keepOf(u), 0);
});

test('kit assembler keeps one spare and leaves the rest of the materials alone', () => {
  const s = quiet(); Object.assign(s.stock, { iron: 500, copper: 500, circuit: 100, core: 20 }); s.cmdBuild('generator', 24, 28); s.at(24, 28).coal = 1e6;
  s.cmdBuild('unloader', 16, 37, 1, { filter: 'circuit' }); s.cmdBuild('unloader', 17, 37, 1, { filter: 'core' }); assert.equal(s.cmdBuild('assembler', 16, 38, 0, { recipe: 'relay_kit' }), null);
  s.cmdBelt(s.planBelt(s.route(15, 38, 15, 36), 'belt')); const a = s.at(16, 38);
  for (let i = 0; i < 60 * 180; i++) s.step(1 / 60);
  assert.ok(s.stock.relay_kit >= 1 && s.stock.relay_kit <= 2, 'kits ' + s.stock.relay_kit); assert.equal(a.st, 'stocked'); assert.ok(s.stock.circuit >= 60 && s.stock.core >= 10);
  s.stock.relay_kit = 0; for (let i = 0; i < 60 * 30; i++) s.step(1 / 60); assert.ok(s.stock.relay_kit >= 1, 'resumes after the spare is used');
});
