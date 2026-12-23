// The sample yard: same rules as the full map, compact layout, three entry states.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DT } from '../src/sim.js';
import { makeYard } from '../src/scenario.js';
import { guide, yardGuide, describe } from '../src/guide.js';
import { ZONES, NODES, MAP_W, MAP_H } from '../src/data.js';
import { COPY } from '../src/copy.js';

const run = (s, sec, f) => { for (let i = 0; i < sec / DT; i++) { if (f) f(s); s.step(DT); } };
// Plain play: stand by the relay, shoot whatever is closest, dodge nothing.
const defend = s => { const p = s.player, e = s.enemies.filter(e => e.mode !== 'sleep').sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0]; s.in.fire = !p.held && p.cd <= DT && !p.reload && !!e && Math.hypot(e.x - p.x, e.y - p.y) < 11; if (e) { s.in.ax = e.x - p.x; s.in.ay = e.y - p.y; } };

test('sealed yard: relay, forge, runners and crates are close to the spawn point and reachable', () => {
  const s = makeYard(0), p = s.player, [x, y] = s.Z[1].pad, r = s.floodFrom(20, 38), d = (a, b) => Math.hypot(a - p.x, b - p.y);
  assert.ok(d(x + 1, y + 1) < 12); assert.ok([...s.buildings.values()].some(b => b.type === 'smelter' && b.cur && d(b.x, b.y) < 10));
  assert.ok(s.enemies.filter(e => e.k === 'runner' && e.mode === 'sleep' && d(e.x, e.y) < 16).length >= 3); assert.ok(s.enemies.every(e => e.k === 'runner' || e.k === 'boss'));
  assert.ok(s.crates.filter(c => d(c.x, c.y) < 16).length >= 2); for (const c of s.crates) assert.ok(r[Math.floor(c.y) * MAP_W + Math.floor(c.x)], 'crate ' + c.x + ',' + c.y);
  for (let z = 1; z < 4; z++) { assert.ok(r[s.Z[z].pad[1] * MAP_W + s.Z[z].pad[0]]); for (const n of s.Z[z].nests) assert.ok(r[n[1] * MAP_W + n[0]]); }
  assert.equal(s.zones[1].claimed, false); assert.equal(s.cmdBuild('wall', 46, 18), COPY.hints.buildBlocked); assert.equal(guide(s), null); assert.equal(yardGuide(s).cur, 0);
});

test('the full loop works by hand: walk, install, defend, claim, stabilise', () => {
  for (const seed of [1337, 7, 42]) {
    const s = makeYard(0, seed), p = s.player; s.in.ax = 1; run(s, 6, q => { q.in.mx = p.x < 48.2 ? 1 : 0; defend(q); }); s.in.mx = 0; s.in.use = true; run(s, 2.5, defend); s.in.use = false;
    assert.ok(s.zones[1].deploy, 'deploy seed ' + seed); assert.equal(yardGuide(s).cur, 1); assert.equal(s.whyNot('gun', 47, 16, true), null);
    run(s, 41, defend); assert.ok(s.zones[1].claimed, 'claimed seed ' + seed); assert.equal(yardGuide(s).cur, 2); run(s, 125, defend); assert.equal(s.zones[1].stab, 100); assert.equal(yardGuide(s), null);
  }
});

test('losing the relay freezes the yard again and a spare kit is waiting', () => {
  const s = makeYard(1), b = s.at(...s.Z[1].pad); assert.ok(s.zones[1].deploy); s.hurtBuilding(b, 1e6); assert.equal(s.zones[1].deploy, null); assert.equal(s.clean(48, 20), false); assert.equal(yardGuide(s).cur, 0); assert.ok(s.stock.relay_kit >= 1);
});

test('a lost claim can be retried from the gate', () => {
  for (const seed of [1, 7, 42]) {
    const s = makeYard(1, seed), p = s.player; s.helper.left = 0; s.hurtPlayer(1e6, true); assert.ok(p.dead); run(s, 4.2); assert.equal(p.dead, 0); assert.ok(Math.hypot(p.x - 39.5, p.y - 19.6) < 1); assert.equal(p.ammo, 16 * 16);
    if (s.zones[1].deploy) s.hurtBuilding(s.at(...s.Z[1].pad), 1e6); s.step(DT); assert.equal(p.bag.relay_kit, 1); run(s, 12, defend); assert.equal(p.dead, 0, 'survives at the gate, seed ' + seed);
    s.in.ax = 1; run(s, 6, q => { q.in.mx = p.x < 48.2 ? 1 : 0; defend(q); }); s.in.mx = 0; s.in.use = true; run(s, 2.5, defend); s.in.use = false; assert.ok(s.zones[1].deploy, 'redeploy seed ' + seed); assert.equal(s.cmdPlan('gun',47,16,0),null); run(s, 41, defend); assert.ok(s.zones[1].claimed, 'claimed seed ' + seed);
  }
});

test('stabilised yard: the salvager line reaches the works', () => {
  const s = makeYard(2), n = s.stats.auto.scrap || 0; s.cheat.noWaves = true; run(s, 90); assert.ok((s.stats.auto.scrap || 0) - n > 10); assert.equal(s.zones[1].stab, 100);
});

test('saving keeps the yard layout, the full map stays untouched', () => {
  const s = Sim.load(makeYard(1).serialize()); assert.equal(s.layout, 'yard'); assert.deepEqual(s.Z[1].pad, [49, 18]); assert.ok(s.zones[1].deploy); run(s, 5);
  const o = new Sim(1337); assert.equal(o.Z, ZONES); assert.equal(o.N, NODES); assert.deepEqual(ZONES[1].pad, [62, 11]);
  for (let i = 0; i < 3; i++) { const q = makeYard(i); for (let y = 0; y < MAP_H; y += 1) for (let x = 0; x < MAP_W; x++) { const d = describe(q, x + 0.5, y + 0.5); if (d) assert.ok(!/undefined|null|NaN/.test(d.t + d.d + (d.a || '') + (d.st || '')), JSON.stringify(d)); } }
});
