// Third playtest round: gunfire that carries, searching noise, repair and delivery by drone, blueprints.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DT } from '../src/sim.js';
import { BUILD, ITEMS, UPGRADES } from '../src/data.js';
import { turned } from '../src/crew.js';

const run = (s, sec, each) => { for (let i = 0; i < Math.round(sec / DT); i++) { s.step(DT); if (each) each(); } };
function fresh() {
  const s = new Sim(1337); s.cheat.noWaves = true; s.enemies = []; s.crates = []; s.drops = [];
  Object.assign(s.stock, { iron: 500, copper: 200, core: 5, circuit: 100 }); Object.assign(s.player, { x: 30, y: 31 }); s.tune.minerRate = 0; return s;
}
const at = (s, x, y) => Object.assign(s.player, { x, y });
const loot = (s, k, n) => { for (let i = 0; i < n; i++) s.addBag(k); };

test('build times follow the agreed values', () => {
  assert.deepEqual(['gun', 'arc', 'salvager'].map(k => BUILD[k].time), [1.5, 4, 6]);
});

test('a shot wakes sleepers within earshot, but not beyond it, nor the boss', () => {
  const s = fresh(); s.cheat.god = s.cheat.air = true; at(s, 55, 17); s.player.mag = 24; const a = s.spawnEnemy('runner', 66, 17, 'sleep'), b = s.spawnEnemy('runner', 72, 17, 'sleep'), c = s.spawnEnemy('boss', 65, 19, 'sleep');
  run(s, 0.3); assert.equal(a.mode, 'sleep'); s.in.ay = -1; s.in.ax = 0; s.in.fire = true; s.step(DT); s.in.fire = false;
  assert.equal(a.mode, 'hunt'); assert.ok(a.spot > 0); assert.equal(b.mode, 'sleep'); assert.equal(c.mode, 'sleep');
  const d = Math.hypot(a.x - s.player.x, a.y - s.player.y); run(s, 1); assert.ok(Math.hypot(a.x - s.player.x, a.y - s.player.y) < d - 1, 'it comes closer');
});

test('raiders at the base turn round for a few seconds, brutes and the holdout crowd do not', () => {
  const s = fresh(); s.cheat.god = true; const r = s.spawnEnemy('runner', 39, 31, 'wave'), b = s.spawnEnemy('brute', 39, 32, 'wave'), q = s.spawnEnemy('runner', 39, 30, 'siege');
  s.noise(30, 31, true); assert.ok(r.lure > 0); assert.ok(!(b.lure > 0)); assert.ok(!(q.lure > 0)); assert.equal(r.mode, 'wave'); run(s, 4.2); assert.ok(!(r.lure > 0));
});

test('from thawed ground a shot does not call something that would turn back at once', () => {
  const s = fresh(), e = s.spawnEnemy('runner', 43.5, 19, 'sleep'); s.noise(30.5, 19, true); assert.equal(e.mode, 'sleep'); s.noise(33, 19, true); assert.equal(e.mode, 'hunt');
});

test('searching a crate is heard again and again, a safe differently', () => {
  const s = fresh(); s.cheat.air = true; at(s, 55, 17); s.crates.push({ id: 900, x: 55.5, y: 17.5, z: 1 }); s.in.use = true; const heard = []; run(s, 2.2, () => { for (const c of s.cues) heard.push(c[0]); s.cues.length = 0; });
  assert.ok(heard.filter(k => k === 'search').length >= 3); assert.equal(heard.filter(k => k === 'crate').length, 1); s.crates.push({ id: 901, x: 55.5, y: 17.5, z: 1, safe: true }); run(s, 0.1); assert.ok(s.cues.some(c => c[0] === 'searchSafe'));
});

