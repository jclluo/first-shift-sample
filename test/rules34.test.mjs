import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { Sim, DT } from '../src/sim.js'; import { MAP_W, TUNE_DEF } from '../src/data.js'; import { makeScenario } from '../src/scenario.js'; import { describe } from '../src/guide.js';

const run = (s, t, f) => { for (let i = 0; i < t / DT; i++) { if (f) f(); s.step(DT); } };
const quiet = () => { const s = new Sim(1337); s.cheat.noWaves = true; s.enemies = []; s.crates = []; s.drops = []; s.tune.alertGain = 0; return s; };
const field = () => { const s = quiet(); s.rock.fill(0); s.cheat.air = true; Object.assign(s.player, { x: 60, y: 50 }); Object.assign(s.helper, { on: true, x: 60, y: 49 }); s.in.ax = 1; s.in.ay = 0; run(s, 0.3); return s; };
const polar = (deg, d) => [60 + Math.cos(deg / 57.2958) * d, 50 + Math.sin(deg / 57.2958) * d];

test('the flashlight opens fifty degrees, and the lamp fires at nothing outside the light', () => {
  assert.equal(TUNE_DEF.torchArc[0], 50);
  for (const deg of [0, 15, 24, 26, 30, 34, 45, 90, 180]) {
    const s = field(); s.cheat.god = true; const [x, y] = polar(deg, 6), e = s.spawnEnemy('brute', x, y, 'hunt'); assert.equal(s.canSee(x, y), deg <= 25, deg + ' degrees');
    run(s, 2, () => { e.x = x; e.y = y; e.cd = 9; s.player.shotT=s.t; }); assert.equal(e.hp < e.max, deg <= 16, 'shot at ' + deg);
  }
  // It stops as soon as the target is out of the light, although the fight is still on.
  const s = field(); s.cheat.god = true; const e = s.spawnEnemy('brute', 66, 50, 'hunt'), hold = () => { e.x = 66; e.y = 50; e.cd = 9; s.player.shotT = s.t; }; run(s, 1, hold); assert.ok(e.hp < e.max); s.in.ax = -1; run(s, 0.5, hold); const h = e.hp; run(s, 1.5, hold); assert.equal(e.hp, h);
});

test('the escort lamp never lights anything further than ten tiles from the player', () => {
  assert.equal(TUNE_DEF.helperReach[0] + TUNE_DEF.helperLight[0], 10); const s = field(), p = s.player; s.cmdHelper(20, 50); let most = 0, lit = 0;
  run(s, 6, () => { s.in.mx = s.t % 4 < 2 ? 1 : 0; s.in.my = s.t % 4 < 2 ? 0 : 1; const f = s.helperFan(); if (f) { lit++; most = Math.max(most, Math.hypot(f.x - p.x, f.y - p.y) + f.r); } }); assert.ok(lit > 100); assert.ok(most < 11.1, 'at most one tile of lag while walking: ' + most.toFixed(2)); s.in.mx = s.in.my = 0; run(s, 1); if(s.helper.jam>s.t)run(s,1.5); const f = s.helperFan(); assert.ok(Math.hypot(f.x - p.x, f.y - p.y) + f.r <= 10.05);
});

test('filters come back at five seconds per second', () => {
  const s = quiet(), p = s.player; s.stock.filter = 9; p.air = 0.01; p.filter = 0; const total = () => s.airTotal() + p.fill; let last = total(); run(s, 1); assert.ok(Math.abs(total() - last - 5) < 0.2, String(total())); run(s, 16.6); assert.ok(total() < 90); run(s, 0.8); assert.ok(total() >= 89.9); assert.equal(p.filter, 3); assert.equal(s.stock.filter, 6, 'spares come out of the stock');
  last = 0; const b = quiet(); b.stock.filter = 9; b.player.air = 0.01; b.player.filter = 0; run(b, 20, () => { const v = b.airTotal() + b.player.fill; assert.ok(v - last < 0.2, 'no jumps'); last = v; });
  // Leaving early keeps what is there and stops the recovery.
  const t = quiet(); t.stock.filter = 9; t.player.air = 1; t.player.filter = 0; run(t, 3); const v = t.player.air; assert.ok(v > 15 && v < 17); t.player.x = 50; t.player.y = 18; run(t, 1); assert.ok(t.player.air < v); assert.equal(t.player.filter, 0);
  // Away from the station only the main tank recovers.
  const w = quiet(); w.player.x = 35; w.player.y = 60; w.player.air = 1; w.player.filter = 0; run(w, 15); assert.equal(w.player.air, w.maxAir()); assert.equal(w.player.filter, 0); const n = quiet(); n.stock.filter = 0; n.player.filter = 0; run(n, 10); assert.equal(n.player.filter, 0);
});

