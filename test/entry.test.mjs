// Arrival by truck, the way out of the station, and the reach of the escort lamp while the player moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DT } from '../src/sim.js';
import { MAP_W, ARRIVAL } from '../src/data.js';
import { TRUCK, HATCH } from '../src/entry.js';
import { makeGuided, makeScenario, makeYard } from '../src/scenario.js';

const run = (s, sec, f) => { for (let i = 0; i < sec / DT; i++) { if (f) f(); s.step(DT); } };

test('a shift starts with the truck driving in, and the player takes over at the end of the dismount', () => {
  const s = makeGuided(1337, 1, true), p = s.player, heard = []; s.in.mx = 1; let last = -99, seen = false;
  for (let i = 0; i < 5.6 / DT && p.enter; i++) {
    s.step(DT); heard.push(...s.cues.map(c => c[0]).filter(n => n.startsWith('truck'))); s.cues = [];
    assert.ok(s.truckX() >= last, 'never backwards'); last = s.truckX(); if (s.inside()) assert.equal(s.torch(), null); if (s.canSee(12.5, 35.5)) seen = true;
  }
  assert.equal(p.enter, null); assert.ok(s.t >= ARRIVAL.ready - 0.01 && s.t < ARRIVAL.ready + 0.04, `control at ${s.t.toFixed(2)}`); assert.deepEqual(heard, ['truckDrive', 'truckBrake', 'truckOff', 'truckDoor']); assert.ok(seen, 'the headlights show the broken line');
  assert.equal(s.truckX(), TRUCK.x); assert.ok(Math.hypot(p.x - TRUCK.out[0], p.y - TRUCK.out[1]) < 0.1); run(s, 0.5); assert.ok(p.x > TRUCK.out[0] + 1, 'steerable');
});

test('the lights of the arrival follow each other: gate and markers, a dark beat, the cab, headlights, flashlight, panels', () => {
  const s = makeGuided(1337, 1, true), p = s.player, before = n => { while (p.enter && p.enter.t < n - DT * 1.5) s.step(DT); return s.arrivalGlow(); };
  assert.equal(before(ARRIVAL.gateOn).gate, 0);
  const rising = before((ARRIVAL.gateOn + ARRIVAL.gateLit) / 2).gate;
  assert.ok(rising > 0 && rising < 1);
  assert.equal(before(ARRIVAL.approach).gate, 1);
  assert.ok(s.truckX() + TRUCK.w < 0, 'truck still outside when the gate is lit');
  before(ARRIVAL.brake);
  assert.ok(s.truckX() > TRUCK.gate);
  assert.ok(ARRIVAL.door >= ARRIVAL.off + 0.44, 'the door waits until the engine has rung out'); assert.ok(s.isKnown(2, 36) && s.isKnown(6, 36), 'the gate is not hidden by fog, even before the first step'); assert.ok(!s.isKnown(12.5, 35.5));
  let q = before(ARRIVAL.off); assert.deepEqual([q.gate, q.mark, q.cab], [1, 1, 0]); assert.equal(s.truckFan(), null);
  q = before(ARRIVAL.door); assert.deepEqual([q.gate, q.mark, q.cab], [1, 0, 0], 'only the gate lamp in the quiet beat');
  q = before(ARRIVAL.light); assert.ok(q.cab > 0.5); assert.equal(s.truckFan(), null);
  let k = 0, r = 0; while (p.enter.t < ARRIVAL.lit) { s.step(DT); const f = s.truckFan(); if (f) { assert.ok(f.k >= k && f.r >= r && f.r <= 11, 'the beam only grows'); k = f.k; r = f.r; } } assert.ok(k > 0.99 && r > 10.9);
  before(ARRIVAL.land); assert.ok(!s.inside()); assert.equal(s.torch(), null, 'no flashlight before the landing'); while (p.enter && p.enter.t < ARRIVAL.land) s.step(DT); assert.ok(s.torch());
  assert.equal(s.hudReveal(), 0); while (p.enter) s.step(DT); assert.equal(s.arrivalGlow().cab, 1); assert.equal(s.hudReveal(), 0); run(s, 0.4); assert.ok(s.hudReveal() > s.hudReveal(0.4), 'the goal comes first'); assert.ok(s.arrivalGlow().cab < 1);
  run(s, 0.7); assert.equal(s.hudReveal(0.4), 1); assert.equal(s.arrivalGlow().cab, 0); assert.equal(s.truckFan().r, 11);
  assert.equal(makeGuided(1337).hudReveal(), 1); assert.equal(makeScenario(1).hudReveal(), 1); assert.equal(makeScenario(1).arrivalGlow(), null);
});

