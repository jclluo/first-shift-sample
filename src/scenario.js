import { ARMS } from './data.js';
// Prebuilt situations used by the debug menu and by the headless tests.
// Everything is placed through the same commands a player uses, with build costs waived.
import { Sim } from './sim.js';
import { ZONES, ITEMS, BUILD } from './data.js';

// Lays belts through straight waypoints; the last cell may be an existing building to feed into.
// With order set the line is left to the construction crew, as when a player draws it.
export function lay(sim, pts, type = 'belt', order) {
  const path = [pts[0].slice()];
  for (let i = 1; i < pts.length; i++) {
    let [x, y] = path[path.length - 1]; const [tx, ty] = pts[i];
    while (x !== tx || y !== ty) { if (x !== tx) x += Math.sign(tx - x); else y += Math.sign(ty - y); path.push([x, y]); }
  }
  return sim[order ? 'cmdPlanBelt' : 'cmdBelt'](sim.planBelt(path, type));
}
export function layRoute(sim, x0, y0, x1, y1, type = 'belt', order) {
  const p = sim.route(x0, y0, x1, y1);
  if (!p) return -1;
  return sim[order ? 'cmdPlanBelt' : 'cmdBelt'](sim.planBelt(p, type));
}

function homeFactory(s) {
  const B = (t, x, y, o) => { const w = s.cmdBuild(t, x, y, t==='unloader' ? s.outlet(x,y) : 0, o); if (w) throw new Error(t + ' @' + x + ',' + y + ': ' + w); };
  lay(s, [[12, 35], [14, 35]]);
  // copper
  B('miner', 8, 44); B('miner', 11, 44); B('smelter', 10, 41); lay(s, [[10, 45], [10, 42]]); lay(s, [[12, 41], [15, 41], [15, 36]]);
  // second iron line, merging into the copper trunk
  B('miner', 26, 43); B('miner', 29, 43); B('smelter', 28, 40); lay(s, [[28, 44], [28, 41]]); lay(s, [[27, 41], [15, 41]]);
  // coal and power
  B('miner', 21, 20); B('miner', 23, 20); lay(s, [[24, 22], [14, 22], [14, 34], [15, 34]]);
  B('miner', 25, 18); B('generator', 27, 18); B('generator', 25, 16); B('generator', 23, 18);
  // ammo: direct insertion from an unloader, one output to HQ and one to the gate lines
  B('unloader', 17, 33, { filter: 'iron' }); B('assembler', 17, 31, { recipe: 'ammo' }); lay(s, [[16, 32], [16, 34]]);
  lay(s, [[19, 31], [36, 31]]); lay(s, [[37, 30], [37, 15]]); lay(s, [[37, 32], [37, 57]]); B('router', 37, 31);
  for (const y of [16, 18, 20, 22]) B('gun', 38, y);
  for (const y of [50, 52, 54, 56]) B('gun', 38, y);
  // circuits
  B('unloader', 18, 35, { filter: 'copper' }); B('unloader', 18, 36, { filter: 'iron' }); B('assembler', 19, 35, { recipe: 'circuit' }); lay(s, [[19, 34], [17, 34]]);
  // filters
  B('unloader', 16, 37, { filter: 'coal' }); B('unloader', 17, 37, { filter: 'copper' }); B('assembler', 16, 38, { recipe: 'filter' });
}

function claimAndAutomate(s, z) {
  s.claim(z); s.crates = s.crates.filter(c => c.z !== z);
  const nodes = s.N.filter(n => n.zone === z);
  let trunk = null;
  nodes.forEach((n, i) => {
    const w = s.cmdBuild('salvager', n.x, n.y); if (w) throw new Error('salvager: ' + w);
    if (i === 0) {
      const p = s.route(n.x, n.y, 15, 34); if (!p) throw new Error('no trunk route'); s.cmdBelt(s.planBelt(p, 'belt'));
      trunk = p.filter(c => { const b = s.at(...c); return b && b.type === 'belt'; });
    } else {
      // join the trunk at the closest reachable belt
      const c = trunk.filter(q => s.at(...q)?.type === 'belt').sort((a, b) => Math.hypot(a[0] - n.x, a[1] - n.y) - Math.hypot(b[0] - n.x, b[1] - n.y));
      for (const q of c) if (layRoute(s, n.x, n.y, q[0], q[1]) >= 0) break;
    }
  });
}

// With `ride` the shift begins with the truck driving in. The guided run starts with a few plates on the ground: picking them up introduces the backpack and pays for the first belt.
export function makeGuided(seed, squad = 1, ride = false) {
  const s = makeScenario(0, seed, squad); s.guided = s.grace = true;
  for (const [x, y] of [[13.4, 37.6], [12.3, 38]]) s.drops.push({ x, y, i: 'iron', n: 2, hand: 2, cd: 0, first: true });
  s.bringTruck(ride); s.beginRecord('guided'); return s;
}

export const SCENARIOS = [
  { n: '1 · 开局', d: '只有一条断掉的产线' },
  { n: '2 · 准备出勤', d: `产线已成型，库存里有一套${ITEMS.relay_kit.n}` },
  { n: '3 · 回收已自动化', d: `已接管${ZONES[1].n}，${BUILD.salvager.n}与补给线在运转` },
  { n: '4 · 换季前夜', d: `两片城区在手，${ITEMS.purifier.n}已造好` },
];

