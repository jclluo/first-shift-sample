import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, readdirSync } from 'node:fs';
import { Sim, DT, zoneAt } from '../src/sim.js'; import { MAP_W, MAP_H, BUILD } from '../src/data.js'; import { COPY } from '../src/copy.js';
import { makeGuided, makeScenario } from '../src/scenario.js'; import { guide, describe } from '../src/guide.js'; import { packKnown, unpackKnown, cast } from '../src/sight.js'; import { playthrough } from './bot.mjs';

const run = (s, t) => { for (let i = 0; i < t / DT; i++) s.step(DT); };
// A quiet map with the player in the open part of the greenhouse sector.
const fresh = () => { const s = new Sim(1337); s.cheat.noWaves = true; s.enemies = []; s.crates = []; s.drops = []; s.tune.alertGain = 0; return s; };
const field = () => { const s = fresh(); s.rock.fill(0); s.player.x = 60; s.player.y = 50; s.cheat.air = true; s.in.ax = 1; s.in.ay = 0; s.step(DT); return s; };

test('the flashlight shows a fan in front, stopped by walls', () => {
  const s = field(); assert.ok(s.canSee(68, 50)); assert.ok(s.canSee(68, 53)); assert.ok(!s.canSee(66, 54)); assert.ok(!s.canSee(55, 50), 'behind'); assert.ok(s.canSee(60, 51.5), 'close vision includes 1.5 tiles'); assert.ok(!s.canSee(72, 50), 'too far');
  s.rock[50 * MAP_W + 63] = 1; assert.ok(!s.canSee(68, 50.5)); assert.ok(s.canSee(62, 50.5)); assert.equal(+cast(s.rock, 60, 50.5, 0, 11).toFixed(3), 3); s.cheat.reveal = true; assert.ok(s.canSee(55, 50));
});

test('explored ground is remembered, machines in it are not', () => {
  const s = field(), e = s.spawnEnemy('runner', 67, 50, 'sleep'); s.crates.push({ id: 9001, x: 66, y: 51, z: 2 }, { id: 9002, x: 54, y: 50, z: 2 }); run(s, 0.3);
  assert.ok(s.sighted(e) && s.isKnown(67, 50) && s.crates[0].seen && !s.crates[1].seen); assert.equal(describe(s, 67, 50).ic, 'runner'); assert.equal((describe(s, 54, 50) || {}).ic === 'crate', false);
  s.in.ax = -1; run(s, 0.3); assert.ok(!s.sighted(e)); assert.ok(s.isKnown(67, 50)); assert.ok(s.crates[1].seen); assert.notEqual((describe(s, 67, 50) || {}).ic, 'runner'); assert.notEqual((describe(s, 66, 51) || {}).ic, 'crate', 'nor are supplies');
});

test('station lamps come on with power, bridge a short gap and go out in a blackout', () => {
  const s = fresh(); run(s, 0.5); assert.equal(s.lamps, 0); assert.ok(!s.canSee(5, 5)); const m = s.put('generator', 27, 18); m.coal = 1; run(s, 2); assert.equal(s.lamps, 1); assert.ok(s.canSee(5, 5)); assert.ok(s.isKnown(5, 5)); assert.ok(s.events.some(e => e.msg === COPY.light.powered));
  m.coal = 0; m.fuel = 0; run(s, 1.5); assert.ok(s.canSee(5, 5), 'a short gap'); run(s, 3); assert.equal(s.lamps, 0); assert.ok(!s.canSee(5, 5)); assert.ok(s.isKnown(5, 5)); assert.ok(s.events.some(e => e.msg === COPY.light.blackout)); assert.ok(!s.canSee(60, 20));
});

test('turrets see and hit only what stands in their own fan', () => {
  for (const type of ['gun', 'arc']) {
    const s = fresh(); s.cheat.god = true; s.rock.fill(0); s.put('generator', 20, 20).coal = 8; s.power.supply = 60; const g = s.put(type, 30, 40, 0); run(s, 0.3);
    const front = s.spawnEnemy('brute', 35, 40.5, 'wave'), back = s.spawnEnemy('brute', 26, 40.5, 'wave'); s.cheat.freeze = true; run(s, 2); assert.ok(front.hp < front.max, type); assert.equal(back.hp, back.max, type + ' does not turn round');
    s.enemies = [back]; s.cmdRotate(g.id); s.cmdRotate(g.id); assert.equal(g.dir, 2); run(s, 1.5); assert.ok(back.hp < back.max, type + ' after turning');
    const h = back.hp; s.rock[40 * MAP_W + 28] = s.rock[41 * MAP_W + 28] = s.rock[39 * MAP_W + 28] = 1; run(s, 1); assert.equal(back.hp, h, type + ' is stopped by a wall');
  }
  const s = fresh(); s.player.x = 20; s.player.y = 38; s.in.ax = -1; s.put('gun', 38, 18, 0); s.rock.fill(0); run(s, 0.3); assert.ok(s.canSee(44, 18.5), 'light beyond the gate'); assert.ok(!s.canSee(47.5, 18.5));
  assert.equal(new Sim(1).facing(38, 18), 0); const p = fresh(); p.cheat.free = true; p.cmdPlan('gun', 24, 38, 3); assert.ok(p.plans.length); p.cmdRotate(p.plans[0].id); assert.equal(p.plans[0].dir, 0); run(p, 6); assert.equal(p.at(24, 38).dir, 0); assert.equal(p.at(24, 38).ang, 0);
});