test('skipping with the cab open lets it close behind the rig', () => {
  const s = makeGuided(1337, 1, true); run(s, 4); assert.ok(s.skipEntry()); assert.ok(s.truckDoor() > 0.99); assert.ok(s.torch() && s.truckFan().r === 11); run(s, 1.1); assert.equal(s.truckDoor(), 0); assert.equal(s.hudReveal(0.4), 1);
  const early = makeGuided(1337, 1, true); run(early, 1); early.skipEntry(); assert.equal(early.truckDoor(), 0); assert.equal(early.hudReveal(), 1);
});

test('skipping the ride ends in the same place, and both survive a save', () => {
  const a = makeGuided(1337, 1, true); run(a, 1); const b = Sim.load(a.serialize()); assert.equal(b.truckX(), a.truckX()); assert.ok(b.skipEntry()); assert.ok(!b.skipEntry()); run(a, 5.6);
  assert.deepEqual([b.player.x, b.player.y].map(v => v.toFixed(2)), [a.player.x, a.player.y].map(v => v.toFixed(2))); assert.ok(Sim.load(b.serialize()).truckFan());
  assert.equal(new Sim(1).truck, null); assert.equal(makeScenario(1).truck, null); assert.equal(makeGuided(1337).player.enter, null, 'without a ride the player stands beside the truck');
});

test('headlights are real light, stop at walls and go out once the station has power, for good', () => {
  const s = makeGuided(1337); run(s, 0.3); s.player.x = 30; s.player.y = 45; s.in.ax = 1; run(s, 0.3); assert.ok(s.canSee(13, 36)); assert.ok(!s.canSee(5, 40));
  const column = [34, 35, 36, 37].map(y => y * MAP_W + 10); for (const i of column) s.rock[i] = 1; run(s, 0.3); assert.ok(!s.canSee(13, 36)); for (const i of column) s.rock[i] = 0; run(s, 0.3); assert.ok(s.canSee(13, 36));
  const g = s.put('generator', 27, 18); g.coal = 2; run(s, 4); assert.ok(s.lamps > 0.5); assert.equal(s.truckFan(), null); s.buildings.delete(g.id); g.coal = g.fuel = 0; s.power.supply = 0; run(s, 6); assert.equal(s.truckFan(), null);
});

test('nothing can be built where the truck stands', () => {
  const s = makeGuided(1337); s.cheat.free = true; assert.ok(s.cmdBuild('wall', 5, 36, 0)); assert.equal(s.cmdBuild('wall', 5, 38, 0), null); const r = s.route(2, 34, 6, 38); assert.ok(r && r.every(([x, y]) => !s.truckAt(x, y)));
});

test('a wrecked rig comes back through the station door', () => {
  const s = makeScenario(1), p = s.player; s.cheat.noWaves = true; s.enemies = []; s.cues = []; p.dead = 0.05; run(s, 0.1); assert.equal(p.enter.k, 'door'); assert.ok(s.inside() && s.torch() === null); assert.ok(s.cues.some(c => c[0] === 'stationDoor'));
  assert.ok(Math.hypot(p.x - HATCH[0], p.y - HATCH[1]) < 0.3); s.in.mx = 1; run(s, 0.5); assert.ok(s.stationDoor() > 0.95 && !s.inside()); assert.equal(p.x, HATCH[0], 'not steerable on the threshold'); run(s, 0.8); assert.equal(p.enter, null); assert.ok(p.x > HATCH[0]); run(s, 1); assert.equal(s.stationDoor(), 0);
  const y = makeYard(0); y.player.dead = 0.05; run(y, 0.2); assert.equal(y.player.enter, null, 'the yard has no station in reach');
});

test('the escort lamp lights nothing beyond ten tiles, however fast the player moves away', () => {
  for (const [mx, my, dash] of [[-1, 0, false], [0, 1, false], [-1, 0, true]]) {
    const s = makeScenario(1), p = s.player; s.cheat.noWaves = s.cheat.freeze = true; s.enemies = []; s.rock.fill(0); p.x = 60; p.y = 40; run(s, 0.5); assert.equal(s.cmdHelper(80, 40), null); run(s, 2); let far = 0, on = 0;
    s.in.mx = mx; s.in.my = my; run(s, 2, () => { if (dash) s.cmdDash(); const f = s.helperFan(); if (f) { on++; far = Math.max(far, Math.hypot(f.x - p.x, f.y - p.y) + f.r); } });
    assert.ok(on > 20); assert.ok(far <= s.tune.helperReach + s.tune.helperLight + 0.15, `${far.toFixed(2)} tiles`);
  }
});