export function makeScenario(i, seed = 1337, squad = 1) {
  const s = new Sim(seed, '', squad);
  if (i === 0) return s;
  s.cheat.free = true;
  homeFactory(s);
  s.tech.metallurgy = i >= 2;
  Object.assign(s.stock, { iron: 300, copper: 200, coal: 80, ammo: 60, filter: 12, circuit: 20, core: 3, data: 6, relay_kit: 1 });
  s.t = 420; s.wave.n = 2; s.wave.next = 100; s.obj = 8;
  if (i >= 2) {
    claimAndAutomate(s, 1); s.zones[1].stab = 40;
    s.tech.repair = s.tech.drone = true;
    // forward ammo line: continue from the dead end of the north gate column
    layRoute(s, 37, 15, 80, 13);
    for (const [x, y] of [[79, 12], [79, 14], [77, 12], [77, 14], [75, 12]]) s.cmdBuild('gun', x, y);
    const mid = [...s.buildings.values()].filter(b => b.type === 'belt' && b.y < 20 && b.x >= 58 && b.x <= 68 && b.items.length === 0 && b.dir === 0);
    if (mid.length) layRoute(s, mid[0].x, mid[0].y, 62, 31);
    for (const [x, y] of [[61, 31], [63, 31], [61, 29], [63, 29]]) s.cmdBuild('gun', x, y, 1);
    s.cmdBuild('repair', 78, 16); s.cmdBuild('repair', 65, 30); s.cmdBuild('repair', 35, 53);
    s.cmdBuild('generator', 27, 20); s.cmdBuild('miner', 25, 20);
    Object.assign(s.stock, { iron: 400, copper: 300, circuit: 60, core: 8, data: 20, scrap: 30, alloy: 20, relay_kit: 1 });
    s.t = 1100; s.wave.n = 6; s.obj = 9;
  }
  if (i >= 3) {
    claimAndAutomate(s, 2); s.zones[1].stab = 100; s.zones[2].stab = 60;
    for (const k of ['ap', 'fastbelt', 'overclock', 'arc', 'purify']) s.tech[k] = true;
    for (const [x, y] of [[80, 52], [80, 55], [80, 58], [78, 54]]) s.cmdBuild('arc', x, y);
    s.cmdBuild('repair', 77, 56);
    for (const [x, y] of [[21, 58], [23, 58]]) s.cmdBuild('miner', x, y);
    for (const [x, y] of [[19, 58], [25, 58], [21, 56], [23, 60], [21, 60]]) s.cmdBuild('generator', x, y);
    s.up = { bag: 2, lung: 0, rifle: 2, armor: 2 }; s.player.hp = s.maxHp();
    Object.assign(s.stock, { iron: 800, copper: 600, circuit: 150, core: 15, data: 40, alloy: 120, catalyst: 60, ap: 80, ammo: 150, filter: 30, purifier: 1, relay_kit: 1 });
    s.t = 1900; s.wave.n = 10; s.obj = 13;
  }
  for (const b of s.buildings.values()) if (b.type === 'generator') { b.coal = 8; b.fuel = 1; }
  s.cheat.free = false; s.lamps = 1; Object.assign(s.helper, { on: true, x: s.player.x, y: s.player.y - 1 });
  s.lastInput = s.t; s.planWave(); s.events = [];
  s.ghosts = []; s.beginRecord('scenario ' + (i + 1));
  return s;
}
// The sample yard in one of its three states: 0 sealed, 1 relay warming up, 2 thawed and stabilised.
export function makeYard(state = 0, seed = 1337) {
  const s = new Sim(seed, 'yard'), p = s.player; s.cheat.free = true; homeFactory(s);
  const B = (t, x, y, o) => { const w = s.cmdBuild(t, x, y, 0, o); if (w) throw new Error(t + ' @' + x + ',' + y + ': ' + w); };
  B('gun', 37, 14); // closes the ammo line
  // Copper line beside the gate.
  B('miner', 28, 8); B('miner', 31, 8); B('smelter', 38, 12); lay(s, [[38, 11], [35, 11], [35, 38], [22, 38], [22, 41]]); lay(s, [[30, 8], [30, 13], [38, 13]]);
  Object.assign(s.stock, { iron: 300, copper: 200, coal: 80, ammo: 60, filter: 12, circuit: 20, core: 3, data: 6, relay_kit: 1 });
  s.t = 420; s.wave.n = 2; s.wave.next = 240; s.obj = 8; s.stats.auto = { iron: 60, copper: 60, ammo: 20, circuit: 10 }; s.stats.manual = { core: 3 };
  [p.x, p.y] = s.Y.spawn; p.ammo = 16 * ARMS.box; p.filter = 3; p.bag = state ? {} : { relay_kit: 1 };
  for (const b of s.buildings.values()) { if (b.type === 'generator') { b.coal = 8; b.fuel = 1; } if (b.type === 'gun') b.nr = 40; }
  s.cheat.freeze=true; // Fill conveyors before enabling enemy perception.
  for (let i = 0; i < 60 * 45; i++) { s.lastInput = s.t; s.wave.next = 240; s.obj = 8; s.step(); } // let the lines fill up
  s.cheat.freeze=false;
  if (state) { p.bag.relay_kit = 1; p.x = 47.4; p.y = 20.6; s.startDeploy(1); s.enemies = s.enemies.filter(e => e.mode !== 'siege' || Math.hypot(e.x - 50, e.y - 19) > 9); }
  if (state === 2) { s.claim(1); s.zones[1].stab = 100; B('salvager', 54, 16); lay(s, [[53, 17], [35, 17]]); s.obj = 9; }
  s.cheat.free = false; s.lamps = 1; s.fx = []; s.events = []; s.ghosts = []; s.lastInput = s.t; s.wave.next = 240; s.planWave();
  p.hp = s.maxHp(); p.air = s.maxAir(); p.alert = 0; p.alertStage = 0; p.raid = null; s.beginRecord('yard ' + state); return s;
}
export { ZONES };