test('the first strike out of the dark is wound up, later ones are not', () => {
  const s = field(); s.in.ax = 1; const e = s.spawnEnemy('runner', 59, 50, 'hunt'); e.cd = 0; const hp = s.player.hp; s.cues = []; run(s, 1.2);
  assert.equal(s.player.hp, hp, 'time to turn round'); assert.equal(s.cues.filter(c => c[0] === 'runnerWind').length, 1); run(s, 0.6); assert.ok(s.player.hp < hp); assert.ok(s.cues.some(c => c[0] === 'runnerStrike')); const h = s.player.hp; s.player.hurt = 0; run(s, 0.75); assert.ok(s.player.hp < h, 'normal rhythm afterwards'); assert.equal(s.cues.filter(c => c[0] === 'runnerWind').length, 1);
  const t = field(), q = t.spawnEnemy('runner', 61, 50, 'hunt'); q.cd = 0; t.cues = []; const a = t.player.hp; run(t, 0.4); assert.ok(t.player.hp < a, 'in the light it simply strikes'); assert.ok(!t.cues.some(c => c[0] === 'runnerWind'));
});

test('raids are not announced and keep no fixed rhythm', () => {
  const s = new Sim(3), next = []; for (let i = 0; i < 6; i++) { const n = s.evN; s.fireWave(); assert.equal(s.evN, n, 'no message'); next.push(Math.round(s.wave.next)); } assert.ok(new Set(next).size > 3); assert.ok(next.every(n => n >= 90 && n <= 150)); assert.ok(s.cues.some(c => c[0] === 'shutter'));
  s.player.x = 55; s.player.y = 18; const n = s.evN; s.addAlert(1000); assert.equal(s.evN, n, 'nor the noise one makes'); assert.ok(s.enemies.some(e => e.mode === 'hunt'));
  // Nothing the interface reads may bring the old panels back.
  const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8'); for (const w of ['W.next', 'plan.units', 'p.alert', "'enemyNear'", 'drawFog', '波来袭']) assert.ok(!ui.includes(w), w);
  for (const f of readdirSync(new URL('../text/', import.meta.url))) assert.ok(!/波来袭|警戒 \d|拆除队正在赶来/.test(readFileSync(new URL('../text/' + f, import.meta.url), 'utf8')), f);
});

test('saves keep the explored map; older saves get turrets that face the gates', () => {
  const k = new Uint8Array(MAP_W * MAP_H); for (const i of [0, 5, 6, 900, k.length - 1]) k[i] = 1; assert.deepEqual(unpackKnown(packKnown(k)), k);
  const s = makeScenario(2); s.player.x = 60; s.player.y = 50; run(s, 0.5); const t = Sim.load(s.serialize()); assert.deepEqual(t.known, s.known); assert.equal(t.lamps, 1); assert.ok(s.serialize().length < 2e6);
  const j = JSON.parse(s.serialize()); delete j.known; delete j.lamps; for (const b of j.b) if (b.type === 'gun') b.dir = 3; const o = Sim.load(JSON.stringify(j)); run(o, 0.3); for (const b of o.buildings.values()) if (b.type === 'gun' && b.x === 38) assert.equal(b.dir, 0); assert.ok(o.isKnown(20, 20)); assert.ok(o.canSee(20, 20));
});