test('a blow pushes the rig away and says which side it came from', () => {
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, 1]]) { const s = field(), p = s.player, e = s.spawnEnemy('runner', 60 + dx, 50 + dy, 'hunt'); s.helper.on = false; s.lamps = 0; e.cd = 0; e.hot = s.t; run(s, 0.1); assert.ok(p.hp < 100); assert.ok(Math.abs(Math.cos(p.hitA) - dx) < 0.05 && Math.abs(Math.sin(p.hitA) - dy) < 0.05); assert.ok((p.x - 60) * dx + (p.y - 50) * dy < -0.1, 'away from it'); const c = s.cues.find(c => c[0] === 'hurt'); assert.ok((c[1] - 60) * dx + (c[2] - 50) * dy > 2); }
  const b = field(); b.bullets.push({ x: 58, y: 50, vx: 9, vy: 0, t: 1, dmg: 5, foe: true, tg: 0 }); run(b, 0.4); assert.ok(Math.cos(b.player.hitA) < -0.99); const a = field(); a.cheat.air = false; a.player.air = 0; a.player.filter = 0; run(a, 0.5); assert.ok(a.player.hp < 100); assert.equal(a.player.hitT, -99, 'an empty filter is no blow');
});

test('machine guns ignore a blackout and go dark when empty, arc towers the other way round', () => {
  const s = quiet(); s.rock.fill(0); const g = s.put('gun', 38, 18, 0); s.player.x = 20; s.player.y = 38; run(s, 0.3); assert.equal(s.power.supply, 0); assert.ok(s.canSee(44, 18.5)); g.nr = g.ar = 0; run(s, 0.3); assert.ok(!s.canSee(44, 18.5)); g.ar = 5; run(s, 0.3); assert.ok(s.canSee(44, 18.5));
  const t = quiet(); t.rock.fill(0); t.put('arc', 38, 18, 0); const m = t.put('generator', 27, 18); m.coal = 1; run(t, 1); assert.ok(t.canSee(43, 18.5)); m.coal = 0; m.fuel = 0; run(t, 1); assert.ok(!t.canSee(43, 18.5));
});

test('explored ground keeps its shape only', () => {
  const s = field(); s.crates.push({ id: 9001, x: 66, y: 50, z: 2 }); s.drops.push({ x: 65, y: 51, i: 'core', n: 1, cd: 9 }); run(s, 0.3); assert.equal(describe(s, 66, 50).ic, 'crate'); s.in.ax = -1; run(s, 0.3); assert.ok(s.isKnown(66, 50)); assert.ok(!s.spots(s.crates[0]) && !s.spots(s.drops[0])); assert.notEqual((describe(s, 66, 50) || {}).ic, 'crate');
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8') + readFileSync(new URL('../src/guide.js', import.meta.url), 'utf8'); assert.ok(!ui.includes('待机') && !ui.includes("text('!'"));
});

test('saves of earlier versions take over the new defaults, not hand-set values', () => {
  const j = JSON.parse(makeScenario(1).serialize()); delete j.rules; Object.assign(j.tune, { torchArc: 90, helperReach: 14, helperLight: 7 }); delete j.tune.filterFill; const s = Sim.load(JSON.stringify(j)); assert.equal(s.tune.torchArc, 50); assert.equal(s.tune.helperReach, 6); assert.equal(s.tune.helperLight, 7); assert.equal(s.tune.filterFill, 5);
  s.tune.torchArc = 90; assert.equal(Sim.load(s.serialize()).tune.torchArc, 90, 'set by hand since');
});
