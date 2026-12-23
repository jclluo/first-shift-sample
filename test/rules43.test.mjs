// v0.4.3: walls stop hostile machines, turrets choose and keep their targets, fewer machines, belts with fixed corners.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DT } from '../src/sim.js';
import { BUILD, DETOUR, MAP_W, TUNE_DEF } from '../src/data.js';

// Open ground around (60, 50) without rock, raids or other machines.
function field() {
  const s = new Sim(1337); s.rock.fill(0); s.enemies = []; s.crates = []; s.drops = []; s.cheat.noWaves = s.cheat.god = s.cheat.air = s.cheat.anywhere = s.cheat.free = true; s.tune.alertGain = 0;
  Object.assign(s.player, { x: 60, y: 50 }); return s;
}
const run = (s, sec, each) => { for (let i = 0; i < Math.round(sec / DT); i++) { s.step(DT); if (each) each(); } };
const ring = (s, x, y, r) => { const L = []; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (Math.max(Math.abs(i), Math.abs(j)) === r) L.push(s.put('wall', x + i, y + j)); return L; };
const inside = (s, e) => { const b = s.at(Math.floor(e.x), Math.floor(e.y)); return !!b && !BUILD[b.type].logi; };

test('a ring of alloy wall keeps every kind out until a wall is broken', () => {
  for (const k of ['runner', 'brute', 'spitter', 'boss']) for (const mode of ['wave', 'hunt']) {
    const s = field(), walls = ring(s, 60, 50, 2), g = s.put('gun', 60, 50, 0); g.nr = 0; Object.assign(s.player, mode === 'hunt' ? { x: 60.5, y: 51.5 } : { x: 20, y: 38 }); // its light would draw raiders away
    const e = s.spawnEnemy(k, 67, 50.5, mode); let first = 0;
    run(s, 60, () => {
      assert.ok(!inside(s, e), `${k} ${mode} stands in a building`);
      const whole = walls.every(w => s.buildings.has(w.id)); if (!whole && !first) first = s.t;
      if (whole) { assert.ok(Math.max(Math.abs(e.x - 60.5), Math.abs(e.y - 50.5)) > 2.6, `${k} ${mode} got in through a closed ring`); assert.equal(g.hp, BUILD.gun.hp, `${k} ${mode} reached over the wall`); }
    });
    if (k === 'brute') { assert.ok(first > 10, `${k} ${mode}: a wall lasts a while, broken after ${first}`); if (mode === 'wave') assert.ok(g.hp < BUILD.gun.hp || !s.buildings.has(g.id), 'then the turret is next'); }
  }
});

test('shoving does not push anybody through a wall', () => {
  const s = field(); for (let y = 30; y < 70; y++) s.put('wall', 64, y).hp = 1e9; const E = [];
  for (let i = 0; i < 40; i++) E.push(s.spawnEnemy(i % 4 ? 'runner' : 'brute', 65.6 + i % 5 * 0.4, 49 + (i >> 3) * 0.5, 'hunt'));
  run(s, 12, () => { for (const e of E) assert.ok(e.x > 65.19, 'crossed at ' + e.x); });
});

test('they walk round a wall with an opening and leave it alone', () => {
  for (const k of ['runner', 'brute']) {
    const s = field(); s.cheat.freeze = false; const walls = []; for (let y = 44; y < 58; y++) walls.push(s.put('wall', 64, y));
    const e = s.spawnEnemy(k, 68, 50.5, 'hunt'); run(s, 25, () => { s.remember(e, s.player.x, s.player.y, false); });
    assert.ok(Math.hypot(e.x - s.player.x, e.y - s.player.y) < 2, `${k} arrives, ended at ${e.x.toFixed(1)}, ${e.y.toFixed(1)}`);
    for (const w of walls) assert.equal(w.hp, BUILD.wall.hp, k);
  }
});

test('a crowd gets through a gate one tile wide without jamming or touching the wall', () => {
  for (const turret of [true, false]) {
    const s = field(), E = [], walls = []; Object.assign(s.player, { x: 5, y: 5 }); for (let y = 0; y < 72; y++) if (y !== 40 && y !== 56) walls.push(s.put('wall', 60, y)); if (turret) s.put('gun', 48, 49).nr = 0;
    for (let i = 0; i < 40; i++) E.push(s.spawnEnemy(['runner', 'runner', 'brute', 'spitter'][i % 4], 75 + i % 5, 44 + (i >> 1) * 0.7, 'wave')); for (const e of E) e.hp = e.max = 1e6;
    run(s, 45); assert.equal(E.filter(e => e.x > 60).length, 0, 'left outside'); for (const w of walls) assert.equal(w.hp, BUILD.wall.hp);
  }
});

