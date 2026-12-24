// v0.4.4 acceptance: spawn distances, beacon warm-up, supplies in reclaimed sectors, unloaders, nests, old saves.
// Everything goes through interfaces that already exist in v0.4.3. The only new names are zones[z].nest and unloader.one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DT, zoneAt } from '../src/sim.js';
import { GATES, TUNE_DEF, ZONES, MAP_W, DX, DY } from '../src/data.js';

const NEST_HP = 300, NEST_TIME = 120, FILM = 30; // FILM: longest delay allowed before the countdown starts
const run = (s, sec, each) => { for (let i = 0; i < Math.round(sec / DT); i++) { s.step(DT); if (each && each() === false) return; } };
const dist = (a, x, y) => Math.hypot(a.x - x, a.y - y);
const zoneOf = o => zoneAt(Math.floor(o.x), Math.floor(o.y));
const gateGap = o => Math.min(...GATES.map(([x, y, w, h]) => dist(o, x + w / 2, y + h / 2)));
// The normal map with nobody on it. The player waits at the station and cannot be hurt.
function calm(seed = 1337) {
  const s = new Sim(seed); s.enemies = []; s.crates = []; s.drops = [];
  s.cheat.god = s.cheat.air = s.cheat.noWaves = true; s.tune.alertGain = 0; return s;
}
const deploy = (s, z) => { s.player.bag[ZONES[z].kit] = 1; s.startDeploy(z); };
const nest = (s, z) => s.zones[z].nest;
const reload = (s, edit) => { const o = JSON.parse(s.serialize()); if (edit) edit(o); return Sim.load(JSON.stringify(o)); };

// ---------- where things appear ----------
test('supplies in frozen land keep away from the player and from the gates', () => {
  let boxes = 0;
  for (const z of [1, 2]) for (let seed = 1; seed <= 40; seed++) {
    const s = calm(seed), [gx, gy, , gh] = GATES[z - 1]; Object.assign(s.player, { x: gx - 0.5, y: gy + gh / 2 }); // on the station side of the gate
    assert.equal(zoneOf(s.player), 0); s.zones[z].tide = 0; s.step(DT);
    for (const c of s.crates.filter(c => c.z === z)) { boxes++; assert.ok(dist(c, s.player.x, s.player.y) >= 14, `seed ${seed}: crate ${dist(c, s.player.x, s.player.y).toFixed(1)} from the player`); assert.ok(gateGap(c) >= 14, `seed ${seed}: crate ${gateGap(c).toFixed(1)} from a gate`); }
    for (const e of s.enemies) assert.ok(dist(e, s.player.x, s.player.y) >= 11.8, `seed ${seed}: ${e.k} ${dist(e, s.player.x, s.player.y).toFixed(1)} from the player`); // guards stand up to 2.2 from their crate
  }
  assert.ok(boxes > 300, `supplies still arrive, got ${boxes}`);
});

test('a pack called by the alarm lands out of reach and mostly out of sight', t => {
  let packs = 0, tries = 0, open = 0, near = 99;
  for (let seed = 1; seed <= 25; seed++) for (const [x, y] of [[62, 15], [50, 20], [74, 24], [62, 55], [50, 61], [76, 57]]) {
    const s = calm(seed); if (s.isRock(x, y)) continue; Object.assign(s.player, { x: x + 0.5, y: y + 0.5 }); tries++; s.spawnPack(4);
    if (s.enemies.length) { packs++; if (s.clearLine(s.player.x, s.player.y, s.enemies[0].x, s.enemies[0].y)) open++; }
    for (const e of s.enemies) near = Math.min(near, dist(e, s.player.x, s.player.y));
  }
  t.diagnostic(`${packs} packs of ${tries}, nearest ${near.toFixed(1)}, ${open} in open view`);
  assert.ok(near >= 12, `nearest ${near.toFixed(1)}`); assert.ok(packs >= tries * 0.9, 'the alarm still has consequences'); assert.ok(open < packs * 0.5, `${open} of ${packs} in open view`);
});

