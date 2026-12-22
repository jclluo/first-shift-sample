import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DT, zoneAt } from '../src/sim.js';
import { ZONES, NODES, BUILD, ITEMS, RECIPES, TECH, MAP_W, MAP_H } from '../src/data.js';
import { lay, layRoute, makeScenario } from '../src/scenario.js';

const run = (s, sec) => { for (let i = 0; i < sec / DT; i++) s.step(DT); };
const quiet = (seed = 1337) => { const s = new Sim(seed); s.cheat.noWaves = true; s.cheat.free = true; return s; };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: got ${a}, expected ${b} ± ${tol}`);

for (let i = 0; i < 4; i++) test(`scenario ${i} runs three minutes with sane state`, () => {
  const s = makeScenario(i); if (i) s.cheat.god = true; run(s, 180);
  assert.ok(Object.values(s.stock).every(v => Number.isFinite(v) && v >= 0), JSON.stringify(s.stock)); assert.ok(s.enemies.every(e => Number.isFinite(e.x + e.y + e.hp)));
  if (i >= 1) assert.ok(s.stats.auto.ammo > 30 && s.stats.auto.circuit > 30); if (i >= 2) assert.ok(s.lootAuto() > 40, 'automated loot ' + s.lootAuto());
});

test('random commands never corrupt the state', () => {
  for (let seed = 1; seed <= 4; seed++) {
    const s = new Sim(seed); s.cheat.free = true; for (const k in TECH) s.tech[k] = true; if (seed % 2) s.claim(1); s.tune.waveInterval = 20;
    const types = Object.keys(BUILD).filter(k => !BUILD[k].hidden), rs = Object.keys(RECIPES), is = Object.keys(ITEMS), pick = a => a[Math.floor(s.rand() * a.length)];
    for (let i = 0; i < 1300; i++) {
      const x = s.ri(2, 80), y = s.ri(2, 69), q = s.rand();
      if (q < 0.5) s.cmdBuild(pick(types), x, y, s.ri(0, 3), { recipe: 'ammo', filter: pick(is) }); else if (q < 0.65) s.cmdRemove(x, y); else if (q < 0.72) layRoute(s, x, y, s.ri(2, 40), s.ri(2, 69));
      else { const b = s.at(x, y); if (b) { s.cmdRecipe(b.id, pick(rs)); s.cmdFilter(b.id, pick(is)); s.cmdRotate(b.id); s.cmdOverclock(b.id); } }
      s.in.mx = s.rand() * 2 - 1; s.in.my = s.rand() * 2 - 1; s.in.fire = s.rand() < 0.5; s.in.use = s.rand() < 0.3; for (let k = 0; k < 4; k++) s.step(DT);
    }
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) { const id = s.grid[y * MAP_W + x]; if (id) assert.ok(s.buildings.has(id), 'stale grid cell'); }
    for (const b of s.buildings.values()) { const z = BUILD[b.type].size; for (let j = 0; j < z; j++) for (let i = 0; i < z; i++) assert.equal(s.grid[(b.y + j) * MAP_W + b.x + i], b.id, 'grid mismatch ' + b.type); if (b.items) for (let k = 1; k < b.items.length; k++) assert.ok(b.items[k - 1].p >= b.items[k].p); }
    assert.ok(Object.values(s.stock).every(v => Number.isFinite(v) && v >= 0)); assert.ok(Number.isFinite(s.player.x + s.player.y + s.player.hp + s.heat));
  }
});