test('a newcomer can finish the opening by flashlight', () => {
  const g = makeGuided(1337), p = g.player; assert.equal(g.lamps, 0); g.in.ax = -1; run(g, 0.3);
  for (const d of g.drops.filter(d => d.first)) assert.ok(d.seen || Math.hypot(d.x - p.x, d.y - p.y) < 11, 'first plates');
  assert.ok(guide(g, {}).at, 'the guide points at them'); for (let a = 0; a < 6.3; a += 0.4) { g.in.ax = Math.cos(a); g.in.ay = Math.sin(a); run(g, 0.12); }
  assert.ok(g.isKnown(13.5, 38.5)); assert.ok(g.isKnown(12.5, 35.5) && g.isKnown(13.5, 35.5), 'the gap in the belt shows from the starting point'); assert.ok(g.drops.filter(d => d.first).every(d => d.seen));
  // The scripted player builds up to the first generator. Every site has to be in reach of the light from where it stands while the drones work.
  const s = new Sim(1337), sites = []; const raise = s.raise.bind(s); s.raise = (type, x, y, ...r) => { const d = Math.hypot(x + 0.5 - s.player.x, y + 0.5 - s.player.y); sites.push([type, x, y, s.isKnown(x, y) || d <= 11 && s.clearLine(s.player.x, s.player.y, x + 0.5, y + 0.5)]); return raise(type, x, y, ...r); };
  try { playthrough(s, m => { if (m.includes('power')) throw new Error('enough'); }); } catch (e) { assert.equal(e.message, 'enough'); }
  assert.ok(sites.length > 8); const far = sites.filter(q => !q[3]); assert.deepEqual(far, []); run(s, 12); assert.equal(s.lamps, 1, 'lamps on at ' + Math.round(s.t) + ' s'); assert.ok(s.t < 240);
});

// Reported by an independent check of v0.3.1.
test('a warning that was broken off is given again', () => {
  for (const k of ['boss', 'spitter']) {
    const s = field(), p = s.player; s.cheat.god = true; const e = s.spawnEnemy(k, 58, 50, 'hunt'); e.cd = 0; e.s1 = e.s2 = 1e9; const winds = () => s.cues.filter(c => c[0] === k + 'Wind').length, strikes = () => s.cues.filter(c => c[0] === k + 'Strike').length;
    s.cues = []; run(s, 0.3); assert.equal(winds(), 1, k); assert.equal(strikes(), 0, k);
    if (k === 'boss') p.x = 80; else { s.cheat.god = false; s.hurtPlayer(1e6, true); s.cheat.god = true; } run(s, 6); p.dead = 0; e.x = 58; e.y = 50; p.x = 60; p.y = 50; e.cd = 0; s.cues = []; run(s, 0.6);
    assert.equal(strikes(), 0, k + ' does not strike at once'); assert.equal(winds(), 1, k + ' warns again'); run(s, 1.4); assert.ok(strikes() > 0, k);
  }
});

test('the arc tower does not chain out of its fan', () => {
  const s = fresh(); s.cheat.god = true; s.rock.fill(0); s.put('generator', 20, 20).coal = 8; s.power.supply = 60; s.put('arc', 30, 40, 0); run(s, 0.3); s.cheat.freeze = true;
  const mk = (x, y) => s.spawnEnemy('brute', x, y, 'wave'), a = mk(31.5, 41), near = mk(33, 41.5), out = [mk(29, 42.2), mk(27.5, 41)]; run(s, 2); assert.ok(a.hp < a.max && near.hp < near.max); for (const e of out) assert.equal(e.hp, e.max);
});

test('the build tools say nothing about ground nobody has seen', () => {
  const s = new Sim(1337); s.cheat.free = true; for (const k in BUILD) if (BUILD[k].tech) s.tech[BUILD[k].tech] = true; const seen = new Set();
  for (let y = 0; y < MAP_H - 2; y++) for (let x = 45; x < MAP_W - 2; x++) for (const t of ['belt', 'gun', 'salvager', 'miner']) seen.add(s.whyNot(t, x, y, true)); assert.deepEqual([...seen], [COPY.hints.buildBlocked]);
});

test('the volley of the heat well is heard coming out of the dark', () => {
  const s = field(); s.cheat.god = true; const e = s.spawnEnemy('boss', 50, 50, 'hunt'); e.s1 = 2; s.cues = []; let cue = 0, shot = 0; for (let i = 0; i < 180 && !shot; i++) { s.step(DT); if (!cue && s.cues.some(c => c[0] === 'bossWind')) cue = s.t; if (s.bullets.length) shot = s.t; } assert.ok(cue && shot - cue > 1.2);
});

test('blind side is visible within the foot circle but walls still block sight and first swings still warn',()=>{
 const s=field(),e=s.spawnEnemy('runner',58.5,50,'hunt'); assert.equal(s.grade(e),1);assert.equal(s.sighted(e,false),false);assert.equal(s.ready(e),false);
 e.x=58.49;assert.equal(s.grade(e),0);
 s.player.x=60.3;s.player.y=50.5;e.x=58.9;e.y=50.5;s.rock[50*MAP_W+59]=1;assert.equal(s.grade(e),0);
 s.rock.fill(0);s.player.dead=1;assert.equal(s.grade(e),0);
});
test('chart does not record a point behind a solid partition at close range',()=>{
 const s=field();s.player.x=60.2;s.player.y=50.5;s.known.fill(0);
 for(let y=45;y<=55;y++)s.rock[y*MAP_W+59]=1;
 s.learnFan(s.closeFan());assert.ok(s.isKnown(59,50));assert.ok(!s.isKnown(58,50));
});