test('out of sight they go round rock to the last known place, not to where the player is now', () => {
  const s = field(); for (let y = 47; y < 55; y++) s.rock[y * MAP_W + 64] = 1; for (let x = 64; x < 68; x++) s.rock[47 * MAP_W + x] = s.rock[54 * MAP_W + x] = 1; // a pocket open to the east
  const e = s.spawnEnemy('runner', 66, 50.5, 'hunt'); s.remember(e, 60, 50, false); s.player.x = 30; s.player.y = 20; let near = 99;
  run(s, 12, () => { if (s.t - e.contact < 9.9) near = Math.min(near, Math.hypot(e.x - 60, e.y - 50)); }); assert.ok(near < 1.5, 'came within ' + near.toFixed(1));
});

test('belts are walked across, machines are not; the player still passes everything', () => {
  const s = field(); for (let y = 40; y < 61; y++) s.put('belt', 63, y, 1); const e = s.spawnEnemy('brute', 66, 50.5, 'hunt'); run(s, 6);
  assert.ok(e.x < 62.5); for (const b of s.buildings.values()) if (b.type === 'belt' && b.x === 63) assert.equal(b.hp, BUILD.belt.hp);
  const p = field(); for (let y = 45; y < 56; y++) p.put('wall', 62, y); p.in.mx = 1; run(p, 1.5); assert.ok(p.player.x > 63.5, 'at ' + p.player.x);
});

test('hiding inside the station does not leave them standing about', () => {
  for (const k of ['runner', 'brute']) { const s = field(), h = s.hq(); s.cheat.god = false; Object.assign(s.player, { x: h.x + 1.5, y: h.y + 1.5 }); const e = s.spawnEnemy(k, h.x + 9, h.y + 4, 'hunt'); e.max = e.hp = 1e6; s.lamps = 0; const hp = h.hp, own = s.player.hp; run(s, 12); assert.ok(h.hp < hp || s.player.hp < own, k); assert.ok(!inside(s, e)); }
});

test('whatever is caught inside a building gets out, or breaks free', () => {
  const s = field(), a = s.spawnEnemy('runner', 66.5, 50.5, 'hunt'); s.put('smelter', 66, 50); const b = s.spawnEnemy('brute', 75.5, 50.5, 'hunt'); s.put('wall', 75, 50);
  const l = Sim.load(s.serialize()); for (const q of [s, l]) { run(q, 2); assert.equal(q.enemies.length, 2); for (const e of q.enemies) assert.ok(!q.foeHit(e.x, e.y), `${e.k} is still stuck`); }
  assert.ok(a.x !== 66.5 && b.x !== 75.5);
  const t = field(), c = t.spawnEnemy('brute', 70.5, 50.5, 'hunt'); for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) t.put('wall', 70 + i, 50 + j); run(t, 60); assert.ok(t.stats.lostBuildings > 0); assert.ok(!inside(t, c));
  const u = field(); u.put('smelter', 70, 50); const d = u.spawnEnemy('runner', 71, 51, 'wave'); assert.ok(!u.foeHit(d.x, d.y), 'nothing appears inside a machine');
});

test('flow fields stay correct with dear steps', () => {
  assert.ok(Object.values(DETOUR).every(v => Number.isInteger(v) && v > 0 && v < 32));
  const s = field(); for (const b of [...s.buildings.values()]) if (b.type !== 'hq') s.del(b); for (let y = 0; y < 72; y++) s.put('wall', 64, y); const f = s.field('X', [50 * MAP_W + 60]);
  assert.equal(f.d[50 * MAP_W + 63], 3); assert.equal(f.d[50 * MAP_W + 64], 3 + DETOUR.wall); assert.equal(f.d[50 * MAP_W + 70], 9 + DETOUR.wall);
});

// ---------- turrets ----------
const still = s => { s.cheat.freeze = true; return s; };
const gun = (s, x = 60, y = 50, o = {}) => Object.assign(s.put('gun', x, y, 0), { nr: 500 }, o);