test('beacon attackers never appear next to the player', () => {
  for (const z of [1, 2]) for (let seed = 1; seed <= 12; seed++) {
    const s = calm(seed), [px, py] = ZONES[z].pad, a = seed * 1.7, seen = new Set(); let x = px + 1, y = py + 1;
    for (let r = 0; r < 8 && !s.isRock(Math.floor(px + 1 + Math.cos(a) * r), Math.floor(py + 1 + Math.sin(a) * r)); r += 0.5) { x = px + 1 + Math.cos(a) * r; y = py + 1 + Math.sin(a) * r; }
    Object.assign(s.player, { x, y }); deploy(s, z); let n = 0;
    run(s, 24, () => { for (const e of s.enemies) if (!seen.has(e.id)) { seen.add(e.id); n++; const d = dist(e, s.player.x, s.player.y); assert.ok(d >= 11.8, `zone ${z} seed ${seed}: ${e.k} appeared at ${d.toFixed(1)}`); } s.enemies = []; });
    assert.ok(n >= 9, `zone ${z} seed ${seed}: three groups in 24 seconds, ${n} machines`);
  }
});

// ---------- beacon ----------
test('five quiet seconds after a beacon starts, for new and for sleeping machines', () => {
  for (const z of [1, 2]) {
    const s = calm(), [px, py] = ZONES[z].pad; deploy(s, z);
    const L = [[5, 0], [-5, 1], [0, 6]].map(([i, j]) => s.spawnEnemy('runner', px + 1 + i, py + 1 + j, 'sleep')).filter(Boolean); assert.ok(L.length); const known = new Set(L.map(e => e.id));
    run(s, 4.9, () => { for (const e of L) assert.equal(e.mode, 'sleep', `woke after ${s.zones[z].deploy.t.toFixed(2)} s`); assert.ok(s.enemies.every(e => known.has(e.id)), `attack after ${s.zones[z].deploy.t.toFixed(2)} s`); });
    run(s, 1.6); assert.ok(L.every(e => e.mode !== 'sleep'), 'then they wake'); assert.ok(s.enemies.some(e => !known.has(e.id)), 'and the first group arrives');
  }
});

test('sleepers present before the beacon starts are not woken early either', () => {
  const s = calm(), [px, py] = ZONES[1].pad, e = s.spawnEnemy('runner', px + 5, py + 1, 'sleep'); deploy(s, 1); assert.equal(e.mode, 'sleep');
  run(s, 4.9); assert.equal(e.mode, 'sleep'); run(s, 1.6); assert.notEqual(e.mode, 'sleep');
});

test('machines in the light of a beacon are visible, those outside are not', () => {
  const s = calm(); s.rock.fill(0); const [px, py] = ZONES[1].pad; s.cheat.freeze = true;
  const ring = r => Array.from({ length: 24 }, (_, i) => ({ k: 'runner', x: px + 1 + Math.cos(i * Math.PI / 12) * r, y: py + 1 + Math.sin(i * Math.PI / 12) * r }));
  assert.ok(ring(5).every(e => !s.sighted(e)), 'dark before'); deploy(s, 1); s.step(DT);
  assert.equal(ring(5).filter(e => s.sighted(e)).length, 24); assert.equal(ring(5).filter(e => s.canSee(e.x, e.y)).length, 24); assert.equal(ring(12).filter(e => s.sighted(e)).length, 0);
});

// ---------- reclaimed sectors ----------
test('reclaiming a sector drops its queued raiders and only those', () => {
  const s = calm(); s.wave.queue = [['runner', 79, 6], ['brute', 79, 6], ['runner', 79, 66], ['runner', 114, 9]]; s.claim(1);
  assert.deepEqual(s.wave.queue.map(q => zoneAt(q[1], q[2])), [2, 3]);
});

test('supplies return to reclaimed sectors, up to a limit and without guards', () => {
  for (const z of [1, 2]) {
    const s = calm(); s.claim(z); s.crates = []; s.enemies = []; run(s, 900, () => { const e = s.enemies.find(e => zoneOf(e) === z); assert.ok(!e, `${e && e.k} appeared in zone ${z}`); });
    const n = s.crates.filter(c => c.z === z).length; assert.ok(n > 0, `zone ${z} stays empty`); assert.ok(n <= ZONES[z].crates);
  }
});

