import test from 'node:test'; import assert from 'node:assert/strict';
import { Sim, DT } from '../src/sim.js'; import { MAP_W, MAP_H, SQUAD } from '../src/data.js'; import { COPY } from '../src/copy.js'; import { makeGuided, makeScenario, makeYard } from '../src/scenario.js';

const run = (s, t, f) => { for (let i = 0; i < t / DT; i++) { if (f) f(); s.step(DT); } };
const count = (s, n) => s.cues.filter(c => c[0] === n).length;
// Open ground in the greenhouse sector with the escort lamp on duty.
const field = squad => { const s = new Sim(1337, '', squad); s.cheat.noWaves = true; s.enemies = []; s.crates = []; s.drops = []; s.tune.alertGain = 0; s.rock.fill(0); s.cheat.air = true; Object.assign(s.player, { x: 60, y: 50 }); Object.assign(s.helper, { on: true, x: 60, y: 49 }); s.in.ax = 1; s.in.ay = 0; run(s, 0.5); return s; };

test('the escort lamp waits at the station until there is power', () => {
  const g = makeGuided(1337); run(g, 1); assert.equal(g.escort(), null); assert.equal(g.cmdHelper(25, 38), COPY.helper.away); const m = g.put('generator', 27, 18); m.coal = 5; run(g, 3); assert.ok(g.escort()); assert.ok(g.events.some(e => e.msg === COPY.helper.ready));
  for (const s of [makeScenario(1), makeYard(0)]) { assert.ok(s.escort()); assert.ok(!s.events.some(e => e.msg === COPY.helper.ready)); }
});

test('it lights the spot it is sent to, never the way there', () => {
  const s = field(), e = s.spawnEnemy('runner', 52, 50, 'sleep'); assert.ok(!s.sighted(e)); assert.equal(s.helperFan(), null, 'no light while it follows'); assert.ok(s.canSee(58.5,50),'within the player circle'); assert.ok(!s.canSee(57.9,50),'companion has no passive light');
  assert.equal(s.cmdHelper(51, 50), null); run(s, 0.1); assert.equal(s.helperFan(), null); run(s, 1.4); assert.ok(s.helperFan()); assert.ok(s.sighted(e)); assert.ok(s.isKnown(50, 52)); assert.equal(s.helperState(), 'light');
  s.cmdHelper(60.5, 50.5); run(s, 1.5); assert.equal(s.helperFan(), null, 'called back'); assert.ok(!s.sighted(e)); s.cmdHelper(20, 50); assert.equal(Math.round(s.player.x - s.helper.order.x), s.tune.helperReach); s.player.x = 63; run(s, 0.1); assert.equal(Math.round(s.player.x - s.helper.order.x), s.tune.helperReach, 'pulled along'); s.rock[50 * MAP_W + 60] = 1; s.rock[49 * MAP_W + 60] = 1; run(s, 0.1); assert.equal(Math.round(s.helper.order.x), 57); s.player.x = 63.5; run(s, 0.1); assert.equal(s.helper.order, null, 'called back once a wall is in between');
});

test('it does not look behind walls', () => {
  const s = field(), e = s.spawnEnemy('runner', 52, 50, 'sleep'); for (let y = 40; y < 60; y++) s.rock[y * MAP_W + 56] = 1; const seen = s.known.slice(); let leak = 0;
  s.cmdHelper(51, 50); run(s, 3, () => { if (s.sighted(e)) leak++; }); assert.ok(s.helper.x > 57); assert.equal(leak, 0); for (let y = 42; y < 58; y++) assert.equal(s.known[y * MAP_W + 54], seen[y * MAP_W + 54]);
});

test('it holds its fire until the player has been discovered or shoots', () => {
  const s = field(), e = s.spawnEnemy('brute', 67, 50, 'wave'); e.hold = true; const still = () => { e.x = 67; e.y = 50; e.cd = 9; }; run(s, 2, still); assert.ok(s.sighted(e)); assert.equal(e.hp, e.max, 'seen, but quiet');
  s.in.fire = true; s.in.ay = 0.45; run(s, 0.2, still); s.in.fire = false; s.in.ay = 0; s.bullets = []; const h = e.hp; run(s, 1.5, still); assert.ok(e.hp < h, 'covers once the player fired');
  const t = field(), q = t.spawnEnemy('runner', 66, 50, 'sleep'); run(t, 1); assert.equal(q.hp, q.max, 'leaves sleeping machines alone'); t.rouse(q); run(t, 0.5); assert.equal(q.hp,q.max,'no automatic fire before an attack');t.cmdHelper(q.x,q.y);run(t,.6);assert.ok(q.hp<q.max,'a deliberate order covers the player');
  // Something behind the player in the dark: no shot may give it away.
  const d = field(); d.cheat.god = true; const b = d.spawnEnemy('brute', 52, 50, 'hunt'); d.cues = []; run(d, 1, () => { b.x = 52; b.y = 50; }); assert.equal(count(d, 'turret'), 0); assert.equal(b.hp, b.max);
});