test('a machine gun keeps its target until it is down', () => {
  const s = still(field()); gun(s); const g = s.at(60, 50), a = s.spawnEnemy('spitter', 66, 50.5, 'wave'); a.hp = a.max = 400; run(s, 0.5); assert.equal(g.tg, a.id);
  const b = s.spawnEnemy('spitter', 63.5, 50.5, 'wave'); b.hp = b.max = 400; run(s, 3); assert.equal(g.tg, a.id, 'a nearer one of the same kind does not matter'); assert.equal(b.hp, b.max);
  a.hp = 1; run(s, 0.6); assert.equal(g.tg, b.id, 'on to the next one at once');
  b.x = 50; run(s, 0.5); assert.equal(g.tg, 0, 'out of the fan');
});

test('whatever is tearing down a building comes first', () => {
  const s = still(field()); const g = gun(s), a = s.spawnEnemy('runner', 63, 50.5, 'wave'), b = s.spawnEnemy('runner', 66, 50.5, 'wave'); for (const e of [a, b]) e.hp = e.max = 300;
  run(s, 0.5); assert.equal(g.tg, a.id); run(s, 1, () => { b.bit = s.t; }); assert.equal(g.tg, b.id);
});

test('plain rounds go to what they can hurt, piercing rounds to the heavy one', () => {
  for (const [o, kind] of [[{ nr: 500 }, 'runner'], [{ nr: 0, ar: 500 }, 'brute']]) {
    const s = still(field()), g = gun(s, 60, 50, o), h = s.spawnEnemy('brute', 62.5, 50.5, 'wave'), r = s.spawnEnemy('runner', 66, 50.5, 'wave'); h.bit = s.t; r.hp = 32;
    run(s, 0.05, () => { h.bit = s.t; }); assert.equal(s.enemies.find(e => e.id === g.tg).k, kind);
  }
  const s = still(field()), g = gun(s), h = s.spawnEnemy('brute', 63, 50.5, 'wave'); run(s, 0.5); assert.equal(g.tg, h.id, 'better than nothing');
});

test('no round is spent on something already down', () => {
  const s = still(field()), G = [48, 49, 50, 51].map(y => gun(s, 60, y)), e = s.spawnEnemy('runner', 64, 50, 'wave'); e.hp = 1; run(s, 1);
  assert.equal(G.reduce((n, g) => n + 500 - g.nr, 0), 1);
});

test('the arc tower starts where it reaches the most', () => {
  const s = still(field()); s.put('generator', 20, 20).coal = 8; s.power.supply = 60; const g = s.put('arc', 60, 50, 0), lone = s.spawnEnemy('brute', 62, 47, 'wave'), pack = [[65, 51], [66, 52], [65, 53], [66, 50]].map(p => s.spawnEnemy('brute', ...p, 'wave'));
  s.updArc(g, 1, 1); assert.equal(lone.hp, lone.max); for (const e of pack) assert.ok(e.hp < e.max); assert.ok(pack.some(e => e.id === g.tg)); s.enemies = []; s.updArc(g, DT, 1); assert.equal(g.tg, 0);
});

// ---------- numbers ----------
test('one machine in ten stays away, however small the groups are', () => {
  assert.equal(TUNE_DEF.foeCount[0], 0.9);
  for (const n of [1, 2, 3, 7]) { const s = new Sim(1); let k = 0; for (let i = 0; i < 1000; i++) k += s.thin(n); assert.ok(Math.abs(k - 900 * n) <= 1, `${k} of ${1000 * n}`); }
  const s = new Sim(1); s.thin(1); assert.equal(Sim.load(s.serialize()).owe, s.owe); const j = JSON.parse(s.serialize()); delete j.owe; delete j.tune.foeCount; const o = Sim.load(JSON.stringify(j)); assert.equal(o.tune.foeCount, 0.9); assert.ok(Number.isInteger(o.thin(5)));
});

test('raids are thinned once, no matter how often their size is estimated', () => {
  class Full extends Sim { thin(n) { return n; } }
  const count = C => { let n = 0; for (let seed = 1; seed <= 5; seed++) { const s = new C(seed); s.enemies = []; for (let i = 0; i < 12; i++) { for (let k = 0; k < 9; k++) s.sizeWave(s.wave.n + 1); s.fireWave(); } n += s.wave.queue.length; } return n; };
  const k = count(Sim) / count(Full); assert.ok(Math.abs(k - 0.9) < 0.005, String(k));
});