// ---------- unloaders ----------
// Unloader beside the station with a short line that is emptied at its end.
function outlet(s, x, y, dir, extra) {
  const u = s.put('unloader', x, y, dir, { filter: 'copper', keep: 0, ...extra }), L = []; let bx = x, by = y;
  for (let i = 0; i < 4; i++) { bx += DX[dir]; by += DY[dir]; L.push(s.put('belt', bx, by, dir)); }
  return { u, n: 0, drain() { while (L[3].items.length) { L[3].items.pop(); this.n++; } }, get total() { return this.n + L.reduce((n, b) => n + b.items.length, 0); } };
}
const shop = () => { const s = calm(); for (const b of [...s.buildings.values()]) if (b.type !== 'hq') s.del(b); s.stock.copper = 0; return s; };
// Feeds n goods at an even pace.
const feed = (s, O, n, every) => { let k = 0, next = 0; run(s, n * every + 6, () => { if (k < n && (next -= DT) <= 0) { next += every; s.stock.copper++; k++; } for (const o of O) o.drain(); }); };

test('unloaders for the same goods share a scarce supply evenly', () => {
  for (const extra of [{ one: false }, { one: true }]) for (const count of [2, 3]) for (const every of [0.25, 0.4, 1]) {
    const s = shop(), O = [34, 35, 36].slice(0, count).map(y => outlet(s, 18, y, 0, extra)); feed(s, O, 100, every);
    const N = O.map(o => o.total); assert.equal(N.reduce((a, b) => a + b, 0), 100, 'nothing is lost'); assert.ok(Math.max(...N) - Math.min(...N) <= 1, `${count} unloaders, one every ${every} s: ${N}`);
  }
});

test('a blocked unloader does not hold up the others', () => {
  const s = shop(), a = outlet(s, 18, 34, 0, { one: true }), b = s.put('unloader', 18, 36, 0, { filter: 'copper', keep: 0, one: true }); feed(s, [a], 100, 0.25);
  assert.equal(a.total, 100); assert.ok(s.buildings.has(b.id));
});

test('an unloader built now has one outlet, which turns with it', () => {
  const s = shop(); s.cheat.free = true; assert.equal(s.cmdBuild('unloader', 18, 35, 0, { filter: 'copper', keep: 0 }), null); const u = s.at(18, 35); assert.equal(u.one, true);
  const E = s.put('belt', 19, 35, 0), S = s.put('belt', 18, 36, 1), N = s.put('belt', 18, 34, 3); s.stock.copper = 50; run(s, 3); assert.ok(E.items.length); assert.equal(S.items.length + N.items.length, 0);
  E.items = []; s.cmdRotate(u.id); run(s, 3); assert.ok(S.items.length); assert.equal(E.items.length + N.items.length, 0);
});

test('an unloader from an old save keeps its outlets, also after being rebuilt, until it is turned', () => {
  const old = () => { const s = shop(); s.put('unloader', 18, 35, 0, { filter: 'copper', keep: 0 }); s.put('belt', 19, 35, 0); s.put('belt', 18, 36, 1); s.put('belt', 18, 34, 3); return reload(s, o => { o.rules = 34; for (const b of o.b) delete b.one; }); };
  const fed = s => { s.stock.copper = 50; run(s, 3); return [s.at(19, 35), s.at(18, 36), s.at(18, 34)].map(b => b.items.length > 0); };
  const s = old(); assert.deepEqual(fed(s), [true, true, true]); assert.ok(!s.at(18, 35).one);
  const r = old(); r.cheat.free = true; r.hurtBuilding(r.at(18, 35), 1e6); assert.equal(r.at(18, 35), undefined); Object.assign(r.player, { x: 20.5, y: 38.5 }); assert.equal(r.cmdRebuild(), 1); assert.deepEqual(fed(r), [true, true, true], 'rebuilt');
  const p = old(); p.cheat.free = true; p.hurtBuilding(p.at(18, 35), 1e6); const g = reload(p, o => { o.rules = 34; for (const q of o.ghosts) delete q.one; }); g.cheat.free = true; Object.assign(g.player, { x: 20.5, y: 38.5 }); g.cmdRebuild(); assert.deepEqual(fed(g), [true, true, true], 'ruin written by v0.4.3');
  const t = old(); t.cmdRotate(t.at(18, 35).id); assert.equal(t.at(18, 35).one, true); assert.deepEqual(fed(t), [false, true, false], 'turned');
});

