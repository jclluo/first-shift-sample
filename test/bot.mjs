// Scripted player used to verify that the demo can be finished from a fresh start with no cheats.
// Everything is put up by the construction crew: it walks within range and waits for the drones, sends finds home by drone
// and works with the same filter time as a player.
import { DT, zoneAt } from '../src/sim.js';
import { MAP_W, BUILD, NODES, ZONES, ITEMS } from '../src/data.js';
import { lay, layRoute } from '../src/scenario.js';

export class Bot {
  constructor(sim, log = () => {}) { this.s = sim; this.log = log; this.field = null; this.goal = null; this.queue = []; }
  // Runs one sim step per loop until cond() is true or the time limit passes.
  run(cond, limit, act) {
    const end = this.s.t + limit;
    while (this.s.t < end) {
      if (this.s.lost) throw new Error('HQ lost at ' + Math.round(this.s.t));
      if (cond()) return true;
      this.s.in.mx = this.s.in.my = 0; this.s.in.fire = this.s.in.use = false; this.s.lastInput = this.s.t;
      if (act) act(); this.combat(); this.s.in.sprint = true; this.s.step(DT);
    }
    return cond();
  }
  walk(x, y, near = 0.6) {
    const s = this.s, p = s.player, key = Math.floor(x) + ',' + Math.floor(y);
    if (Math.hypot(p.x - x, p.y - y) < near) return true;
    if (Math.hypot(p.x - x, p.y - y) < 1.5) { s.in.mx = x - p.x; s.in.my = y - p.y; return false; }
    if (this.goal !== key) { this.goal = key; this.f = this.flood(Math.floor(x), Math.floor(y)); }
    const cx = Math.floor(p.x), cy = Math.floor(p.y); let best = this.f[cy * MAP_W + cx], bx = 0, by = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { if (s.isRock(cx + i, cy + j) || (i && j && (s.isRock(cx + i, cy) || s.isRock(cx, cy + j)))) continue; const v = this.f[(cy + j) * MAP_W + cx + i]; if (v < best) { best = v; bx = i; by = j; } }
    s.in.mx = cx + bx + 0.5 - p.x; s.in.my = cy + by + 0.5 - p.y; const l = Math.hypot(s.in.mx, s.in.my) || 1; s.in.mx /= l; s.in.my /= l; return false;
  }
  flood(x, y) {
    const s = this.s, d = new Float32Array(s.rock.length).fill(1e9), q = [y * MAP_W + x]; d[q[0]] = 0;
    for (let h = 0; h < q.length; h++) { const k = q[h]; for (const o of [1, -1, MAP_W, -MAP_W]) if (!s.rock[k + o] && d[k + o] > d[k] + 1) { d[k + o] = d[k] + 1; q.push(k + o); } }
    return d;
  }
  combat() {
    const s = this.s, p = s.player; let e = null, bd = 10;
    for (const q of s.enemies) { if (q.mode === 'sleep') continue; const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd && this.los(q)) { bd = d; e = q; } }
    if (!e) { if (p.mag < s.magSize()/2) s.cmdReload(); return; }
    s.in.ax = e.x - p.x; s.in.ay = e.y - p.y; s.in.fire = !!s.up.rifle || (!p.held && p.cd <= DT && !p.reload);
    if (bd < 3 && !s.in.use) { s.in.mx = p.x - e.x; s.in.my = p.y - e.y; if (bd < 1.6) s.cmdDash(); }
    for (const b of s.bullets) if (b.foe && Math.hypot(b.x - p.x, b.y - p.y) < 1.6) { const l = Math.hypot(b.vx, b.vy); s.in.mx = -b.vy / l; s.in.my = b.vx / l; if (!s.in.use) s.cmdDash(); break; }
  }
  los(q) { const p = this.s.player, d = Math.hypot(q.x - p.x, q.y - p.y); for (let t = 0; t < d; t += 0.5) if (this.s.isRock(Math.floor(p.x + (q.x - p.x) * t / d), Math.floor(p.y + (q.y - p.y) * t / d))) return false; return true; }
  home(limit = 60) { return this.run(() => this.s.nearHq() && !this.s.player.dead && (this.s.cmdStoreKit('ammo'), true) && Object.keys(this.s.player.bag).every(k => ITEMS[k].kit), limit, () => this.walk(19.5, 38)); }
  need(cost, limit = 400) {
    const s = this.s, ok = () => Object.keys(cost).every(k => (s.stock[k] || 0) >= cost[k]), lost = () => !this.busy && [1, 2].some(z => this.held && this.held[z] && !s.zones[z].claimed);
    for (let i = 0; i < 4; i++) { this.hold(); if (this.run(() => ok() || lost(), limit, () => this.idle()) && !lost()) return; if (!lost()) break; }
    throw new Error('timeout waiting for ' + JSON.stringify(cost) + ' stock ' + JSON.stringify(s.stock) + ' t=' + Math.round(s.t) + ' ' + JSON.stringify(s.bottlenecks()));
  }
  // Takes back a zone whose beacon was destroyed in the meantime, as a player would before building on.
  hold() {
    const s = this.s; if (this.busy || !this.held) return; this.busy = true; const A = s.at(19, 35), was = [A && A.recipe, s.at(18, 35) && s.at(18, 35).filter, s.at(18, 36) && s.at(18, 36).filter];
    for (const z of [1, 2]) if (this.held[z] && !s.zones[z].claimed) {
      this.log(`zone ${z} lost, taking it back t=${Math.round(s.t)}`);
      if (!s.stock.relay_kit) { while ((s.stock.core || 0) < 2) this.raid(z); this.kitOn('relay_kit', 'circuit', 'core'); this.need({ relay_kit: 1 }, 600); this.kitOn('circuit', 'copper', 'iron'); }
      this.deploy(z);
      s.cmdPlanGhosts(); this.run(() => !s.plans.some(q => s.clean(q.x, q.y)), 240, () => this.toPlans()); // put back what was lost with it
      if (was[0]) this.kitOn(...was);
    }
    this.busy = false;
  }
  idle() { // hold near HQ, defend whichever gate is under attack, rebuild losses
    const s = this.s, p = s.player; let e = null, bd = 60;
    for (const q of s.enemies) if (q.mode !== 'sleep' && s.clean(q.x, q.y)) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; e = q; } }
    if (e && p.hp > 40 && p.ammo + p.mag > 0) { if (bd > 7) this.walk(e.x, e.y); }
    else if (!e && (s.ghosts.length || s.plans.length)) { if (s.t - (this.gt || -9) > 2) { this.gt = s.t; s.cmdPlanGhosts(); } if (!this.toPlans()) this.walk(19.5, 38, 1); }
    else if (!e && this.hurt()) { const b = this.hurt(); this.walk(b.x + 0.5, b.y + 0.5, 6); } // the drones repair what is in range
    else this.walk(19.5, 38, 1);
  }
  // Walks along the open plans until the drones are done with all of them.
  finish(limit = 240) {
    const s = this.s; this.run(() => !s.plans.length, limit, () => this.toPlans());
    if (s.plans.length) throw new Error('plans left: ' + JSON.stringify(s.plans.slice(0, 3)) + ' player ' + s.player.x.toFixed(1) + ',' + s.player.y.toFixed(1) + ' t=' + Math.round(s.t));
  }
  toPlans() {
    const s = this.s, p = s.player, g = s.plans.reduce((a, q) => (!s.clean(q.x, q.y) || (a && Math.hypot(q.x - p.x, q.y - p.y) >= Math.hypot(a.x - p.x, a.y - p.y)) ? a : q), null);
    if (g && !s.inRange(g, 0.7)) this.walk(g.x + 0.5, g.y + 0.5, 2); return !!g;
  }
  build(type, x, y, opt) { this.need(BUILD[type].cost); this.run(() => this.s.clean(this.s.player.x, this.s.player.y) && !this.s.player.dead, 60, () => this.walk(19.5, 38)); const w = this.s.cmdPlan(type, x, y, type==='unloader' ? this.s.outlet(x,y) : 0, opt); if (w) throw new Error(`build ${type}@${x},${y}: ${w}`); this.finish(); }
  belt(pts, len) { this.need({ iron: len + 5 }); lay(this.s, pts, 'belt', true); this.finish(); }
  route(a, b, len) { this.need({ iron: len + 10 }); const n = layRoute(this.s, ...a, ...b, 'belt', true); if (n < 0) throw new Error('no route ' + a + ' -> ' + b); this.finish(); return n; }
  hurt() { const s = this.s; let r = null, k = 0.7; for (const b of s.buildings.values()) { const v = b.hp / BUILD[b.type].hp; if (v < k && s.clean(b.x, b.y)) { k = v; r = b; } } return r; }
  raid(z, want = () => true) {
    const s = this.s, p = s.player; this.home();
    this.run(() => p.hp >= s.maxHp() - 2 && p.air >= s.maxAir() - 1 && (p.ammo >= Math.min(8, 3 + (s.stock.ammo || 0))), 40, () => this.idle());
    const t0 = s.t, skip = new Set(); let n = 0;
    this.run(() => {
      if (p.dead) return true;
      const back = Math.hypot(p.x - 16, p.y - 35) / 4 + 12;
      return s.bagW() >= s.bagCap() - 2 || s.airTotal() / ZONES[z].drain < back || p.hp < 45 || (p.ammo === 0 && p.mag < 8) || s.t - t0 > 150;
    }, 200, () => {
      if (s.bagW() > s.bagCap() - 7) s.cmdHaul();
      const drop = s.drops.find(d => Math.hypot(d.x - p.x, d.y - p.y) < 6 && s.bagW() + ITEMS[d.i].w <= s.bagCap());
      if (drop) { this.walk(drop.x, drop.y, 0.3); return; }
      let c = null, bd = 1e9; for (const q of s.crates) if (q.z === z && !skip.has(q.id)) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; c = q; } }
      if (!c) { s.bagW(); return; }
      if (this.walk(c.x, c.y, 1.2)) { s.in.use = true; n++; }
    });
    const died = p.dead > 0; this.home(90); this.log(`raid z${z} ${Math.round(s.t - t0)}s died=${died} stock core=${s.stock.core | 0} data=${s.stock.data | 0} cat=${s.stock.catalyst | 0}`);
  }
  deploy(z) {
    const s = this.s, p = s.player, Z = ZONES[z];
    for (let tries = 0; tries < 6; tries++) {
      if (tries && Z.kit === 'relay_kit' && !s.stock.relay_kit) { while ((s.stock.core || 0) < 2) this.raid(z); this.kitOn('relay_kit', 'circuit', 'core'); }
      if (tries && Z.kit === 'purifier' && !s.stock.purifier) this.kitOn('purifier', 'alloy', 'catalyst');
      this.need({ [Z.kit]: 1 }, 600); if (tries) this.kitOn('circuit', 'copper', 'iron'); this.home();
      this.run(() => p.hp >= s.maxHp() - 2 && p.ammo >= 112 && p.filter >= 2, 120, () => this.idle());
      this.run(()=>s.nearHq(),30,()=>this.walk(19.5,38));
      s.cmdTakeKit(Z.kit);
      if (z >= 2) for(let i=0;i<18 && s.stock.ammo>18;i++) s.cmdTakeKit('ammo');
      const px = Z.pad[0] + 1, py = Z.pad[1] + 1;
      this.run(() => p.dead > 0 || s.zones[z].deploy, 90, () => {
        const near = s.enemies.some(e => e.mode !== 'sleep' && Math.hypot(e.x - p.x, e.y - p.y) < 9);
        if (near && p.ammo > 24 && Math.hypot(px - p.x, py - p.y) > 8) return; if (this.walk(px, py, 1.4)) s.in.use = true; // close to the pad, installing the relay beats another fight
      });
      if (s.zones[z].deploy) {
        // throw up a few hand-fed turrets inside the bubble
        const spots = [[-1, 0], [2, 1], [0, -1], [1, 2], [-1, 2], [2, -1], [3, 1], [-2, 1]].slice(0, z === 1 ? 4 : 8);
        for (const [dx, dy] of spots) { const k = s.hasTech('arc') && s.canPay(BUILD.arc.cost) > s.plans.length ? 'arc' : 'gun'; if (s.canPay(BUILD[k].cost) > 0) s.cmdPlan(k, Z.pad[0] + dx, Z.pad[1] + dy, s.facing(Z.pad[0] + dx, Z.pad[1] + dy)); }
        let a = 0; this.run(() => !s.zones[z].deploy || p.dead > 0, 90, () => { a += DT * 0.8; const d = s.zones[z].deploy; if (d && s.t - (this.lt || 0) > 5) { this.lt = s.t; const r = s.buildings.get(d.id); this.log(`   d.t=${d.t.toFixed(0)} relay=${r.hp | 0} hp=${p.hp | 0} ammo=${p.ammo} foes=${s.enemies.filter(e => e.mode === 'siege').map(e => e.k[0]).join('')} guns=${s.countBuildings(b => b.type === 'gun' && b.zone === z)}`); } this.walk(px + Math.cos(a) * 3, py + Math.sin(a) * 3, 0.4); });
        this.run(() => !s.zones[z].deploy, 70, () => {});
        this.trace && this.log(this.trace);
        s.cmdClearPlans(); // turrets the holdout left no time for
      }
      this.log(`deploy z${z} try ${tries + 1}: ${s.zones[z].claimed} t=${Math.round(s.t)}`);
      if (s.zones[z].claimed) { (this.held || (this.held = {}))[z] = true; return true; }
      this.home(90);
    }
    throw new Error('could not claim zone ' + z);
  }
  kitOn(r, f1, f2) { const s = this.s; s.cmdRecipe(s.at(19, 35).id, r); s.cmdFilter(s.at(18, 35).id, f1); s.cmdFilter(s.at(18, 36).id, f2); }
  tech(k) { this.s.cmdTech(k) && this.log('tech failed ' + k + ': ' + this.s.techWhy(k)); }
}