test('a seed keeps its layout, its boss and its fixed guards', () => {
  class Full extends Sim { thin(n) { return n; } }
  let a = 0, b = 0; const heavy = s => s.enemies.filter(e => e.k === 'brute' || e.k === 'boss').map(e => [e.id, e.k, e.x, e.y]);
  for (let seed = 1; seed <= 30; seed++) {
    const s = new Sim(seed), f = new Full(seed); assert.deepEqual(s.crates, f.crates); assert.deepEqual(s.rock, f.rock); assert.deepEqual(heavy(s), heavy(f)); assert.equal(heavy(s).length, 4);
    const all = new Map(f.enemies.map(e => [e.id, e])); for (const e of s.enemies) assert.equal(all.get(e.id).x, e.x); a += s.enemies.length - 12; b += f.enemies.length - 12; // 12 fixed guards
  }
  assert.ok(Math.abs(a / b - 0.9) < 0.02, String(a / b)); const s = new Sim(1); s.tune.foeCount = 0.1; assert.equal(s.crowd(180), 180, 'the limit on the map is something else');
});

// ---------- belts with fixed corners ----------
const land = () => { const s = new Sim(1337); s.cheat.noWaves = s.cheat.free = true; s.enemies = []; s.crates = []; s.drops = []; s.rock.fill(0); return s; };
const sound = p => { assert.equal(new Set(p.map(String)).size, p.length, 'touches itself'); for (let i = 1; i < p.length; i++) assert.equal(Math.abs(p[i][0] - p[i - 1][0]) + Math.abs(p[i][1] - p[i - 1][1]), 1, 'gap'); };

test('routeVia passes every corner in order and never touches itself', () => {
  const s = land(), pts = [[24, 50], [30, 50], [30, 56], [24, 56], [24, 53]], p = s.routeVia(pts); sound(p);
  const at = pts.map(q => p.findIndex(c => c[0] === q[0] && c[1] === q[1])); assert.deepEqual(at, [...at].sort((a, b) => a - b)); assert.equal(at[0], 0); assert.equal(at.at(-1), p.length - 1); assert.ok(at.every(i => i >= 0));
  assert.equal(s.cmdBelt(s.planBelt(p, 'belt')), p.length); for (let i = 0; i + 1 < p.length; i++) { const b = s.at(...p[i]); assert.deepEqual([b.x + [1, 0, -1, 0][b.dir], b.y + [0, 1, 0, -1][b.dir]], p[i + 1]); }
});

test('routeVia without corners is the plain route, repeated points count once', () => {
  const s = land(); for (const [a, b] of [[[24, 50], [30, 57]], [[30, 57], [24, 50]], [[24, 50], [24, 50]]]) assert.deepEqual(s.routeVia([a, b]), s.route(...a, ...b));
  assert.deepEqual(s.routeVia([[24, 50]]), [[24, 50]]); assert.deepEqual(s.routeVia([[24, 50], [24, 50], [28, 50], [28, 50], [28, 54], [28, 54]]), s.routeVia([[24, 50], [28, 50], [28, 54]]));
});

test('routeVia refuses corners on buildings, plans, rock, frozen ground and its own line', () => {
  const s = land(), via = c => s.routeVia([[24, 50], c, [34, 50]]); assert.ok(via([28, 54])); s.put('wall', 28, 54); assert.equal(via([28, 54]), null); s.put('belt', 29, 54); assert.equal(via([29, 54]), null);
  assert.equal(s.cmdPlan('gun', 30, 54), null); assert.equal(via([30, 54]), null); s.rock[54 * MAP_W + 31] = 1; assert.equal(via([31, 54]), null); assert.equal(s.routeVia([[24, 50], [50, 20], [34, 50]]), null);
  assert.equal(s.routeVia([[24, 50], [28, 50], [26, 47], [28, 50], [34, 50]]), null); assert.equal(s.routeVia([[24, 50], [28, 50], [24, 50]]), null); for (const bad of [[], null, [[24.5, 50], [30, 50]], [[24, 50], [500, 50]]]) assert.equal(s.routeVia(bad), null);
});

test('routeVia joins machines and takes the other way round when the first leg is in the way', () => {
  const s = land(); s.put('smelter', 24, 50); const p = s.routeVia([[24, 50], [29, 54], [16, 36]]); sound(p); assert.ok(p.slice(2).every(([x, y]) => (s.at(x, y) || {}).type !== 'smelter')); assert.equal(s.at(...p.at(-1)).type, 'hq');
  let tried = 0, found = 0; const t = land(); for (let i = 0; i < 60; i++) { const r = () => [t.ri(22, 38), t.ri(46, 62)], pts = [r(), r(), r(), r()], q = t.routeVia(pts); if (new Set(pts.map(String)).size < 4) continue; tried++; if (!q) continue; found++; sound(q); for (const c of pts) assert.ok(q.some(k => String(k) === String(c))); }
  assert.ok(found >= tried * 0.9, `${found} of ${tried}`);
});
