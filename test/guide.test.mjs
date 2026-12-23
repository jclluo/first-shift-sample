// The tutorial covers the first belt and nothing else; everything after that is for the player to find out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.js';
import { guide, describe } from '../src/guide.js';
import { makeScenario } from '../src/scenario.js';
import { readdirSync, readFileSync } from 'node:fs';
import { ITEMS, BUILD, TECH, UPGRADES, ENEMY, OBJECTIVES, NODES, ZONES, SCENERY, MAP_W, MAP_H } from '../src/data.js';
import { COPY } from '../src/copy.js';

test('following the tutorial connects the first line, then it disappears for good', () => {
  for (const seed of [1337, 7, 42]) {
    const s = new Sim(seed); let g = guide(s, {}); assert.equal(g.cur, 0); assert.equal(g.drop, null); assert.ok(g.ghosts.length);
    g = guide(s, { tool: 'belt' }); assert.equal(g.cur, 1); assert.deepEqual(g.drop, [15, 35]);
    assert.equal(s.cmdBelt(g.ghosts), g.ghosts.length); assert.equal(guide(s, { tool: 'belt' }), null);
    for (let i = 0; i < 60 * 60 && s.obj === 0; i++) s.step(); assert.equal(s.obj, 1, 'iron arrives');
    s.cmdRemove(12, 35); assert.equal(guide(s, {}), null, 'stays gone when the belt is removed later');
  }
});

test('tutorial resumes a half-built belt', () => {
  const s = new Sim(1337), n = guide(s, {}).ghosts.length; assert.ok(n > 1);
  const q = guide(s, {}).ghosts[0]; s.cmdBuild(q.type, q.x, q.y, q.dir); const g = guide(s, { tool: 'belt' });
  assert.equal(g.ghosts.length, n - 1); s.cmdBelt(g.ghosts); assert.equal(guide(s, {}), null);
});

test('no step-by-step help after the first objective, only a one-line goal', () => {
  for (let i = 0; i < 4; i++) { const s = makeScenario(i); for (let o = 1; o <= OBJECTIVES.length; o++) { s.obj = o; assert.equal(guide(s, {}), null); } }
  for (const o of OBJECTIVES) assert.ok(o.t && o.d && o.d.length <= 24, o.t);
});

test('each scenario starts on an objective that is still open', () => {
  for (let i = 0; i < 4; i++) { const s = makeScenario(i), o = s.obj; for (let k = 0; k < 30; k++) s.step(); assert.equal(s.obj, o, 'scenario ' + i); }
});

test('grace holds the first wave until the defence objective is complete', () => {
  const s = new Sim(1); s.grace = true; const n = s.wave.next; for (let i = 0; i < 600; i++) s.step(); assert.equal(s.wave.next, n);
  s.obj = 5; s.step(); assert.equal(s.grace, false); assert.ok(s.wave.next <= 90 && s.wave.next > 89);
  const old = new Sim(1); for (let i = 0; i < 60; i++) old.step(); assert.ok(old.wave.next < n - 0.9);
});

test('saves from the 16-objective build load at the matching objective', () => {
  const at = (o, v, grace) => { const j = JSON.parse(new Sim(1).serialize()); j.obj = o; j.v = v; if (!grace) delete j.grace; return Sim.load(JSON.stringify(j)).obj; };
  assert.deepEqual([3, 5, 6, 7, 8, 15, 16].map(o => at(o, 1, true)), [3, 5, 6, 6, 6, 13, 14]); assert.equal(at(8, 2, true), 8); assert.equal(at(8, 1, false), 8);
});

test('hover text covers every tile without errors and names key landmarks', () => {
  for (let i = 0; i < 4; i++) { const s = makeScenario(i); for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) { const d = describe(s, x + 0.5, y + 0.5); if (d) { assert.ok(d.t && d.d && d.ic, x + ',' + y); assert.ok(!/undefined|null|NaN/.test(JSON.stringify(d.t + d.d + (d.a || '') + (d.st || ''))), JSON.stringify(d)); } } }
  const s = new Sim(1337); assert.equal(describe(s, 16.5, 35.5).t, '维修站'); assert.notEqual((describe(s, ZONES[1].pad[0] + 1, ZONES[1].pad[1] + 1) || {}).t, '', 'unseen'); s.known.fill(1); assert.ok(describe(s, NODES[0].x + 0.5, NODES[0].y + 0.5).t.includes(COPY.landmarks.node)); assert.ok(describe(s, ZONES[1].pad[0] + 1, ZONES[1].pad[1] + 1).t.includes(COPY.landmarks.pad)); s.cheat.reveal = true; s.enemies = []; assert.equal(describe(s, ...ZONES[1].nests[0]).t, COPY.landmarks.nest);
});

test('every name and description comes from the copy deck', () => {
  for (const [table, text, keys] of [[ITEMS, COPY.items, ['n']], [BUILD, COPY.buildings, ['n', 'desc']], [TECH, COPY.tech, ['n', 'desc']], [UPGRADES, COPY.upgrades, ['n', 'desc']], [ENEMY, COPY.enemies, ['n', 'wants']]]) {
    assert.deepEqual(Object.keys(table).sort(), Object.keys(text).sort()); for (const k in table) for (const f of keys) assert.ok(table[k][f] && table[k][f] === text[k][f], k + '.' + f);
  }
  assert.equal(OBJECTIVES.length, COPY.objectives.length); assert.deepEqual(ZONES.map(z => z.n), COPY.zones.map(z => z.n));
});

test('no retired wording is left in the source', () => {
  const old = /污染|净化|遗迹|据点|巢穴|敌潮|巡检潮|占领/, dir = new URL('../src/', import.meta.url);
  for (const f of readdirSync(dir)) readFileSync(new URL(f, dir), 'utf8').split('\n').forEach((l, i) => assert.ok(!old.test(l), `${f}:${i + 1} ${(l.match(old) || [])[0]}`));
});

test('parked trams block the way without cutting anything off', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const s = new Sim(seed), r = s.floodFrom(20, 38), open = (x, y) => r[Math.floor(y) * MAP_W + Math.floor(x)];
    for (const [X, Y, w, h] of SCENERY.solid) assert.ok(s.isRock(X, Y) && s.isRock(X + w - 1, Y + h - 1));
    for (const c of s.crates) assert.ok(open(c.x, c.y), `crate, seed ${seed}`); for (const e of s.enemies) assert.ok(!s.isRock(Math.floor(e.x), Math.floor(e.y)), `${e.k}, seed ${seed}`);
    for (const n of s.N) assert.ok(open(n.x, n.y)); for (const z of s.Z.slice(1)) { assert.ok(open(...z.pad)); for (const n of z.nests) assert.ok(open(...n)); }
  }
});