export function playthrough(sim, log) {
  const b = new Bot(sim, log), s = sim, mark = m => log(`[${(s.t / 60).toFixed(1)}m] ${m}`);
  b.belt([[12, 35], [15, 35]], 2);
  b.build('miner', 8, 44); b.build('miner', 11, 44); b.build('smelter', 10, 41); b.belt([[10, 45], [10, 42]], 3); b.belt([[12, 41], [15, 41], [15, 36]], 9); mark('copper');
  b.build('miner', 25, 18); b.build('generator', 27, 18); mark('power');
  b.build('unloader', 17, 33, { filter: 'iron' }); b.build('assembler', 17, 31, { recipe: 'ammo' }); b.belt([[16, 32], [16, 34]], 2); mark('ammo');
  b.build('miner', 26, 43); b.build('miner', 29, 43); b.build('smelter', 28, 40); b.belt([[28, 44], [28, 41]], 3); b.belt([[27, 41], [15, 41]], 13); mark('iron 2');
  b.build('unloader', 18, 35, { filter: 'copper' }); b.build('unloader', 18, 36, { filter: 'iron' }); b.build('assembler', 19, 35, { recipe: 'circuit' }); b.belt([[19, 34], [17, 34]], 2); mark('circuits');
  b.belt([[19, 31], [36, 31]], 18); b.build('router', 37, 31); b.belt([[37, 30], [37, 15]], 16); b.belt([[37, 32], [37, 57]], 26);
  for (const y of [18, 21, 52, 55]) b.build('gun', 38, y); mark('gate lines');
  b.raid(1); while ((s.stock.core || 0) < 3) b.raid(1); mark('cores ' + s.stock.core);
  b.build('unloader', 16, 37, { filter: 'circuit' }); b.build('unloader', 17, 37, { filter: 'core' }); b.build('assembler', 16, 38, { recipe: 'relay_kit' });
  for (const y of [16, 50]) b.build('gun', 38, y);
  b.build('miner', 21, 20); b.build('miner', 23, 20); b.belt([[24, 22], [14, 22], [14, 34], [15, 34]], 24); mark('coal line');
  while ((s.stock.core || 0) + (s.at(16, 38).inv.core || 0) < 2 && !s.kitCount('relay_kit') && !s.at(16, 38).cur) b.raid(1);
  b.need({ relay_kit: 1 }, 400); mark('relay kit');
  const asm = s.at(16, 38), swap = (r, f1, f2) => { s.cmdRecipe(asm.id, r); s.cmdFilter(s.at(16, 37).id, f1); s.cmdFilter(s.at(17, 37).id, f2); };
  swap('filter', 'coal', 'copper');
  if (s.stock.copper <= 54 && s.stock.filter < 6) {
    const feed=s.at(18,35);
    s.cmdFilter(feed.id,'scrap'); b.need({ filter: 6 }); s.cmdFilter(feed.id,'copper');
  } else b.need({ filter: 6 });
  s.cmdUpgrade('bag');
  b.deploy(1); s.cmdUpgrade('rifle'); b.home(); mark('zone 1 claimed');
  while ((s.stock.core || 0) < 2) b.raid(2);
  const node = i => NODES[i], salv = (i, to) => { b.build('salvager', node(i).x, node(i).y); return b.route([node(i).x, node(i).y], to, 95); };
  b.build('generator', 25, 16);
  salv(0, [15, 34]); mark('core salvager');
  const join = i => { b.need({ core: 2, circuit: 10, iron: 100 }, 900); b.build('salvager', node(i).x, node(i).y); const n = node(i), c = [...s.buildings.values()].filter(q => q.type === 'belt' && zoneAt(q.x, q.y) === n.zone && (s.beltEnd(q) || {}).type === 'hq').sort((p, q) => Math.hypot(p.x - n.x, p.y - n.y) - Math.hypot(q.x - n.x, q.y - n.y)); for (const q of c) if (layRoute(s, n.x, n.y, q.x, q.y, 'belt', true) >= 0) { b.finish(); return; } };
  // forward defence at the two fronts of zone 1
  b.route([37, 15], [80, 13], 60); let g = 0; for (const [x, y] of [[79, 12], [79, 14], [77, 12], [77, 14], [75, 12], [75, 14], [73, 12]]) if (g < 4 && !s.whyNot('gun', x, y, true, true)) { b.build('gun', x, y); g++; } mark('forward guns');
  join(3); mark('data salvager'); join(1); mark('scrap salvager');
  b.need({ data: 4 }, 600); b.tech('metallurgy');
  b.need({ core: 3 }, 600); s.cmdRecipe(s.at(19, 35).id, 'relay_kit'); s.cmdFilter(s.at(18, 35).id, 'circuit'); s.cmdFilter(s.at(18, 36).id, 'core'); b.need({ relay_kit: 1 }, 600);
  s.cmdRecipe(s.at(19, 35).id, 'circuit'); s.cmdFilter(s.at(18, 35).id, 'copper'); s.cmdFilter(s.at(18, 36).id, 'iron'); mark('kit 2');
  s.cmdUpgrade('armor'); s.cmdUpgrade('rifle'); s.cmdUpgrade('bag');
  b.deploy(2); mark('zone 2 claimed');
  // swap filter assembler for alloy smelting
  b.need({ filter: 10 }, 600); s.cmdRemove(16, 38); b.build('smelter', 16, 38); s.cmdFilter(s.at(16, 37).id, 'scrap'); s.cmdFilter(s.at(17, 37).id, 'coal'); mark('alloy');
  b.need({ core: 2, circuit: 10 }, 900); b.build('salvager', node(4).x, node(4).y); b.route([node(4).x, node(4).y], [15, 34], 110); mark('catalyst salvager');
  b.need({ data: 6, alloy: 10 }, 900); b.tech('ap');
  b.need({ data: 15, catalyst: 6 }, 900); b.tech('purify'); mark('purify tech');
  b.need({ alloy: 15, catalyst: 10 }, 900); s.cmdRecipe(s.at(19, 35).id, 'purifier'); s.cmdFilter(s.at(18, 35).id, 'alloy'); s.cmdFilter(s.at(18, 36).id, 'catalyst'); b.need({ purifier: 1 }, 600); mark('purifier');
  s.cmdRecipe(s.at(19, 35).id, 'circuit'); s.cmdFilter(s.at(18, 35).id, 'copper'); s.cmdFilter(s.at(18, 36).id, 'iron');
  b.need({ data: 8, catalyst: 4 }, 900); b.tech('arc'); b.build('generator', 23, 18); b.build('generator', 27, 20); b.build('miner', 25, 20); b.need({ alloy: 64, circuit: 64, catalyst: 16 }, 900); mark('arcs ready');
  for (const u of ['rifle', 'armor', 'rifle', 'armor']) s.cmdUpgrade(u);
  b.deploy(3); mark('won=' + s.won);
}