test('using up a spare filter is a sound, not a message', () => {
  const s = fresh(); s.cheat.god = true; at(s, 46, 19); s.player.filter = 1; s.player.air = 0.05; const n = s.evN; run(s, 0.2); assert.equal(s.player.filter, 0); assert.ok(s.cues.some(c => c[0] === 'filter')); assert.equal(s.evN, n); assert.ok(s.player.air > 14);
});

test('the filter upgrade is kept for growth between runs', () => {
  const s = fresh(); Object.assign(s.stock, { data: 50, filter: 50 }); assert.ok(UPGRADES.lung.meta); assert.ok(s.cmdUpgrade('lung')); assert.equal(s.up.lung, 0); assert.equal(s.maxAir(), 45);
});

test('drones repair what is damaged within range, one each', () => {
  const s = fresh(), a = s.put('smelter', 28, 28), b = s.put('gun', 33, 31), far = s.put('gun', 10, 31); for (const q of [a, b, far]) q.hp = BUILD[q.type].hp * 0.5; const h = far.hp;
  run(s, 1); assert.deepEqual(new Set(s.crew.map(c => c.fix)), new Set([a.id, b.id])); assert.equal(s.droneState(s.crew[0])[0], 'mend'); run(s, 9); assert.equal(a.hp, BUILD.smelter.hp); assert.equal(b.hp, BUILD.gun.hp); assert.ok(far.hp < h + 25, 'only the slow recovery of thawed ground'); assert.equal(s.crew[0].fix, 0);
});

test('plans come before scratches, but not before something close to breaking', () => {
  const s = fresh(), w = s.put('gun', 33, 31); s.tune.crew = 1; w.hp = BUILD.gun.hp * 0.8; s.cmdPlan('generator', 27, 28); run(s, 0.6); assert.equal(s.droneState(s.crew[0])[0], 'build'); run(s, 5); assert.equal(w.hp, BUILD.gun.hp);
  w.hp = BUILD.gun.hp * 0.3; s.cmdPlan('generator', 24, 28); s._scan = 0; run(s, 0.6); assert.equal(s.droneState(s.crew[0])[0], 'mend'); run(s, 14); assert.equal(s.plans.length, 0); assert.equal(w.hp, BUILD.gun.hp);
});

test('a drone lets go of a scratch once something can be built', () => {
  const s = fresh(), w = s.put('wall', 33, 31); s.tune.crew = 1; w.hp = BUILD.wall.hp * 0.7; run(s, 0.5); assert.equal(s.crew[0].fix, w.id); s.cmdPlan('gun', 28, 31); run(s, 0.6); assert.equal(s.droneState(s.crew[0])[0], 'build'); assert.ok(w.hp < BUILD.wall.hp);
});

test('a drone takes finds home, counts them as salvage and is gone meanwhile', () => {
  const s = fresh(); s.cheat.air = s.cheat.god = true; at(s, 55, 17); run(s, 0.5); loot(s, 'core', 4); loot(s, 'ammo', 2); loot(s, 'relay_kit', 1); const before = s.stock.core;
  assert.equal(s.cmdHaul(), null); assert.equal(s.player.bag.core, 2, 'two cores weigh six of eight'); assert.equal(s.player.bag.ammo, 2); assert.equal(s.player.bag.relay_kit, 1);
  const c = s.crew.find(c => c.leg); const [k, sec] = s.droneState(c); assert.equal(k, 'haul'); assert.ok(sec > 8 && sec < 16, 'gone for ' + sec);
  run(s, sec / 2 + 0.5); assert.equal(s.stock.core, before + 2); assert.equal(s.stats.manual.core, 2); assert.equal(s.droneState(c)[0], 'back'); run(s, sec / 2 + 1); assert.equal(c.leg, 0);
  assert.equal(s.player.raid.trips, 1); assert.equal(s.player.raid.sent, 6);
});