test('one restart per trip, the bag stays, the next wreck is final', () => {
  const s = field(), p = s.player; p.bag = { core: 2 }; s.hurtPlayer(1e6); assert.ok(p.saved && p.dead > 0); assert.equal(s.torch(), null); assert.equal(s.metrics.deaths, 0); run(s, 4); assert.equal(p.dead, 0); assert.equal(p.saved, false); assert.deepEqual(p.bag, { core: 2 }); assert.ok(Math.hypot(p.x - 60, p.y - 50) < 1); assert.ok(p.hp >= 40 && p.hp < 60); assert.equal(s.drops.length, 0);
  s.hurtPlayer(1e6); assert.ok(p.hp > 0, 'a moment to get away'); run(s, 2.1); s.hurtPlayer(1e6); assert.ok(!p.saved && p.dead > 2.6); assert.equal(s.metrics.deaths, 1); assert.ok(s.drops.some(d => d.bag)); run(s, 5); assert.ok(s.nearHq()); assert.equal(s.helper.left, 0); run(s, 9);assert.equal(s.helper.left,0);run(s,17); assert.equal(s.helper.left, 1, 'back after a quiet while at the station');
  // Out of filters: the restart leaves enough to act on.
  const t = field(); t.cheat.air = false; t.player.air = 0; t.player.hp = 1; run(t, 4); assert.ok(t.player.hp > 0 && t.player.air > 8);
});

test('two or more: no lamp, more machines, the same strength each', () => {
  const s = field(2); assert.equal(s.escort(), null); s.hurtPlayer(1e6); assert.ok(!s.player.saved && s.metrics.deaths === 1);
  const one = new Sim(5), rows = [1, 2, 3, 4].map(n => { const q = new Sim(5, '', n); assert.ok(Math.abs(q.waveBudget(6) / one.waveBudget(6) - SQUAD[n].foes) < 1e-9); assert.equal(q.enemies.filter(e => e.k === 'boss').length, 1); for (const e of q.enemies) assert.equal(e.max, one.enemies.find(o => o.k === e.k).max); return q.enemies.length; });
  assert.ok(rows[0] < rows[1] && rows[1] < rows[2] && rows[2] < rows[3], rows.join());
});

test('raids come from as many sides as the size of the shift allows', () => {
  for (const n of [1, 2, 3, 4]) {
    const s = new Sim(9, '', n), got = new Set(); s.zones[1].claimed = true; s.planWave(); for (let i = 0; i < 40; i++) { s.planWave(); const f = s.wave.plan.from; assert.equal(new Set(f.map(String)).size, f.length); got.add(f.length); }
    const [lo, hi] = SQUAD[n].dirs; assert.deepEqual([...got].sort(), lo === hi ? [lo] : [lo, hi]); s.fireWave(); assert.ok(new Set(s.wave.queue.map(q => q[1] + ',' + q[2])).size <= hi);
  }
  const s = new Sim(9, '', 4); for (let i = 0; i < 20; i++) { s.planWave(); assert.equal(s.wave.plan.from.length, 2, 'only two gates lead into frozen land at the start'); }
});

test('a new size takes effect with the next raid and is saved', () => {
  const s = makeScenario(1); s.cmdSquad(3); assert.equal(s.squad, 1); assert.ok(s.escort()); const t = Sim.load(s.serialize()); assert.equal(t.squadNext, 3); t.fireWave(); assert.equal(t.squad, 3); assert.equal(t.escort(), null); assert.equal(t.wave.plan.from.length, 2); t.cmdSquad(9); assert.equal(t.squadNext, 3);
  const g = makeGuided(3); g.cmdSquad(2); assert.equal(g.squad, 2, 'before the first raid at once');
  // Saves from v0.3.1 know neither.
  const j = JSON.parse(s.serialize()); j.player = j.players[0]; for (const k of ['players', 'squad', 'squadNext', 'helper']) delete j[k]; for (const k of ['shotT', 'hitT', 'guard', 'saved']) delete j.player[k]; delete j.wave.plan.from; for (const k in j.tune) if (k.startsWith('helper')) delete j.tune[k];
  const o = Sim.load(JSON.stringify(j)); assert.equal(o.players.length, 1); run(o, 1); assert.ok(o.escort()); o.fireWave(); assert.ok(o.wave.queue.length); assert.equal(o.squad, 1);
});

test('crates hold more for a larger shift', () => {
  const sum = n => { let v = 0; const s = new Sim(2, '', n); for (const c of [...s.crates]) s.openCrate(c); for (const d of s.drops) v += d.n; return v; }; const a = sum(1), b = sum(4); assert.ok(b / a > 1.8 && b / a < 2.8, `${a} ${b}`);
});

test('the simulation carries several players', () => {
  const s = field(2); s.join(); const [a, b] = s.players; Object.assign(b, { x: 90, y: 50 }); s.inputs[1].ax = 1; s.inputs[1].my = 1; run(s, 1); assert.equal(a.y, 50); assert.ok(b.y > 52.6 && b.y < 52.9, 'own input at winter walking speed'); assert.ok(s.canSee(98, b.y) && s.canSee(66, 50), 'they share what they see');
  const e = s.spawnEnemy('runner', 91, b.y, 'hunt'); e.cd = 0; const h = b.hp; s.inputs[1].my = 0; run(s, 1.8); assert.ok(b.hp < h); assert.equal(a.hp, s.maxHp()); assert.equal(s.player, a);
  s.as(1, () => { s.addBag('core'); s.hurtPlayer(1e6); }); assert.ok(b.dead > 0 && !a.dead); assert.ok(s.drops.some(d => d.i === 'core' && Math.hypot(d.x - b.x, d.y - b.y) < 2)); const t = Sim.load(s.serialize()); assert.equal(t.players.length, 2); assert.equal(t.inputs.length, 2); run(t, 0.5);
});