test('drones and blueprints keep the outlets of an unloader from an old save', () => {
  const old = () => { const s = shop(); s.cheat.free = true; s.put('unloader', 18, 35, 0, { filter: 'copper', keep: 0 }); const l = reload(s, o => { o.rules = 34; for (const b of o.b) delete b.one; }); l.cheat.free = true; Object.assign(l.player, { x: 20.5, y: 38.5 }); return l; };
  const all = (s, x, y) => { s.stock.copper = 50; const L = [[1, 0, 0], [0, 1, 1], [0, -1, 3]].map(([i, j, d]) => s.put('belt', x + i, y + j, d)); run(s, 3); return L.every(b => b.items.length > 0); };
  const a = old(); a.hurtBuilding(a.at(18, 35), 1e6); a.cmdPlanGhosts(); run(a, 30, () => !a.at(18, 35)); assert.ok(a.at(18, 35)); assert.ok(all(a, 18, 35), 'rebuilt by the drones');
  const b = old(), clip = b.copyOf([b.at(18, 35).id]); b.del(b.at(18, 35)); b.cmdPaste(b.pasteSteps(clip, 18, 35)); run(b, 30, () => !b.at(18, 35)); assert.ok(b.at(18, 35)); assert.ok(all(b, 18, 35), 'pasted');
});

test('a one-way unloader is rebuilt as one, by hand and by the drones', () => {
  for (const drones of [false, true]) {
    const s = shop(); s.cheat.free = true; s.cmdBuild('unloader', 18, 35, 1, { filter: 'copper', keep: 0 }); s.hurtBuilding(s.at(18, 35), 1e6); Object.assign(s.player, { x: 20.5, y: 38.5 });
    if (drones) { s.cmdPlanGhosts(); run(s, 30, () => !s.at(18, 35)); } else s.cmdRebuild();
    const u = s.at(18, 35); assert.ok(u, 'rebuilt'); assert.deepEqual([u.one, u.dir, u.filter, u.keep], [true, 1, 'copper', 0]);
  }
});

// ---------- nests ----------
// Reclaims a sector and waits until its nest is producing again.
function overrun(s, z) { s.claim(z); run(s, NEST_TIME + FILM + 1, () => nest(s, z).state !== 'active'); assert.equal(nest(s, z).state, 'active'); return s; }
// Shoots with the real weapon from a few steps away.
function shoot(s, z, sec) {
  const [nx, ny] = ZONES[z].nests[0]; for (let y = ny - 3; y <= ny + 3; y++) for (let x = nx - 7; x < nx; x++) if (y > 1 && y < 70) s.rock[y * MAP_W + x] = 0;
  s.cheat.ammo = true; Object.assign(s.player, { x: nx - 5, y: ny, vx: 0, vy: 0 }); s.in.fire = false; s.up.rifle = 1;
  run(s, sec, () => { s.in.ax = nx - s.player.x; s.in.ay = ny - s.player.y; s.in.fire = true; return nest(s, z).state !== 'razed'; }); s.in.fire = false;
}

test('nests start under the snow and cannot be hurt there', () => {
  const s = calm(); for (const z of [1, 2]) { assert.equal(nest(s, z).state, 'sealed'); assert.equal(nest(s, z).hp, NEST_HP); shoot(s, z, 8); assert.equal(nest(s, z).state, 'sealed'); assert.equal(nest(s, z).hp, NEST_HP); }
});