test('with every drone away nothing is built, and nothing more can be sent', () => {
  const s = fresh(); loot(s, 'data', 30); run(s, 0.2); assert.equal(s.cmdHaul(), null); assert.equal(s.cmdHaul(), null); assert.ok(s.cmdHaul()); s.cmdPlan('gun', 30, 28); run(s, 0.3); assert.equal(s.plans[0].by, -1); run(s, 8); assert.equal(s.plans.length, 0);
});

test('goods picked up by hand only go when asked for, and do not count as salvage', () => {
  const s = fresh(); run(s, 0.1); for (let i = 0; i < 5; i++) s.addBag('iron', true); assert.ok(s.cmdHaul()); assert.equal(s.cmdHaul('iron'), null); const n = s.stock.iron; run(s, 6); assert.ok(Math.abs(s.stock.iron - n - 5) < 1.5); assert.ok(!s.stats.manual.iron); assert.ok(s.cmdHaul('relay_kit'));
});

test('a building drone called away puts its plan back in line; goods in the air survive saving', () => {
  const s = fresh(); s.tune.crew = 1; s.cmdPlan('generator', 27, 28); run(s, 0.8); const left = s.plans[0].left; loot(s, 'data', 3); assert.equal(s.cmdHaul(), null); assert.equal(s.plans[0].by, -1); const l = Sim.load(s.serialize()), n = l.stock.data || 0; run(l, 7); assert.equal(l.stock.data, n + 3); run(l, 3); assert.equal(l.plans.length, 0); assert.ok(left > 0);
});

test('a blueprint keeps places, directions and settings, and turns', () => {
  const s = fresh(), a = s.put('assembler', 26, 28); a.recipe = 'ammo'; const u = s.put('sorter', 28, 28); u.filter = 'iron'; s.put('belt', 28, 29, 1); s.cmdPlan('belt', 28, 30, 1);
  const ids = s.pickBox(26.2, 28.2, 28.6, 30.4); assert.equal(ids.length, 4); const c = s.copyOf(ids); assert.deepEqual([c.w, c.h, c.items.length], [3, 3, 4]);
  let r = c; for (let i = 0; i < 4; i++) r = turned(r); assert.deepEqual(r, c); const t = turned(c), A = t.items.find(q => q.type === 'assembler'), B = t.items.find(q => q.type === 'sorter'); assert.deepEqual([A.x, A.y], [1, 0]); assert.deepEqual([B.x, B.y], [2, 2]); assert.equal(t.items.find(q => q.type === 'belt').dir, 2);
  assert.equal(s.cmdPaste(s.pasteSteps(c, 31, 28)), 4); run(s, 5); assert.equal(s.plans.length, 0); assert.equal(s.at(31, 28).recipe, 'ammo'); assert.equal(s.at(33, 28).filter, 'iron'); assert.equal(s.at(33, 29).dir, 1);
});

test('a paste skips what is taken and leaves it alone', () => {
  const s = fresh(); s.put('belt', 26, 28, 0); s.put('belt', 27, 28, 0); const c = s.copyOf(s.pickBox(26, 28, 28, 29)); s.put('belt', 30, 28, 1); s.put('belt', 31, 28, 0); const q = s.pasteSteps(c, 30, 28); assert.ok(q[0].why); assert.ok(q[1].same); assert.equal(s.cmdPaste(q), 0); assert.equal(s.at(30, 28).dir, 1);
});

test('a selection is taken down at once, except what is out of reach', () => {
  const s = fresh(); s.put('wall', 30, 28); s.put('wall', 31, 28); s.put('wall', 18, 28); s.cmdPlan('wall', 32, 28); assert.deepEqual(s.cmdTearAll(s.pickBox(17.5, 27, 35, 30)), [3, 1]); assert.equal(s.plans.length, 0); assert.ok(s.at(18, 28)); assert.equal(s.at(30, 28), undefined);
  assert.equal(s.pickBox(15.5, 34.5, 17.5, 36.5).length, 0, 'the station is never selected'); assert.ok(ITEMS.core);
});