test('reclaiming thaws the nest for two minutes, whatever the power supply does', () => {
  const s = calm(); s.claim(1); assert.equal(nest(s, 1).state, 'thawed'); assert.equal(nest(s, 1).left, NEST_TIME); assert.equal(nest(s, 2).state, 'sealed');
  const t0 = s.t; run(s, 60); assert.equal(s.power.supply, 0); assert.ok(nest(s, 1).left < 90 && nest(s, 1).left >= 60 - 0.1, `left ${nest(s, 1).left}`);
  run(s, 120, () => nest(s, 1).state === 'thawed'); const took = s.t - t0; assert.equal(nest(s, 1).state, 'active'); assert.ok(took >= NEST_TIME - 0.1 && took <= NEST_TIME + FILM, `after ${took.toFixed(1)} s`);
});

test('a thawed or active nest can be shot down and stays down', () => {
  for (const late of [false, true]) { const s = calm(); if (late) overrun(s, 1); else { s.claim(1); run(s, FILM); } shoot(s, 1, 40); assert.equal(nest(s, 1).state, 'razed', `late ${late}, hp ${nest(s, 1).hp}`); run(s, NEST_TIME + FILM + 5); assert.equal(nest(s, 1).state, 'razed'); }
});

const origins = (s, n = 300) => { const o = new Map(); for (let i = 0; i < n; i++) { s.planWave(); if (!s.wave.plan) return o; for (const [z] of s.wave.plan.from) o.set(z, (o.get(z) || 0) + 1); } return o; };
test('raids come from an active nest, never from a thawed or razed one', () => {
  const s = calm(); s.claim(1); assert.ok(!origins(s).has(1)); run(s, NEST_TIME + FILM + 1, () => nest(s, 1).state !== 'active'); const o = origins(s); assert.ok(o.get(1) > 30, 'takes part in the draw'); assert.ok(o.get(2) > 30 && o.get(3) > 30, 'beside the others');
  shoot(s, 1, 40); assert.ok(!origins(s).has(1));
});

test('an active nest adds a direction, not machines', () => {
  const a = calm(), b = calm(); a.claim(1); b.claim(1); overrun(a, 1); a.heat = b.heat = 0;
  for (const n of [1, 5, 12]) { a.wave.n = b.wave.n = n - 1; assert.equal(a.waveBudget(n), b.waveBudget(n)); for (let i = 0; i < 40; i++) { a.planWave(); b.planWave(); assert.equal(a.wave.plan.from.length, 1); assert.deepEqual(a.wave.plan.units, b.wave.plan.units); } }
});

test('raiders really come out of an active nest', () => {
  const s = overrun(calm(), 1); let found = false; s.cheat.noWaves = false;
  for (let i = 0; i < 40 && !found; i++) { s.planWave(); if (s.wave.plan.from[0][0] !== 1) continue; s.fireWave(); assert.ok(s.wave.queue.every(q => zoneAt(q[1], q[2]) === 1)); s.cheat.noWaves = true; run(s, 2); found = s.enemies.some(e => zoneOf(e) === 1); }
  assert.ok(found);
});

test('losing a sector buries the nest again, destroyed or not', () => {
  for (const how of ['thawed', 'active', 'razed']) {
    const s = calm(); s.claim(1); if (how === 'active') run(s, NEST_TIME + FILM + 1, () => nest(s, 1).state !== 'active'); if (how === 'razed') { run(s, FILM); shoot(s, 1, 40); } assert.equal(nest(s, 1).state, how);
    Object.assign(s.player, { x: 19.5, y: 38 }); s.hurtBuilding(s.at(...ZONES[1].pad), 1e6); assert.equal(s.zones[1].claimed, false); assert.equal(nest(s, 1).state, 'sealed'); assert.equal(nest(s, 1).hp, NEST_HP);
    s.claim(1); assert.equal(nest(s, 1).state, 'thawed'); assert.equal(nest(s, 1).left, NEST_TIME, 'a full countdown again');
  }
});

test('raids go on when both nests are gone and both sectors fall again', () => {
  const s = calm(); s.claim(1); s.claim(2); run(s, FILM); for (const z of [1, 2]) { shoot(s, z, 40); assert.equal(nest(s, z).state, 'razed'); }
  assert.deepEqual([...origins(s).keys()], [3], 'the well is still frozen'); Object.assign(s.player, { x: 19.5, y: 38 });
  for (const z of [1, 2]) s.hurtBuilding(s.at(...ZONES[z].pad), 1e6); assert.deepEqual([...origins(s).keys()].sort(), [1, 2]); s.fireWave(); assert.ok(s.wave.queue.length > 0);
});

test('a plan for a nest that is gone by then does not break the next raid', () => {
  const s = overrun(calm(), 1); for (let i = 0; i < 200 && s.wave.plan?.from[0][0] !== 1; i++) s.planWave(); assert.equal(s.wave.plan.from[0][0], 1); shoot(s, 1, 40); s.wave.queue = []; s.fireWave();
  assert.ok(s.wave.queue.length > 0); assert.ok(s.wave.queue.every(q => zoneAt(q[1], q[2]) !== 1), 'nothing comes out of a ruin');
});

// ---------- saves ----------
test('nests survive saving in every state', () => {
  const s = calm(); s.claim(1); run(s, FILM + 20); const l = reload(s); assert.deepEqual(nest(l, 1), nest(s, 1)); assert.deepEqual(nest(l, 2), nest(s, 2));
  for (const q of [s, l]) run(q, 5); assert.ok(Math.abs(nest(l, 1).left - nest(s, 1).left) < 0.05, 'the countdown goes on'); shoot(s, 1, 40); assert.equal(nest(reload(s), 1).state, 'razed');
  const a = overrun(calm(), 1); assert.equal(nest(reload(a), 1).state, 'active');
});

test('saves from v0.4.3 get a full countdown for what they hold and slower raids', () => {
  const s = calm(); s.claim(1); run(s, 5); const o = reload(s, o => { for (const z of o.zones) delete z.nest; o.rules = 34; o.tune.waveInterval = 120; });
  assert.equal(nest(o, 1).state, 'thawed'); assert.equal(nest(o, 1).left, NEST_TIME); assert.equal(nest(o, 1).hp, NEST_HP); assert.equal(nest(o, 2).state, 'sealed'); assert.equal(o.tune.waveInterval, TUNE_DEF.waveInterval[0]);
  run(o, 10); o.planWave(); assert.ok(o.wave.plan);
});

test('a save made while a beacon runs keeps the quiet seconds and the wake-up', () => {
  const s = calm(), [px, py] = ZONES[1].pad; s.spawnEnemy('runner', px + 5, py + 1, 'sleep'); deploy(s, 1); run(s, 2); const l = reload(s); run(l, 2.8); assert.equal(l.enemies.length, 1); assert.equal(l.enemies[0].mode, 'sleep'); run(l, 1.8); assert.ok(l.enemies.length > 1); assert.notEqual(l.enemies[0].mode, 'sleep');
});

// ---------- numbers ----------
test('raids are a tenth rarer and grow a tenth slower', () => {
  const s = calm(); s.heat = 0; assert.ok(TUNE_DEF.waveInterval[0] >= 132 && TUNE_DEF.waveInterval[0] <= 134); assert.ok(Math.abs(s.waveBudget(2) - s.waveBudget(1) - 2.16) < 1e-9);
});

test('steady fire does not pin a small machine in place', () => {
  const time = armed => {
    const s = calm(); s.rock.fill(0); s.put('gun', 30, 50, 0, { nr: armed ? 1e6 : 0 }); Object.assign(s.player, { x: 29.5, y: 49.5 }); const e = s.spawnEnemy('runner', 36.5, 50.5, 'hunt'); e.hp = e.max = 1e6; let at = 99;
    run(s, 20, () => { s.remember(e, s.player.x, s.player.y, false); if (dist(e, s.player.x, s.player.y) < 1.8) { at = s.t; return false; } }); if (armed) assert.ok(e.hp < e.max, 'it was hit'); return at;
  };
  const free = time(false), shot = time(true); assert.ok(free < 10, `unhindered ${free}`); assert.ok(shot < free * 1.8, `${shot.toFixed(1)} s under fire, ${free.toFixed(1)} s without`);
});
