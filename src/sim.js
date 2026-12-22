// Headless simulation. No DOM access, fixed timestep, seeded RNG, JSON-serializable state.
// All player actions go through input (this.in) or cmd* methods, so the same class can later
// run on an authoritative multiplayer server.
import { MAP_W, MAP_H, DX, DY, ITEMS, LOOT_ITEMS, RECIPES, BUILD, TECH, UPGRADES, ENEMY, ZONES, NODES, ORE_ITEM, PATCHES, GATES, TUNE_DEF, OBJECTIVES, YARD, SCENERY } from './data.js';
import { COPY } from './copy.js';

export const DT = 1 / 60;
const GAP = 0.4;            // minimum spacing between items on a belt tile
const INF = 1e9;
const STOCK_CAP = 2000;
const MAX_ENEMIES = 180;
const SMELTS = ['iron', 'copper', 'alloy'];
const idx = (x, y) => y * MAP_W + x;
const inMap = (x, y) => x >= 0 && y >= 0 && x < MAP_W && y < MAP_H;
const isBelt = b => b.type === 'belt' || b.type === 'fastbelt';
const isLogi = b => !!BUILD[b.type].logi;

export function zoneAt(x, y) {
  if (x < 42) return 0;
  if (x >= 85) return 3;
  return y < 36 ? 1 : 2;
}

export class Sim {
  // layout 'yard' is the compact sample map: same rules, but the first relay stands right behind the gate.
  constructor(seed = 1337, layout = '') {
    this.layout = layout;
    this.Y = layout === 'yard' ? YARD : null;
    this.Z = this.Y ? ZONES.map((z, i) => ({ ...z, ...this.Y.zones[i] })) : ZONES;
    this.N = this.Y ? NODES.map((n, i) => ({ ...n, ...this.Y.nodes[i] })) : NODES;
    this.seed = seed >>> 0;
    this.rs = this.seed;
    this.t = 0;
    this.nextId = 1;
    this.tune = {};
    for (const k in TUNE_DEF) this.tune[k] = TUNE_DEF[k][0];
    this.cheat = { god: false, air: false, ammo: false, weight: false, speed: false, free: false, anywhere: false, noWaves: false, freeze: false, reveal: false };
    this.stock = { iron: 160, copper: 50, ammo: 14, filter: 5, core: 2 };
    this.tech = {};
    this.up = { bag: 0, lung: 0, rifle: 0, armor: 0 };
    this.buildings = new Map();
    this.enemies = [];
    this.bullets = [];
    this.crates = [];
    this.drops = [];
    this.ghosts = [];
    this.fx = [];
    this.events = [];
    this.evN = 0;
    this.power = { supply: 0, demand: 0, sat: 1 };
    this.heat = 0;
    this.obj = 0;
    this.won = false;
    this.lost = false;
    this.grace = false; // fresh start: hold the wave timer until the defence objective is done
    this.zones = this.Z.map(z => ({ claimed: !!z.claimed, stab: z.claimed ? 100 : 0, deploy: null, tide: 150 }));
    this.wave = { n: 0, next: 240, plan: null, queue: [], qcd: 0 };
    this.stats = { auto: {}, manual: {}, kills: 0, built: 0, lostBuildings: 0, crates: 0 };
    this.ringIn = Array.from({ length: 60 }, () => ({}));
    this.ringOut = Array.from({ length: 60 }, () => ({}));
    this.metrics = { raids: [], gaps: [], lastReturn: null, deaths: 0, idle: 0, timeline: [] };
    this.lastInput = 0;
    this.in = { mx: 0, my: 0, ax: 1, ay: 0, fire: false, use: false };
    this.player = {
      x: 19.5, y: 38, hp: 100, dead: 0, ang: 0, air: 60, alert: 0, alertStage: 0, packCd: 0,
      mag: 24, reload: 0, cd: 0, dash: 0, dashCd: 0, dvx: 0, dvy: 0, use: 0, useKey: null,
      ammo: 0, filter: 0, bag: {}, supCd: 0, raid: null, hurt: 0,
    };
    this._dirty = true;
    this.genMap();
    for (let z = 1; z <= 3; z++) this.populate(z, true);
    if (!this.Y) this.parkTrams();
    this.prebuild();
    this.planWave();
  }

  // ---------- utility ----------
  rand() {
    this.rs = (this.rs + 0x6d2b79f5) >>> 0;
    let t = this.rs;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  ri(a, b) { return a + Math.floor(this.rand() * (b - a + 1)); }
  say(msg, kind = 'info') { this.events.push({ i: ++this.evN, t: this.t, msg, kind }); if (this.events.length > 80) this.events.shift(); }
  mark(name) { this.metrics.timeline.push([Math.round(this.t), name]); }
  float(x, y, s, c = '#fff') { if (this.fx.length < 260) this.fx.push({ k: 'text', x, y, s, c, t: 1.1 }); }
  at(x, y) { return inMap(x, y) ? this.buildings.get(this.grid[idx(x, y)]) : undefined; }
  isRock(x, y) { return !inMap(x, y) || this.rock[idx(x, y)] === 1; }
  countBuildings(f) { let n = 0; for (const b of this.buildings.values()) if (f(b)) n++; return n; }
  claimedCount() { return this.zones.filter(z => z.claimed).length; }
  // One spare kit is enough; without this the kit assembler would swallow every circuit and machine core.
  stocked(k) { return !!ITEMS[k].kit && (this.stock[k] || 0) >= 1; }
  kitCount(k) { return (this.stock[k] || 0) + (this.player.bag[k] || 0); }
  lootAuto() { let n = 0; for (const k of LOOT_ITEMS) n += this.stats.auto[k] || 0; return n; }
  hasTech(k) { return !k || !!this.tech[k]; }
  bubble() {
    for (let z = 1; z < 4; z++) if (this.zones[z].deploy) return { x: this.Z[z].pad[0] + 1, y: this.Z[z].pad[1] + 1, r: 8, z };
    return null;
  }
  clean(x, y) {
    const tx = Math.floor(x), ty = Math.floor(y);
    if (this.zones[zoneAt(tx, ty)].claimed) return true;
    const b = this._bub;
    return !!b && Math.hypot(tx + 0.5 - b.x, ty + 0.5 - b.y) <= b.r;
  }
  active(b) { return this.zones[b.zone].claimed || b.type === 'relay' || this.cheat.anywhere || (!!this._bub && this.clean(b.x, b.y)); }

  // ---------- map ----------
  genMap() {
    const rock = this.rock = new Uint8Array(MAP_W * MAP_H);
    const ore = this.ore = new Uint8Array(MAP_W * MAP_H);
    this.grid = new Int32Array(MAP_W * MAP_H);
    const fill = (x0, y0, w, h, v) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (inMap(x, y)) rock[idx(x, y)] = v; };
    fill(0, 0, MAP_W, 2, 1); fill(0, MAP_H - 2, MAP_W, 2, 1); fill(0, 0, 2, MAP_H, 1); fill(MAP_W - 2, 0, 2, MAP_H, 1);
    fill(41, 0, 3, MAP_H, 1); fill(84, 0, 3, MAP_H, 1); fill(43, 35, 42, 3, 1);
    for (const [ot, cx, cy, rx, ry] of this.Y ? this.Y.patches : PATCHES)
      for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++)
        if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) ore[idx(x, y)] = ot;
    const poi = [];
    for (let z = 1; z < 4; z++) { poi.push([this.Z[z].pad[0] + 1, this.Z[z].pad[1] + 1, 7]); for (const n of this.Z[z].nests) poi.push([n[0], n[1], 4]); }
    for (const n of this.N) poi.push([n.x + 1, n.y + 1, 4]);
    for (const g of GATES) poi.push([g[0] + g[2] / 2, g[1] + g[3] / 2, 7]);
    this.poi = poi;
    // Rock clumps give the ruins cover and break up sight lines.
    for (let z = 1; z < 4; z++) {
      const [zx, zy, zw, zh] = this.Z[z].rect[0];
      for (let i = 0; i < (z === 3 ? 34 : 26); i++) {
        const cx = zx + this.rand() * zw, cy = zy + this.rand() * zh, r = 1 + this.rand() * 1.5;
        if (poi.some(p => Math.hypot(p[0] - cx, p[1] - cy) < p[2] + r)) continue;
        for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++)
          if (inMap(x, y) && Math.hypot(x - cx, y - cy) <= r && !ore[idx(x, y)]) rock[idx(x, y)] = 1;
      }
    }
    for (const g of GATES) fill(g[0], g[1], g[2], g[3], 0);
    if (this.Y) { for (const g of this.Y.clear) fill(...g, 0); for (const g of this.Y.solid) fill(...g, 1); }
    // Guarantee that every point of interest is reachable.
    for (let pass = 0; pass < 4; pass++) {
      const reach = this.floodFrom(20, 38);
      const bad = poi.filter(p => !reach[idx(Math.floor(p[0]), Math.floor(p[1]))]);
      this.reach = reach;
      if (!bad.length) break;
      for (const p of bad) {
        const z = Math.max(1, zoneAt(Math.floor(p[0]), Math.floor(p[1])));
        let x = p[0], y = p[1]; const tx = this.Z[z].pad[0], ty = this.Z[z].pad[1];
        while (Math.hypot(tx - x, ty - y) > 1) { const d = Math.hypot(tx - x, ty - y); fill(Math.floor(x), Math.floor(y), 2, 2, 0); x += (tx - x) / d; y += (ty - y) / d; }
      }
    }
  }
  floodFrom(x, y) {
    const seen = new Uint8Array(MAP_W * MAP_H), q = [idx(x, y)]; seen[q[0]] = 1;
    while (q.length) {
      const i = q.pop(), cx = i % MAP_W, cy = (i / MAP_W) | 0;
      for (let d = 0; d < 4; d++) { const nx = cx + DX[d], ny = cy + DY[d]; if (inMap(nx, ny) && !this.rock[idx(nx, ny)] && !seen[idx(nx, ny)]) { seen[idx(nx, ny)] = 1; q.push(idx(nx, ny)); } }
    }
    return seen;
  }
  freeSpot(z, minD, list) {
    const [zx, zy, zw, zh] = this.Z[z].rect[0];
    for (let i = 0; i < 60; i++) {
      const x = zx + 2 + Math.floor(this.rand() * (zw - 4)), y = zy + 2 + Math.floor(this.rand() * (zh - 4)), k = idx(x, y);
      if (this.rock[k] || this.ore[k] || !this.reach[k] || this.grid[k]) continue;
      if (this.poi.some(p => Math.hypot(p[0] - x, p[1] - y) < 4)) continue;
      if (list && list.some(c => Math.hypot(c.x - x, c.y - y) < minD)) continue;
      return { x: x + 0.5, y: y + 0.5 };
    }
    return null;
  }
  populate(z, first) {
    const Z = this.Z[z];
    let need = Z.crates - this.crates.filter(c => c.z === z).length;
    if (!first) need = Math.ceil(need * 0.6);
    for (let i = 0; i < need; i++) {
      const s = this.freeSpot(z, 4.5, this.crates); if (!s) continue;
      const safe = this.rand() < 0.24;
      this.crates.push({ id: this.nextId++, x: s.x, y: s.y, z, safe });
      if (this.rand() < (safe ? 0.95 : 0.5)) {
        const n = this.ri(1, 2) + (safe ? 1 : 0) + (z === 3 ? 1 : 0);
        for (let k = 0; k < n; k++) this.spawnEnemy(this.rand() < (z === 1 ? 0.2 : 0.45) ? 'spitter' : 'runner', s.x + this.rand() * 3 - 1.5, s.y + this.rand() * 3 - 1.5, 'sleep');
      }
    }
    if (!first) return;
    if (this.Y && z === 1) {
      this.crates = this.crates.filter(c => c.z !== 1 || Math.hypot(c.x - Z.pad[0], c.y - Z.pad[1]) > 11);
      for (const [x, y, safe] of this.Y.crates) this.crates.push({ id: this.nextId++, x, y, z, safe: !!safe });
      this.enemies = this.enemies.filter(e => zoneAt(Math.floor(e.x), Math.floor(e.y)) !== 1 || Math.hypot(e.x - Z.pad[0], e.y - Z.pad[1]) > 13);
      for (const [x, y] of this.Y.guards) this.spawnEnemy('runner', x, y, 'sleep');
      return;
    }
    const [px, py] = Z.pad;
    const guard = z === 1 ? ['brute', 'runner', 'runner', 'runner'] : z === 2 ? ['brute', 'brute', 'spitter', 'spitter', 'runner'] : ['boss', 'spitter', 'spitter'];
    guard.forEach((k, i) => { const a = i * 2.1; this.spawnEnemy(k, px + 1 + Math.cos(a) * 3.2, py + 1 + Math.sin(a) * 3.2, 'sleep'); });
  }
  // Runs after the map is populated so that the layout of a seed stays the same with and without trams.
  parkTrams() {
    for (const [X, Y, w, h] of SCENERY.solid) {
      for (let y = Y; y < Y + h; y++) for (let x = X; x < X + w; x++) { this.rock[idx(x, y)] = 1; this.reach[idx(x, y)] = 0; }
      for (const o of [...this.crates, ...this.enemies]) if (o.x > X - 0.6 && o.x < X + w + 0.6 && o.y > Y - 0.6 && o.y < Y + h + 0.6) {
        const spots = []; for (let y = Y - 2; y < Y + h + 2; y++) for (const x of [X - 2, X + w + 1]) if (this.reach[idx(x, y)] && !this.rock[idx(x, y)] && !this.crates.some(c => Math.hypot(c.x - x - 0.5, c.y - y - 0.5) < 1)) spots.push([x + 0.5, y + 0.5]);
        const s = spots.sort((a, b) => Math.hypot(a[0] - o.x, a[1] - o.y) - Math.hypot(b[0] - o.x, b[1] - o.y))[0]; if (s) [o.x, o.y] = s;
      }
    }
  }
  prebuild() {
    this.put('hq', 15, 34, 0);
    // Starter iron line with a deliberate two-tile gap at (12..13, 35).
    this.put('miner', 8, 24, 0); this.put('miner', 11, 24, 0);
    for (let y = 24; y <= 29; y++) this.put('belt', 10, y, 1);
    this.put('smelter', 10, 30, 0);
    for (let y = 32; y <= 34; y++) this.put('belt', 11, y, 1);
    this.put('belt', 11, 35, 0); this.put('belt', 14, 35, 0);
  }

  // ---------- building ----------
  put(type, x, y, dir = 0, extra) {
    const D = BUILD[type];
    const b = { id: this.nextId++, type, x, y, dir, hp: D.hp, zone: zoneAt(x, y), st: 'ok', rr: 0, want: false };
    if (isBelt(b)) b.items = [];
    else if (type === 'junction') b.q = [[], [], [], []];
    else if (type === 'router' || type === 'sorter') { b.item = null; b.cd = 0; b.from = 0; if (type === 'sorter') b.filter = null; }
    else if (type === 'unloader') { b.filter = null; b.cd = 0; b.keep = null; } // null: default reserve, see keepOf
    else if (type === 'miner') { const o = this.oreUnder(x, y); b.ore = o.type; b.n = o.n; b.prog = 0; b.on = 0; b.cd = 0; }
    else if (type === 'smelter' || type === 'assembler') { b.inv = {}; b.cur = null; b.prog = 0; b.out = null; b.on = 0; b.cd = 0; if (type === 'assembler') b.recipe = null; }
    else if (type === 'generator') { b.coal = 0; b.fuel = 0; }
    else if (type === 'salvager') { b.node = this.N.findIndex(n => n.x === x && n.y === y); b.prog = 0; b.on = 0; b.cd = 0; }
    else if (type === 'gun') { b.nr = 40; b.ar = 0; b.cd = 0; b.tg = 0; b.ang = 0; b.scan = 0; }
    else if (type === 'arc') { b.cd = 0; }
    else if (type === 'repair') { b.cd = 0; }
    else if (type === 'drone') { b.buf = {}; b.cnt = 0; b.wait = 0; b.dr = [{ s: 0, p: 0, cargo: null }, { s: 0, p: 0, cargo: null }]; }
    if (extra) Object.assign(b, extra);
    this.buildings.set(b.id, b);
    for (let j = 0; j < D.size; j++) for (let i = 0; i < D.size; i++) this.grid[idx(x + i, y + j)] = b.id;
    if (type === 'hq') this.hqId = b.id;
    this._dirty = true;
    return b;
  }
  del(b) {
    const s = BUILD[b.type].size;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) if (this.grid[idx(b.x + i, b.y + j)] === b.id) this.grid[idx(b.x + i, b.y + j)] = 0;
    this.buildings.delete(b.id);
    this._dirty = true;
  }
  hq() { return this.buildings.get(this.hqId); }
  oreUnder(x, y) {
    const c = [0, 0, 0, 0];
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) if (inMap(x + i, y + j)) c[this.ore[idx(x + i, y + j)]]++;
    let type = 0, n = 0; for (let k = 1; k < 4; k++) if (c[k] > n) { n = c[k]; type = k; }
    return { type, n };
  }
  afford(cost) { if (this.cheat.free) return true; for (const k in cost) if ((this.stock[k] || 0) < cost[k]) return false; return true; }
  pay(cost) { if (this.cheat.free) return; for (const k in cost) this.stock[k] -= cost[k]; }
  refund(cost) { if (this.cheat.free) return; for (const k in cost) this.stock[k] = Math.min(STOCK_CAP, (this.stock[k] || 0) + cost[k]); }

  // Returns null if placement is legal, otherwise a reason string.
  whyNot(type, x, y, ignoreCost) {
    const D = BUILD[type];
    if (!D || D.hidden) return '不可建造';
    if (!this.hasTech(D.tech)) return '尚未解锁';
    let node = null;
    for (const n of this.N) if (x < n.x + 2 && x + D.size > n.x && y < n.y + 2 && y + D.size > n.y) node = n;
    if (type === 'salvager' && !(node && node.x === x && node.y === y)) return `只能装在${COPY.landmarks.node}上`;
    if (type !== 'salvager' && node) return `${COPY.landmarks.node}只能装${BUILD.salvager.n}`;
    for (let j = 0; j < D.size; j++) for (let i = 0; i < D.size; i++) {
      const cx = x + i, cy = y + j;
      if (this.isRock(cx, cy)) return '有岩石';
      if (!this.cheat.anywhere && !this.clean(cx, cy)) return COPY.hints.buildBlocked;
      const o = this.at(cx, cy);
      if (o && !(isLogi(o) && D.logi && o.type !== type) && !(isBelt(o) && isBelt({ type }))) return '已有建筑';
      for (let z = 1; z < 4; z++) { const [px, py] = this.Z[z].pad; if (cx >= px && cx < px + 2 && cy >= py && cy < py + 2) return COPY.landmarks.pad; }
      if (this.crates.some(c => Math.floor(c.x) === cx && Math.floor(c.y) === cy)) return '有未搜刮的箱子';
    }
    if (type === 'miner' && !this.oreUnder(x, y).n) return '需要放在矿上';
    if (!ignoreCost && !this.afford(D.cost)) return '材料不足';
    return null;
  }
  cmdBuild(type, x, y, dir = 0, opt) {
    if (this.lost) return '维修站失守了';
    const old = BUILD[type] && BUILD[type].size === 1 ? this.at(x, y) : null;
    if (old && old.type === type && isBelt(old)) { if (old.dir !== dir) { old.dir = dir; this._dirty = true; } return null; }
    const why = this.whyNot(type, x, y); if (why) return why;
    let keep = null;
    if (old) { if (isBelt(old) && isBelt({ type })) keep = old.items; this.refund(BUILD[old.type].cost); this.del(old); }
    this.pay(BUILD[type].cost);
    const b = this.put(type, x, y, dir);
    if (keep) b.items = keep;
    if (opt) { if (opt.recipe && type === 'assembler') b.recipe = opt.recipe; if (opt.filter && 'filter' in b) b.filter = opt.filter; if (Number.isFinite(opt.keep) && 'keep' in b) b.keep = opt.keep; }
    this.ghosts = this.ghosts.filter(g => !this.overlap(g, b));
    this.stats.built++;
    return null;
  }
  overlap(a, b) { const s = BUILD[a.type].size, r = BUILD[b.type].size; return a.x < b.x + r && a.x + s > b.x && a.y < b.y + r && a.y + s > b.y; }
  contents(b) {
    const o = {};
    const add = (k, n) => { if (k && n > 0) o[k] = (o[k] || 0) + n; };
    if (b.items) for (const it of b.items) add(it.i, 1);
    if (b.q) for (const q of b.q) for (const it of q) add(it.i, 1);
    if (b.item) add(b.item, 1);
    if (b.inv) for (const k in b.inv) add(k, b.inv[k]);
    if (b.cur) { const r = RECIPES[b.cur]; for (const k in r.in) add(k, r.in[k]); }
    if (b.on && b.out) add(b.out, b.on);
    if (b.buf) for (const k in b.buf) add(k, b.buf[k]);
    if (b.dr) for (const d of b.dr) if (d.cargo && d.s === 1) for (const k in d.cargo) add(k, d.cargo[k]);
    if (b.coal) add('coal', b.coal);
    return o;
  }
  cmdRemove(x, y) {
    const b = this.at(x, y);
    if (!b) { const n = this.ghosts.length; this.ghosts = this.ghosts.filter(g => !(x >= g.x && y >= g.y && x < g.x + BUILD[g.type].size && y < g.y + BUILD[g.type].size)); return n === this.ghosts.length ? '没有建筑' : null; }
    if (BUILD[b.type].hidden) return '无法拆除';
    this.refund(BUILD[b.type].cost);
    const c = this.contents(b); for (const k in c) this.stock[k] = Math.min(STOCK_CAP, (this.stock[k] || 0) + c[k]);
    this.del(b);
    return null;
  }
  cmdRotate(id) { const b = this.buildings.get(id); if (b) { b.dir = (b.dir + 1) % 4; } }
  cmdRecipe(id, r) {
    const b = this.buildings.get(id); if (!b || b.type !== 'assembler' || b.recipe === r) return;
    if (r && !this.hasTech(RECIPES[r].tech)) return;
    const c = this.contents(b); for (const k in c) this.stock[k] = Math.min(STOCK_CAP, (this.stock[k] || 0) + c[k]);
    b.recipe = r; b.inv = {}; b.cur = null; b.prog = 0; b.on = 0; b.out = null;
  }
  cmdFilter(id, f) { const b = this.buildings.get(id); if (b && 'filter' in b) b.filter = f; }
  keepOf(b) { return b.keep !== null && b.keep !== undefined ? b.keep : b.filter === 'iron' || b.filter === 'copper' ? 50 : 0; }
  cmdKeep(id, n) { const b = this.buildings.get(id); if (b && b.type === 'unloader') b.keep = n; }
  cmdOverclock(id) {
    const b = this.buildings.get(id);
    if (!b || !this.hasTech('overclock') || b.oc || !['miner', 'smelter', 'assembler', 'salvager'].includes(b.type)) return '无法超频';
    if (!this.afford({ catalyst: 3 })) return `需要 3 份${ITEMS.catalyst.n}`;
    this.pay({ catalyst: 3 }); b.oc = true; return null;
  }
  techWhy(k) {
    const T = TECH[k]; if (this.tech[k]) return '已研究'; if (T.auto) return '接管封冬区后解锁';
    for (const r of T.req || []) if (!this.tech[r]) return '需要先研究 ' + TECH[r].n;
    return this.afford(T.cost) ? null : '材料不足';
  }
  cmdTech(k) { const w = this.techWhy(k); if (w) return w; this.pay(TECH[k].cost); this.tech[k] = true; this.say('研究完成：' + TECH[k].n, 'good'); this.mark('tech:' + k); return null; }
  cmdUpgrade(k) {
    const U = UPGRADES[k], l = this.up[k]; if (l >= U.max) return '已满级'; if (!this.afford(U.cost[l])) return '材料不足';
    this.pay(U.cost[l]); this.up[k]++; if (k === 'armor') this.player.hp += 35; this.say(U.n + ' 升至 ' + this.up[k] + ' 级', 'good'); return null;
  }
  cmdTakeKit(k) {
    if (!this.nearHq()) return '需要在维修站旁'; if (!(this.stock[k] > 0)) return '没有库存';
    if (this.bagW() + ITEMS[k].w > this.bagCap()) return '背包太重';
    this.stock[k]--; this.player.bag[k] = (this.player.bag[k] || 0) + 1; return null;
  }
  cmdStoreKit(k) { if (!this.nearHq() || !this.player.bag[k]) return; this.stock[k] = (this.stock[k] || 0) + this.player.bag[k]; delete this.player.bag[k]; }
  cmdDrop(k) {
    const p = this.player; if (!p.bag[k] || p.dead) return;
    if (--p.bag[k] <= 0) delete p.bag[k];
    this.drops.push({ x: p.x, y: p.y, i: k, n: 1, cd: 3 });
  }
  cmdDash() {
    const p = this.player; if (p.dead || p.dashCd > 0) return;
    let vx = this.in.mx, vy = this.in.my; if (!vx && !vy) { vx = Math.cos(p.ang); vy = Math.sin(p.ang); }
    const l = Math.hypot(vx, vy) || 1; p.dvx = vx / l; p.dvy = vy / l; p.dash = 0.17; p.dashCd = 1.1;
  }
  cmdReload() { const p = this.player; if (p.reload <= 0 && p.mag < 24 && (p.ammo > 0 || this.cheat.ammo)) p.reload = 1.0; }
  cmdRebuild(R = 12, max = 99) {
    const p = this.player; let n = 0;
    for (const g of [...this.ghosts]) {
      if (n >= max) break;
      const s = BUILD[g.type].size / 2;
      if (Math.hypot(g.x + s - p.x, g.y + s - p.y) <= R && !this.cmdBuild(g.type, g.x, g.y, g.dir, g)) n++;
    }
    return n;
  }

  // ---------- belt routing ----------
  // Dijkstra over (cell, direction). Existing belts may be crossed at a right angle or followed along their own direction.
  route(x0, y0, x1, y1) {
    if (!inMap(x0, y0) || !inMap(x1, y1)) return null;
    if (x0 === x1 && y0 === y1) return [[x0, y0]];
    const sb = this.at(x0, y0), eb = this.at(x1, y1), N = MAP_W * MAP_H;
    const own = (b, s) => b && s && b.id === s.id;
    const block = new Uint8Array(N); // 0 free, 1 blocked, 2 crossable belt
    const legal = (x, y) => {
      const k = idx(x, y); if (block[k]) return block[k] - 1;
      let r = 0; const b = this.at(x, y);
      if (this.isRock(x, y) || (!this.cheat.anywhere && !this.clean(x, y))) r = 1;
      else if (own(b, sb) || own(b, eb)) r = 0;
      else if (b) r = isBelt(b) ? 2 : b.type === 'junction' ? 3 : 1;
      else if (this.N.some(n => x >= n.x && y >= n.y && x < n.x + 2 && y < n.y + 2) || this.crates.some(c => Math.floor(c.x) === x && Math.floor(c.y) === y)) r = 1;
      else for (let z = 1; z < 4; z++) { const [px, py] = this.Z[z].pad; if (x >= px && x < px + 2 && y >= py && y < py + 2) r = 1; }
      block[k] = r + 1; return r;
    };
    const dist = new Int32Array(N * 4).fill(INF), prev = new Int32Array(N * 4).fill(-1), buckets = [];
    const push = (s, d) => { (buckets[d] || (buckets[d] = [])).push(s); };
    const major = Math.abs(x1 - x0) >= Math.abs(y1 - y0) ? 0 : 1;
    for (let d = 0; d < 4; d++) { const s = idx(x0, y0) * 4 + d; dist[s] = d % 2 === major ? 0 : 1; push(s, dist[s]); }
    let goal = -1;
    for (let c = 0; c < buckets.length && goal < 0; c++) {
      const bk = buckets[c]; if (!bk) continue;
      for (let i = 0; i < bk.length; i++) {
        const s = bk[i]; if (dist[s] !== c) continue;
        const k = s >> 2, d = s & 3, x = k % MAP_W, y = (k / MAP_W) | 0;
        if (x === x1 && y === y1) { goal = s; break; }
        const here = legal(x, y), start = x === x0 && y === y0;
        for (let nd = 0; nd < 4; nd++) {
          if (!start && nd === (d + 2) % 4) continue;
          if (start && nd !== d) continue;
          if (here >= 2 && nd !== d) continue;
          const nx = x + DX[nd], ny = y + DY[nd]; if (!inMap(nx, ny)) continue;
          const l = legal(nx, ny); if (l === 1) continue;
          if (l === 2 && !(nx === x1 && ny === y1) && this.at(nx, ny).dir === (nd + 2) % 4) continue;
          const nc = c + 2 + (nd !== d ? 1 : 0) + (l >= 2 ? 3 : 0), ns = idx(nx, ny) * 4 + nd;
          if (nc < dist[ns]) { dist[ns] = nc; prev[ns] = s; push(ns, nc); }
        }
      }
    }
    if (goal < 0) return null;
    const out = []; for (let s = goal; s >= 0; s = prev[s]) out.push([(s >> 2) % MAP_W, ((s >> 2) / MAP_W) | 0]);
    return out.reverse();
  }
  // Turns a path into build steps, inserting junctions at crossings and a router when branching off a live belt.
  planBelt(path, type, dir0 = 0) {
    if (path.length === 1) { const [x, y] = path[0]; return [{ type, x, y, dir: dir0, why: this.whyNot(type, x, y, true) }]; }
    const sb = this.at(...path[0]), eb = this.at(...path[path.length - 1]), steps = [];
    let pd = -1;
    for (let i = 0; i < path.length; i++) {
      const [x, y] = path[i], b = this.at(x, y);
      let d = pd;
      if (i < path.length - 1) for (let k = 0; k < 4; k++) if (x + DX[k] === path[i + 1][0] && y + DY[k] === path[i + 1][1]) d = k;
      const st = { type, x, y, dir: d, why: null };
      if (b && sb && b.id === sb.id) {
        if (!isBelt(b)) { pd = d; continue; }
        if (b.dir !== d) { const f = this.at(b.x + DX[b.dir], b.y + DY[b.dir]); if (f) st.type = 'router'; }
      } else if (b && eb && b.id === eb.id) { pd = d; continue; }
      else if (b && b.type === 'junction') { pd = d; continue; }
      else if (b && isBelt(b) && b.dir % 2 !== d % 2) st.type = 'junction';
      st.why = st.type === type && b && isBelt(b) ? null : this.whyNot(st.type, x, y, true);
      steps.push(st); pd = d;
    }
    return steps;
  }
  cmdBelt(steps) { let n = 0; for (const s of steps) if (!s.why && !this.cmdBuild(s.type, s.x, s.y, s.dir)) n++; return n; }

  // Follows a belt downstream and returns the building it ends at, or null for a dead end or loop.
  beltEnd(b) {
    let d = b.dir; const seen = new Set();
    for (let i = 0; i < 600; i++) {
      const n = this.at(b.x + DX[d], b.y + DY[d]); if (!n) return null;
      if (isBelt(n)) { if (seen.has(n.id) || (n.dir + 2) % 4 === d) return null; seen.add(n.id); d = n.dir; b = n; }
      else if (n.type === 'junction') b = n;
      else return n;
    }
    return null;
  }

  // ---------- item transfer ----------
  perim(b) {
    if (b._per) return b._per;
    const s = BUILD[b.type].size, r = [];
    for (let i = 0; i < s; i++) r.push([b.x + s, b.y + i, b.x + s - 1, b.y + i]);
    for (let i = 0; i < s; i++) r.push([b.x + i, b.y + s, b.x + i, b.y + s - 1]);
    for (let i = 0; i < s; i++) r.push([b.x - 1, b.y + i, b.x, b.y + i]);
    for (let i = 0; i < s; i++) r.push([b.x + i, b.y - 1, b.x + i, b.y]);
    return (b._per = r);
  }
  invCap(rk, k) { const r = RECIPES[rk]; return ITEMS[r.out[0]].kit ? r.in[k] : Math.max(r.in[k] * 2, 4); }
  // Offers one item to building t from source cell (sx, sy). Returns true if taken.
  offer(t, item, sx, sy) {
    if (!this.active(t)) return false;
    switch (t.type) {
      case 'hq': this.addStock(item, 1, 'auto'); return true;
      case 'belt': case 'fastbelt': {
        if (sx === t.x + DX[t.dir] && sy === t.y + DY[t.dir]) return false;
        const L = t.items, n = L.length;
        if (n && L[n - 1].p < GAP) return false;
        let e = 0; for (let k = 0; k < 4; k++) if (t.x - DX[k] === sx && t.y - DY[k] === sy) e = k;
        L.push({ i: item, p: 0, e }); return true;
      }
      case 'junction': {
        let d = -1; for (let k = 0; k < 4; k++) if (t.x - DX[k] === sx && t.y - DY[k] === sy) d = k;
        if (d < 0 || t.q[d].length >= 2) return false;
        t.q[d].push({ i: item, t: 0.2 }); return true;
      }
      case 'router': case 'sorter': {
        if (t.item) return false;
        let d = 0; for (let k = 0; k < 4; k++) if (t.x - DX[k] === sx && t.y - DY[k] === sy) d = k;
        t.item = item; t.from = d; t.cd = 0.12; return true;
      }
      case 'smelter': {
        for (const rk of SMELTS) { const r = RECIPES[rk]; if (r.in[item] && this.hasTech(r.tech) && (t.inv[item] || 0) < this.invCap(rk, item)) { t.inv[item] = (t.inv[item] || 0) + 1; return true; } }
        return false;
      }
      case 'assembler': {
        const r = RECIPES[t.recipe]; if (!r || !r.in[item] || this.stocked(r.out[0]) || (t.inv[item] || 0) >= this.invCap(t.recipe, item)) return false;
        t.inv[item] = (t.inv[item] || 0) + 1; return true;
      }
      case 'generator': if (item !== 'coal' || t.coal >= 8) return false; t.coal++; return true;
      case 'gun':
        if (item === 'ammo' && t.nr <= 40) { t.nr += 20; return true; }
        if (item === 'ap' && t.ar <= 40) { t.ar += 20; return true; }
        return false;
      case 'drone': if (t.cnt >= 24) return false; t.buf[item] = (t.buf[item] || 0) + 1; t.cnt++; return true;
    }
    return false;
  }
  dump(b, item) {
    const per = this.perim(b), n = per.length;
    for (let k = 0; k < n; k++) {
      const c = per[((b.dr0 || 0) + k) % n], t = this.at(c[0], c[1]);
      if (t && t !== b && this.offer(t, item, c[2], c[3])) { b.dr0 = ((b.dr0 || 0) + k + 1) % n; return true; }
    }
    return false;
  }
  addStock(item, n, src) {
    this.stock[item] = Math.min(STOCK_CAP, (this.stock[item] || 0) + n);
    if (src) { const s = this.stats[src]; s[item] = (s[item] || 0) + n; const r = this.ringIn[Math.floor(this.t) % 60]; r[item] = (r[item] || 0) + n; }
  }
  rate(item) { let n = 0; for (let i = 0; i < 60; i++) n += (this.ringIn[i][item] || 0) - (this.ringOut[i][item] || 0); return n; }

  // ---------- main step ----------
  step(dt = DT) {
    if (this.lost) return;
    const sec = Math.floor(this.t); this.t += dt;
    if (Math.floor(this.t) !== sec) this.everySecond();
    this._bub = this.bubble();
    this.updPlayer(dt);
    this.updPower(dt);
    for (const b of this.buildings.values()) this.updBuilding(b, dt);
    this.updZones(dt);
    this.updWave(dt);
    this.updEnemies(dt);
    this.updBullets(dt);
    for (const f of this.fx) f.t -= dt;
    if (this.fx.length) this.fx = this.fx.filter(f => f.t > 0);
  }
  everySecond() {
    const i = Math.floor(this.t) % 60; this.ringIn[i] = {}; this.ringOut[i] = {};
    // Emergency fabrication prevents an unrecoverable iron shortage.
    if ((this.stock.iron || 0) < 40) this.stock.iron = (this.stock.iron || 0) + 0.5;
    if (this.t - this.lastInput > 8) this.metrics.idle++;
    while (this.obj < OBJECTIVES.length) {
      const [a, b] = OBJECTIVES[this.obj].p(this); if (a < b) break;
      this.say('目标完成：' + OBJECTIVES[this.obj].t, 'good'); this.mark('objective:' + this.obj); this.obj++;
    }
  }

  // ---------- power & machines ----------
  drawOf(b) { return (BUILD[b.type].power || 0) * (b.oc ? 2 : 1) + (b.oc && !BUILD[b.type].power ? 15 : 0); }
  updPower(dt) {
    let sup = 0, dem = 0, heat = 0;
    for (const b of this.buildings.values()) {
      if (!this.active(b)) continue;
      if (b.type === 'generator') {
        if (b.fuel <= 0 && b.coal > 0) { b.coal--; b.fuel = 1; }
        if (b.fuel > 0) { sup += 60; heat += 3 * this._load || 0; b.fuel -= dt / 5 * Math.max(0.1, this._load || 0); b.st = 'ok'; } else { b.st = 'noin'; b.miss = 'coal'; }
        continue;
      }
      const pw = this.drawOf(b);
      if (pw) dem += b.want ? pw : pw * 0.1;
      if (b.want && BUILD[b.type].heat) heat += BUILD[b.type].heat * (b.oc ? 2 : 1);
    }
    this._load = sup > 0 ? Math.min(1, dem / sup) : 0;
    this.power.supply = sup; this.power.demand = dem; this.power.sat = dem <= 0 ? 1 : Math.min(1, sup / dem);
    this.heat += (heat - this.heat) * Math.min(1, dt / 10);
  }
  updBuilding(b, dt) {
    const D = BUILD[b.type];
    if (!this.active(b)) { b.st = 'inert'; b.want = false; return; }
    if (b.st === 'inert') b.st = 'ok';
    if (b.hp < D.hp) {
      let h = this.zones[b.zone].stab >= 100 ? (b.zone === 0 ? 2 : 4) : 0;
      const p = this.player, s = D.size / 2;
      if (!p.dead && Math.hypot(b.x + s - p.x, b.y + s - p.y) < 3.5) h += 14;
      b.hp = Math.min(D.hp, b.hp + h * dt);
    }
    const sat = this.power.sat;
    switch (b.type) {
      case 'belt': case 'fastbelt': {
        const L = b.items; if (!L.length) return;
        const mv = (b.type === 'belt' ? 2 : 4) * this.tune.beltSpeed * dt;
        let lim = 1;
        for (let k = 0; k < L.length; k++) { const it = L[k]; if (it.p < lim) it.p = Math.min(lim, it.p + mv); lim = it.p - GAP; }
        if (L[0].p >= 1) { const t = this.at(b.x + DX[b.dir], b.y + DY[b.dir]); if (t && this.offer(t, L[0].i, b.x, b.y)) L.shift(); }
        return;
      }
      case 'junction':
        for (let d = 0; d < 4; d++) { const q = b.q[d]; if (!q.length) continue; for (const it of q) it.t -= dt; if (q[0].t <= 0) { const t = this.at(b.x + DX[d], b.y + DY[d]); if (t && this.offer(t, q[0].i, b.x, b.y)) q.shift(); } }
        return;
      case 'router': case 'sorter': {
        if (!b.item || (b.cd -= dt) > 0) return;
        const back = (b.from + 2) % 4; let ds;
        if (b.type === 'sorter') ds = b.item === b.filter ? [b.from] : (b.rr++ % 2 ? [(b.from + 1) % 4, (b.from + 3) % 4] : [(b.from + 3) % 4, (b.from + 1) % 4]);
        else { ds = []; for (let k = 0; k < 4; k++) { const d = (b.rr + k) % 4; if (d !== back) ds.push(d); } }
        for (const d of ds) { const t = this.at(b.x + DX[d], b.y + DY[d]); if (t && this.offer(t, b.item, b.x, b.y)) { b.item = null; if (b.type === 'router') b.rr = (d + 1) % 4; break; } }
        return;
      }
      case 'unloader': {
        if ((b.cd -= dt) > 0) return; b.cd = 0.2;
        if (!b.filter) { b.st = 'norecipe'; return; }
        const nearHq = this.perim(b).some(c => { const t = this.at(c[0], c[1]); return t && t.type === 'hq'; });
        if (!nearHq) { b.st = 'nohq'; return; }
        if (!(this.stock[b.filter] >= 1)) { b.st = 'noin'; b.miss = b.filter; return; }
        // The reserve keeps automated consumers from starving construction.
        if (this.stock[b.filter] <= this.keepOf(b)) { b.st = 'keep'; return; }
        b.st = 'ok';
        const per = this.perim(b);
        for (let k = 0; k < 4; k++) {
          const c = per[(b.rr + k) % 4], t = this.at(c[0], c[1]);
          // Skip belts that lead straight back into HQ, otherwise the item would loop forever.
          if (!t || t.type === 'hq' || (isBelt(t) && (this.at(t.x + DX[t.dir], t.y + DY[t.dir]) || {}).type === 'hq')) continue;
          if (this.offer(t, b.filter, c[2], c[3])) { b.rr = (b.rr + k + 1) % 4; this.stock[b.filter]--; const r = this.ringOut[Math.floor(this.t) % 60]; r[b.filter] = (r[b.filter] || 0) + 1; break; }
        }
        return;
      }
      case 'miner': {
        const sp = b.oc ? 2 * sat : 1; b.want = b.on < 5; b.st = b.want ? 'ok' : 'full';
        if (b.want) { b.prog += dt * 0.125 * b.n * this.tune.minerRate * sp; if (b.prog >= 1) { b.prog -= 1; b.on++; } }
        if (b.on && (b.cd -= dt) <= 0 && this.dump(b, ORE_ITEM[b.ore])) { b.on--; b.cd = 0.08; }
        return;
      }
      case 'salvager': {
        const N = this.N[b.node]; if (!N) return;
        b.want = b.on < 5; b.st = !b.want ? 'full' : sat < 0.3 ? 'nopower' : 'ok';
        if (b.want) { b.prog += dt / N.every * this.tune.salvageRate * sat * (b.oc ? 2 : 1) * (this.zones[b.zone].stab >= 100 ? 1.5 : 1); if (b.prog >= 1) { b.prog -= 1; b.on++; } }
        if (b.on && (b.cd -= dt) <= 0 && this.dump(b, N.item)) { b.on--; b.cd = 0.1; }
        return;
      }
      case 'smelter': case 'assembler': this.updCrafter(b, dt, sat); return;
      case 'gun': this.updGun(b, dt); return;
      case 'arc': this.updArc(b, dt, sat); return;
      case 'repair': this.updRepair(b, dt, sat); return;
      case 'drone': this.updDrone(b, dt, sat); return;
      case 'relay': b.want = true; return;
      case 'hq': {
        // Weak built-in gun: enough for stragglers and the first wave, not a substitute for turrets.
        if ((b.cd = (b.cd || 0) - dt) > 0) return;
        const e = this.nearestFoe(b.x + 1.5, b.y + 1.5, 7.5); if (!e) return; b.cd = 0.4;
        this.fx.push({ k: 'line', x: b.x + 1.5, y: b.y + 1.5, x2: e.x, y2: e.y, c: '#cfe8ff', t: 0.08 });
        this.hurtEnemy(e, 10 * this.tune.turretDmg, 0); return;
      }
    }
  }
  updCrafter(b, dt, sat) {
    const smelt = b.type === 'smelter';
    if (b.cur) {
      const r = RECIPES[b.cur]; b.want = true;
      const pw = (smelt && !b.oc) ? 1 : sat;
      b.st = pw < 0.3 ? 'nopower' : 'ok';
      b.prog += dt * this.tune.craftSpeed * (b.oc ? 2 : 1) * pw / r.t;
      if (b.prog >= 1) { b.out = r.out[0]; b.on += r.out[1]; b.cur = null; b.prog = 0; }
    }
    if (!b.cur) {
      b.want = false; b.st = 'noin'; b.miss = null;
      const list = smelt ? SMELTS : b.recipe ? [b.recipe] : [];
      if (!list.length) b.st = 'norecipe';
      for (let i = 0; i < list.length; i++) {
        const li = smelt ? (b.rr + i) % list.length : i, rk = list[li], r = RECIPES[rk];
        if (smelt && !this.hasTech(r.tech)) continue;
        if (this.stocked(r.out[0])) { b.st = 'stocked'; continue; }
        let ok = true; for (const k in r.in) if ((b.inv[k] || 0) < r.in[k]) { ok = false; if (!smelt) b.miss = k; }
        if (!ok) continue;
        const cap = ITEMS[r.out[0]].kit ? 1 : 8;
        if (b.on > 0 && (b.out !== r.out[0] || b.on >= cap)) { b.st = 'full'; continue; }
        for (const k in r.in) b.inv[k] -= r.in[k];
        b.cur = rk; b.want = true; b.st = 'ok'; if (smelt) b.rr = (li + 1) % list.length; break;
      }
    }
    if (b.on > 0 && (b.cd -= dt) <= 0) { if (this.dump(b, b.out)) { b.on--; b.cd = 0.08; } else b.cd = 0.05; }
  }
  mid(b) { const s = BUILD[b.type].size / 2; return [b.x + s, b.y + s]; }
  nearestFoe(x, y, R) {
    let best = null, bd = R;
    for (const e of this.enemies) { if (e.mode === 'sleep') continue; const d = Math.hypot(e.x - x, e.y - y) - ENEMY[e.k].r; if (d < bd) { bd = d; best = e; } }
    return best;
  }
  updGun(b, dt) {
    b.cd -= dt; b.scan -= dt;
    if (b.nr <= 40 || b.ar <= 40) {
      for (const c of this.perim(b)) {
        const t = this.at(c[0], c[1]); if (!t || !t.items) continue;
        const k = t.items.findIndex(it => (it.i === 'ammo' && b.nr <= 40) || (it.i === 'ap' && b.ar <= 40));
        if (k >= 0) { if (t.items[k].i === 'ap') b.ar += 20; else b.nr += 20; t.items.splice(k, 1); break; }
      }
      const p = this.player;
      if (b.nr + b.ar <= 0 && !p.dead && p.ammo > 1 && Math.hypot(b.x + 0.5 - p.x, b.y + 0.5 - p.y) < 2.4) { p.ammo--; b.nr += 20; this.float(b.x + 0.5, b.y, '装弹', '#ffd84a'); }
    }
    if (b.nr + b.ar <= 0) { b.st = 'noin'; b.miss = 'ammo'; return; }
    b.st = 'ok';
    if (b.cd > 0) return;
    let e = b.tg && this.enemies.find(q => q.id === b.tg);
    if (!e || b.scan <= 0 || Math.hypot(e.x - b.x - 0.5, e.y - b.y - 0.5) > BUILD.gun.range + 1) { e = this.nearestFoe(b.x + 0.5, b.y + 0.5, BUILD.gun.range); b.scan = 0.3; b.tg = e ? e.id : 0; }
    if (!e) return;
    b.ang = Math.atan2(e.y - b.y - 0.5, e.x - b.x - 0.5); b.cd = 0.2;
    const ap = b.ar > 0; if (ap) b.ar--; else b.nr--;
    this.fx.push({ k: 'line', x: b.x + 0.5, y: b.y + 0.5, x2: e.x, y2: e.y, c: ap ? '#ff8a3c' : '#ffe27a', t: 0.06 });
    this.hurtEnemy(e, (ap ? 20 : 9) * this.tune.turretDmg, ap ? 12 : 0);
  }
  updArc(b, dt, sat) {
    b.cd -= dt * sat; const e = this.nearestFoe(b.x + 0.5, b.y + 0.5, BUILD.arc.range);
    b.want = !!e; b.st = sat < 0.3 ? 'nopower' : 'ok';
    if (!e || b.cd > 0 || sat < 0.2) return;
    b.cd = 0.8; let x = b.x + 0.5, y = b.y + 0.5, cur = e; const hit = new Set();
    for (let i = 0; i < 4 && cur; i++) {
      hit.add(cur.id); this.fx.push({ k: 'line', x, y, x2: cur.x, y2: cur.y, c: '#9fe8ff', t: 0.12, w: 3 });
      x = cur.x; y = cur.y; this.hurtEnemy(cur, 34 * this.tune.turretDmg, 99);
      cur = null; let bd = 3.5; for (const q of this.enemies) { if (hit.has(q.id) || q.hp <= 0 || q.mode === 'sleep') continue; const d = Math.hypot(q.x - x, q.y - y); if (d < bd) { bd = d; cur = q; } }
    }
  }
  updRepair(b, dt, sat) {
    const [cx, cy] = this.mid(b), R = BUILD.repair.range; b.want = false;
    for (const t of this.buildings.values()) { if (t.hp >= BUILD[t.type].hp) continue; const [x, y] = this.mid(t); if (Math.hypot(x - cx, y - cy) <= R) { t.hp = Math.min(BUILD[t.type].hp, t.hp + 16 * sat * dt); b.want = true; } }
    b.cd -= dt * sat;
    if (b.cd <= 0) { b.cd = 1; for (const g of this.ghosts) if (Math.hypot(g.x + 0.5 - cx, g.y + 0.5 - cy) <= R) { b.want = true; if (!this.cmdBuild(g.type, g.x, g.y, g.dir, g)) { this.float(g.x + 0.5, g.y, '重建', '#8f8'); break; } } }
    b.st = sat < 0.3 ? 'nopower' : 'ok';
  }
  updDrone(b, dt, sat) {
    const hq = this.hq(), D = Math.hypot(b.x - hq.x, b.y - hq.y); b.want = false; b.wait += dt; b.st = sat < 0.3 ? 'nopower' : 'ok';
    for (const d of b.dr) {
      if (d.s === 0) {
        if (b.cnt >= 8 || (b.cnt > 0 && b.wait > 5)) {
          d.cargo = {}; let n = 0;
          for (const k in b.buf) while (b.buf[k] > 0 && n < 8) { b.buf[k]--; b.cnt--; n++; d.cargo[k] = (d.cargo[k] || 0) + 1; }
          for (const k in b.buf) if (!b.buf[k]) delete b.buf[k];
          d.s = 1; d.p = 0; b.wait = 0;
        }
        continue;
      }
      b.want = true; d.p += dt * 8 * Math.max(0.1, sat) / Math.max(1, D);
      if (d.p >= 1) { d.p = 0; if (d.s === 1) { for (const k in d.cargo) this.addStock(k, d.cargo[k], 'auto'); d.cargo = null; d.s = 2; } else d.s = 0; }
    }
  }

  // ---------- player ----------
  bagCap() { return this.cheat.weight ? 9999 : 20 + this.up.bag * 8; }
  bagW() { let w = 0; for (const k in this.player.bag) w += ITEMS[k].w * this.player.bag[k]; return w; }
  maxHp() { return 100 + this.up.armor * 35; }
  maxAir() { return 60 + this.up.lung * 25; }
  nearHq() { const p = this.player; return Math.abs(p.x - 16.5) < 4 && Math.abs(p.y - 35.5) < 4; }
  nearDepot() {
    if (this.nearHq()) return true;
    for (const b of this.buildings.values()) if (b.type === 'drone' && this.active(b) && this.power.sat > 0.2 && Math.hypot(b.x + 1 - this.player.x, b.y + 1 - this.player.y) < 3) return true;
    return false;
  }
  useTarget() {
    const p = this.player; let best = null, bd = 1.7;
    for (const c of this.crates) { const d = Math.hypot(c.x - p.x, c.y - p.y); if (d < bd) { bd = d; best = { k: 'crate', o: c, key: 'c' + c.id, time: c.safe ? 3.2 : 1.1 }; } }
    if (best) return best;
    for (let z = 1; z < 4; z++) {
      const Z = this.Z[z], S = this.zones[z];
      if (!S.claimed && !S.deploy && Math.hypot(Z.pad[0] + 1 - p.x, Z.pad[1] + 1 - p.y) < 2.8) return { k: 'pad', z, key: 'p' + z, time: 1.5, ok: !!p.bag[Z.kit], kit: Z.kit };
    }
    return null;
  }
  updPlayer(dt) {
    const p = this.player, inp = this.in, C = this.cheat;
    p.hurt = Math.max(0, p.hurt - dt);
    if (p.dead > 0) { p.dead -= dt; if (p.dead <= 0) { p.dead = 0; p.x = 19.5; p.y = 38; p.hp = this.maxHp(); p.air = this.maxAir(); p.alert = 0; p.alertStage = 0; p.mag = 24; if (this.Y) { p.x = this.Y.spawn[0] - 1.8; p.y = this.Y.spawn[1]; p.ammo = 16; p.filter = 3; } } return; }
    // Sample yard: a lost claim can be retried on the spot, without a trip to the repair station.
    if (this.Y && !this.zones[1].claimed && !this.zones[1].deploy && !p.bag.relay_kit) p.bag.relay_kit = 1;
    // movement
    let mx = inp.mx, my = inp.my; const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
    const load = Math.min(1, this.bagW() / this.bagCap());
    let sp = 5.6 * (1 - 0.35 * load) * (C.speed ? 2.5 : 1);
    if (p.dash > 0) { p.dash -= dt; mx = p.dvx; my = p.dvy; sp = 17; }
    p.dashCd -= dt;
    this.moveBody(p, mx * sp * dt, my * sp * dt, 0.35);
    p.ang = Math.atan2(inp.ay, inp.ax);
    // environment
    const tx = Math.floor(p.x), ty = Math.floor(p.y), z = zoneAt(tx, ty), clean = this.clean(p.x, p.y);
    if (clean) {
      p.air = Math.min(this.maxAir(), p.air + 20 * dt);
      if (p.hurt <= 0) p.hp = Math.min(this.maxHp(), p.hp + 7 * dt);
      p.alert = Math.max(0, p.alert - 6 * dt); if (p.alert < 5) p.alertStage = 0;
    } else {
      if (!C.air) p.air -= dt * this.Z[z].drain * this.tune.filterDrain;
      if (p.air <= 0) { if (p.filter > 0) { p.filter--; p.air += 40; this.say('更换滤芯，剩余 ' + p.filter, 'info'); } else { p.air = 0; this.hurtPlayer(9 * dt, true); if (p.dead) return; } }
      this.addAlert(0.45 * z * dt);
      if (p.alert >= 100 && (p.packCd -= dt) <= 0) { p.packCd = 13; this.spawnPack(3 + z * 2); }
    }
    this.trackRaid(clean && !this._bub, z, dt);
    // resupply & bank
    if ((p.supCd -= dt) <= 0) {
      p.supCd = 0.12;
      if (this.nearDepot()) {
        if (p.ammo < 8 && this.stock.ammo >= 1) { p.ammo++; this.stock.ammo--; }
        else if (p.filter < 3 && this.stock.filter >= 1) { p.filter++; this.stock.filter--; }
        for (const k in p.bag) if (!ITEMS[k].kit) { this.addStock(k, 1, 'manual'); if (p.raid === null && this._lastRaid) this._lastRaid.value += ITEMS[k].w; this.float(p.x, p.y - 0.8, '+' + ITEMS[k].n, ITEMS[k].c); if (--p.bag[k] <= 0) delete p.bag[k]; break; }
      }
    }
    // pick up drops
    for (const d of this.drops) {
      d.cd -= dt; if (d.cd > 0 || d.n <= 0 || Math.hypot(d.x - p.x, d.y - p.y) > 1.2) continue;
      while (d.n > 0 && this.bagW() + ITEMS[d.i].w <= this.bagCap()) { d.n--; p.bag[d.i] = (p.bag[d.i] || 0) + 1; this.float(d.x, d.y - 0.4, '+' + ITEMS[d.i].n, ITEMS[d.i].c); }
    }
    if (this.drops.length) this.drops = this.drops.filter(d => d.n > 0);
    // interaction (hold)
    const u = inp.use ? this.useTarget() : null;
    if (!u || (u.k === 'pad' && !u.ok)) { p.use = 0; p.useKey = null; }
    else {
      if (p.useKey !== u.key) { p.useKey = u.key; p.use = 0; }
      p.use += dt; this.addAlert((u.k === 'crate' && u.o.safe ? 4.5 : 2) * dt);
      if (p.use >= u.time) { p.use = 0; p.useKey = null; if (u.k === 'crate') this.openCrate(u.o); else this.startDeploy(u.z); }
    }
    // weapon
    p.cd -= dt;
    if (p.reload > 0) { p.reload -= dt; if (p.reload <= 0) { if (!C.ammo) p.ammo--; p.mag = 24; } }
    else if (p.mag <= 0 && (p.ammo > 0 || C.ammo)) p.reload = 1.0;
    if (inp.fire && p.cd <= 0 && p.reload <= 0) {
      const weak = p.mag <= 0; p.cd = weak ? 0.36 : 0.13; if (!weak) p.mag--;
      const a = p.ang + (this.rand() - 0.5) * 0.07, lv = this.up.rifle;
      this.bullets.push({ x: p.x + Math.cos(a) * 0.5, y: p.y + Math.sin(a) * 0.5, vx: Math.cos(a) * 24, vy: Math.sin(a) * 24, t: 0.5, dmg: (weak ? 6 : 13) * (1 + 0.4 * lv) * this.tune.playerDmg, ap: lv >= 2 ? 5 : 0, foe: false });
      if (!clean) this.addAlert(0.5);
      for (const e of this.enemies) if (e.mode === 'sleep' && Math.hypot(e.x - p.x, e.y - p.y) < 8 && e.k !== 'boss') e.mode = 'hunt';
    }
  }
  moveBody(o, dx, dy, r) {
    const hit = (x, y) => this.isRock(Math.floor(x - r), Math.floor(y - r)) || this.isRock(Math.floor(x + r), Math.floor(y - r)) || this.isRock(Math.floor(x - r), Math.floor(y + r)) || this.isRock(Math.floor(x + r), Math.floor(y + r));
    if (!hit(o.x + dx, o.y)) o.x += dx;
    if (!hit(o.x, o.y + dy)) o.y += dy;
  }
  addAlert(v) {
    const p = this.player; if (this.clean(p.x, p.y)) return;
    p.alert = Math.min(100, p.alert + v * this.tune.alertGain);
    const s = p.alert >= 100 ? 3 : p.alert >= 66 ? 2 : p.alert >= 33 ? 1 : 0;
    if (s > p.alertStage) { p.alertStage = s; p.packCd = 13; this.say(COPY.events['alert' + s], 'bad'); this.spawnPack(2 + s + zoneAt(Math.floor(p.x), Math.floor(p.y))); }
  }
  spawnPack(n) {
    const p = this.player;
    for (let tries = 0; tries < 40; tries++) {
      const a = this.rand() * 6.283, d = 11 + this.rand() * 4, x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
      const k = idx(Math.floor(x), Math.floor(y)); if (!inMap(Math.floor(x), Math.floor(y)) || !this.reach[k] || this.clean(x, y)) continue;
      const z = zoneAt(Math.floor(x), Math.floor(y));
      for (let i = 0; i < n; i++) this.spawnEnemy(i % 4 === 3 ? 'spitter' : (z >= 2 && i === 0 && n > 6) ? 'brute' : 'runner', x, y, 'hunt');
      return;
    }
  }
  hurtPlayer(d, env) {
    const p = this.player; if (this.cheat.god || p.dead || (!env && p.dash > 0)) return;
    p.hp -= d; p.hurt = 3; if (p.hp > 0) return;
    p.hp = 0; p.dead = 4; this.metrics.deaths++; this.mark('death');
    let any = false; for (const k in p.bag) { this.drops.push({ x: p.x + this.rand() - 0.5, y: p.y + this.rand() - 0.5, i: k, n: p.bag[k], cd: 0, bag: true }); any = true; }
    p.bag = {}; p.ammo = 0; p.filter = 0; p.use = 0; p.reload = 0;
    if (p.raid) { p.raid.died = true; this.endRaid(); }
    this.say(any ? '工偶离线。背包掉在原地，可以回去取。' : this.Y ? COPY.hints.playerRespawn : '工偶离线。', 'bad');
  }
  trackRaid(home, z, dt) {
    const p = this.player;
    if (!home && !p.raid && !this.clean(p.x, p.y)) {
      p.raid = { zone: z, start: this.t, away: 0, value: 0, died: false };
      if (this.metrics.lastReturn !== null) this.metrics.gaps.push(Math.round(this.t - this.metrics.lastReturn));
    } else if (p.raid) { p.raid.zone = Math.max(p.raid.zone, z); if (home) { p.raid.away += dt; if (p.raid.away > 1) this.endRaid(); } else p.raid.away = 0; }
  }
  endRaid() {
    const p = this.player, r = p.raid; p.raid = null; const dur = this.t - r.start; if (dur < 6 && !r.died) return;
    this._lastRaid = { zone: r.zone, dur: Math.round(dur), value: 0, died: r.died, at: Math.round(this.t) };
    this.metrics.raids.push(this._lastRaid); this.metrics.lastReturn = this.t;
  }
  openCrate(c) {
    this.crates = this.crates.filter(o => o !== c); this.stats.crates++; const o = this.stats.opened || (this.stats.opened = [0, 0, 0, 0]); o[c.z]++;
    const tb = this.Z[c.z].loot[c.safe ? 'safe' : 'crate'];
    for (const k in tb) { const [pr, a, b] = tb[k]; if (this.rand() > pr) continue; const n = Math.max(1, Math.round(this.ri(a, b) * this.tune.lootMult)); this.drops.push({ x: c.x + this.rand() - 0.5, y: c.y + this.rand() - 0.5, i: k, n, cd: 0.25 }); }
  }

  // ---------- zones ----------
  startDeploy(z) {
    const Z = this.Z[z], p = this.player; if (--p.bag[Z.kit] <= 0) delete p.bag[Z.kit];
    const b = this.put('relay', Z.pad[0], Z.pad[1], 0);
    this.zones[z].deploy = { t: 0, dur: Z.dur, next: 2, k: 0, id: b.id };
    this._bub = this.bubble();
    this.say(COPY.hints.relayDeploying, 'warn'); this.mark('deploy:' + z);
    // Deploying with the boss alive is allowed but enrages it; killing it first is the safer, slower route.
    const boss = z === 3 && this.enemies.find(e => e.k === 'boss' && e.hp > 0);
    if (boss) { boss.max *= 1.5; boss.hp = boss.max; if (boss.mode === 'sleep') boss.mode = 'hunt'; this.say(COPY.events.bossEnrage, 'bad'); }
    for (const e of this.enemies) if (e.mode === 'sleep' && zoneAt(Math.floor(e.x), Math.floor(e.y)) === z && Math.hypot(e.x - Z.pad[0], e.y - Z.pad[1]) < 16) e.mode = 'siege';
  }
  updZones(dt) {
    for (let z = 1; z < 4; z++) {
      const S = this.zones[z], Z = this.Z[z];
      if (S.deploy) {
        const d = S.deploy; d.t += dt; d.next -= dt;
        if (d.next <= 0) {
          d.next = 7.5; d.k++;
          const n = Math.round((3 + d.k + z) * (0.6 + 0.4 * this.tune.waveStrength));
          for (let tries = 0; tries < 60; tries++) {
            const a = this.rand() * 6.283, r = 13 + this.rand() * 5, x = Z.pad[0] + Math.cos(a) * r, y = Z.pad[1] + Math.sin(a) * r;
            if (!inMap(Math.floor(x), Math.floor(y)) || !this.reach[idx(Math.floor(x), Math.floor(y))] || zoneAt(Math.floor(x), Math.floor(y)) !== z) continue;
            for (let i = 0; i < n; i++) this.spawnEnemy(i % 5 === 4 ? 'spitter' : (d.k >= 3 && i === 0) ? 'brute' : 'runner', x, y, 'siege');
            break;
          }
        }
        if (d.t >= d.dur) this.claim(z);
        continue;
      }
      if (S.claimed) {
        const relay = this.at(...Z.pad);
        if (relay && this.power.sat > 0.5 && S.stab < 100) { S.stab = Math.min(100, S.stab + dt * 100 / this.tune.stabTime); if (S.stab >= 100) { this.say(COPY.hints.zoneStabilized, 'good'); this.mark('stable:' + z); } }
      } else if ((S.tide -= dt) <= 0) {
        S.tide = 150; if (zoneAt(Math.floor(this.player.x), Math.floor(this.player.y)) !== z) this.populate(z, false); else S.tide = 20;
      }
    }
  }
  claim(z) {
    const S = this.zones[z], Z = this.Z[z]; S.deploy = null; S.claimed = true; S.stab = 0; this._bub = this.bubble();
    if (!this.at(...Z.pad)) this.put('relay', Z.pad[0], Z.pad[1], 0);
    for (const e of this.enemies) if (zoneAt(Math.floor(e.x), Math.floor(e.y)) === z) { e.hp = 0; this.fx.push({ k: 'boom', x: e.x, y: e.y, t: 0.3, c: '#aaffee' }); }
    this.enemies = this.enemies.filter(e => e.hp > 0);
    this.fx.push({ k: 'ring', x: Z.pad[0] + 1, y: Z.pad[1] + 1, t: 1.4, c: '#aaffee' });
    this.say(COPY.hints.zoneClaimed, 'good'); this.mark('claim:' + z);
    if (!this.tech.salvager) { this.tech.salvager = true; this.say(`解锁「${BUILD.salvager.n}」：把它装到${COPY.landmarks.node}上`, 'good'); }
    if (z === 3) { this.won = true; this.mark('win'); this.wave.queue = []; }
    if (this.wave.plan && this.wave.plan.zone === z) this.planWave();
    this._dirty = true;
  }
  relapse(z) {
    const S = this.zones[z]; S.claimed = false; S.stab = 0; S.tide = 30; S.deploy = null; this._bub = this.bubble(); this._dirty = true;
    this.say(COPY.hints.relayLost, 'bad'); this.mark('relapse:' + z);
  }

  // ---------- waves ----------
  frontier() { const r = []; for (let z = 1; z < 4; z++) if (!this.zones[z].claimed && this.Z[z].adj.some(a => this.zones[a].claimed)) r.push(z); return r; }
  waveBudget(n) { return (4 + 2.4 * n) * (1 + this.tune.heatFactor * this.heat / 90) * this.tune.waveStrength; }
  planWave() {
    const f = this.frontier(), n = this.wave.n + 1; if (!f.length) { this.wave.plan = null; return; }
    this.wave.plan = { zone: f[this.ri(0, f.length - 1)] };
    this.sizeWave(n);
  }
  sizeWave(n) {
    const B = this.waveBudget(n), u = {}; let rest = B;
    if (this.Y) { this.wave.plan.units = { runner: Math.round(B) }; return; }
    if (n >= 4) { u.brute = Math.floor(B * 0.3 / 5); rest -= u.brute * 5; }
    if (n >= 2) { u.spitter = Math.floor(B * 0.28 / 2); rest -= u.spitter * 2; }
    u.runner = Math.max(0, Math.round(rest)); this.wave.plan.units = u;
  }
  updWave(dt) {
    const W = this.wave;
    if (W.queue.length && (W.qcd -= dt) <= 0) { W.qcd = 0.3; const q = W.queue.shift(); this.spawnEnemy(q[0], q[1] + this.rand() * 2 - 1, q[2] + this.rand() * 2 - 1, 'wave'); }
    if (this.cheat.noWaves || this.won || !W.plan) return;
    if (this.grace) { if (this.obj < 5 && this.t < 900) return; this.grace = false; W.next = 90; }
    W.next -= dt; if (W.next <= 0) this.fireWave();
    else if (Math.floor(this.t * 60) % 120 === 0) this.sizeWave(W.n + 1);
  }
  fireWave() {
    const W = this.wave; if (!W.plan) this.planWave(); if (!W.plan) return;
    W.n++; this.sizeWave(W.n); W.next = this.tune.waveInterval;
    const nests = this.Z[W.plan.zone].nests, u = W.plan.units, L = [];
    for (const k in u) for (let i = 0; i < u[k]; i++) { const ns = nests[i % nests.length]; L.push([k, ns[0], ns[1]]); }
    for (let i = L.length - 1; i > 0; i--) { const j = this.ri(0, i); [L[i], L[j]] = [L[j], L[i]]; }
    W.queue.push(...L); this.say('第 ' + W.n + ' 波来袭：' + this.Z[W.plan.zone].n + ' 方向。' + (u.runner ? COPY.hints.runnerIncoming : ''), 'bad'); this.mark('wave:' + W.n);
    this.planWave();
  }

  // ---------- enemies ----------
  spawnEnemy(k, x, y, mode) {
    if (this.Y && k !== 'boss') k = 'runner'; // the sample ships one enemy type
    if (this.enemies.length >= MAX_ENEMIES) return null;
    if (this.isRock(Math.floor(x), Math.floor(y))) { x = Math.floor(x) + 0.5; y = Math.floor(y) + 0.5; let f = false; for (let r = 1; r < 5 && !f; r++) for (let a = 0; a < 8 && !f; a++) { const nx = x + Math.round(Math.cos(a * 0.785)) * r, ny = y + Math.round(Math.sin(a * 0.785)) * r; if (!this.isRock(Math.floor(nx), Math.floor(ny))) { x = nx; y = ny; f = true; } } if (!f) return null; }
    const hp = ENEMY[k].hp * this.tune.enemyHp, e = { id: this.nextId++, k, x, y, hp, max: hp, mode, cd: this.rand(), tg: 0, scan: 0, s1: 3, s2: 8, hx: x, hy: y };
    this.enemies.push(e); return e;
  }
  hurtEnemy(e, dmg, pierce) {
    if (e.hp <= 0) return;
    const ar = Math.max(0, ENEMY[e.k].armor - pierce), d = Math.max(dmg * 0.25, dmg - ar);
    e.hp -= d; e.hit = 0.08; if (e.mode === 'sleep') e.mode = 'hunt';
    if (e.hp <= 0) { this.stats.kills++; this.fx.push({ k: 'boom', x: e.x, y: e.y, t: 0.25, c: ENEMY[e.k].c }); if (e.k === 'brute' && this.rand() < 0.5) this.drops.push({ x: e.x, y: e.y, i: 'data', n: 1, cd: 0 }); if (e.k === 'boss') { this.say(COPY.events.bossDown, 'good'); this.mark('boss'); for (const k of LOOT_ITEMS) this.drops.push({ x: e.x + this.rand() * 2 - 1, y: e.y + this.rand() * 2 - 1, i: k, n: 5, cd: 0 }); } }
  }
  hurtBuilding(b, d) {
    if (b.type === 'hq' && this.cheat.god) return;
    b.hp -= d; b.hitT = this.t; if (b.hp > 0 || !this.buildings.has(b.id)) return;
    this.del(b); this.stats.lostBuildings++; const [x, y] = this.mid(b); this.fx.push({ k: 'boom', x, y, t: 0.4, c: '#ffaa55' });
    if (b.type === 'hq') { this.lost = true; this.mark('lost'); this.say('维修站被拆毁', 'bad'); return; }
    if (b.type === 'relay') {
      const z = b.zone; if (this.zones[z].deploy) { this.zones[z].deploy = null; this._bub = null; this.say(COPY.hints.relayLost, 'bad'); this.mark('deployFail:' + z); } else this.relapse(z);
      return;
    }
    this.ghosts.push({ type: b.type, x: b.x, y: b.y, dir: b.dir, recipe: b.recipe, filter: b.filter, keep: b.keep }); if (this.ghosts.length > 200) this.ghosts.shift();
  }
  // Bucketed Dijkstra. Buildings are passable at extra cost because enemies chew through them.
  field(name, sources, maxD = 4000) {
    const F = this._f || (this._f = {}); const N = MAP_W * MAP_H, f = F[name] || (F[name] = { d: new Int32Array(N), at: -1 });
    f.at = this.t; const dist = f.d.fill(INF); let bk = [[], [], [], [], [], [], [], []], left = 0;
    for (const s of sources) if (dist[s] !== 0) { dist[s] = 0; bk[0].push(s); left++; }
    for (let c = 0; left > 0 && c < maxD; c++) {
      const L = bk[c & 7];
      for (let i = 0; i < L.length; i++) {
        const k = L[i]; left--; if (dist[k] !== c) continue;
        const x = k % MAP_W, y = (k / MAP_W) | 0;
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d], ny = y + DY[d]; if (!inMap(nx, ny)) continue;
          const nk = k + DX[d] + DY[d] * MAP_W; if (this.rock[nk]) continue;
          const nc = c + (this.grid[nk] ? 6 : 1); if (nc < dist[nk]) { dist[nk] = nc; bk[nc & 7].push(nk); left++; }
        }
      }
      bk[c & 7] = [];
    }
    return f;
  }
  cellsOf(pred) {
    const r = []; for (const b of this.buildings.values()) { if (!pred(b)) continue; const s = BUILD[b.type].size; for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) r.push(idx(b.x + i, b.y + j)); }
    return r;
  }
  updFields() {
    const F = this._f || {}, t = this.t, stale = (n, m) => !F[n] || t - F[n].at > m;
    let needP = false, needW = false; for (const e of this.enemies) { if (e.mode === 'hunt') needP = true; else if (e.mode !== 'sleep') { needW = true; needP = true; } }
    if (needP && !this.player.dead && stale('P', 0.35)) this.field('P', [idx(Math.floor(this.player.x), Math.floor(this.player.y))], 90);
    if (needW && ((this._dirty && stale('B', 0.6)) || stale('B', 5))) {
      this._dirty = false; const all = this.cellsOf(() => true), L = this.cellsOf(b => isLogi(b) || b.type === 'unloader' || b.type === 'drone'), T = this.cellsOf(b => b.type === 'gun' || b.type === 'arc');
      this.field('B', all); this.field('L', L.length ? L : all); this.field('T', T.length ? T : all);
      const dep = this.zones.find(z => z.deploy); if (dep) this.field('S', this.cellsOf(b => b.id === dep.deploy.id));
    }
  }
  steer(e, name, dt, spd) {
    const f = this._f && this._f[name]; if (!f) return;
    const x = Math.floor(e.x), y = Math.floor(e.y), here = f.d[idx(x, y)]; let best = here, bx = 0, by = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      if (!i && !j) continue; const nx = x + i, ny = y + j; if (this.isRock(nx, ny)) continue;
      if (i && j && (this.isRock(x + i, y) || this.isRock(x, y + j) || this.grid[idx(nx, ny)] || this.grid[idx(x + i, y)] || this.grid[idx(x, y + j)])) continue;
      const v = f.d[idx(nx, ny)] + (i && j ? 0.4 : 0); if (v < best) { best = v; bx = i; by = j; }
    }
    if (!bx && !by) return;
    const blk = this.at(x + bx, y + by);
    if (blk) { e.tg = blk.id; const [cx, cy] = [x + bx + 0.5, y + by + 0.5]; if (Math.max(Math.abs(cx - e.x), Math.abs(cy - e.y)) <= 0.95) return; }
    const tx = x + bx + 0.5 - e.x, ty = y + by + 0.5 - e.y, l = Math.hypot(tx, ty) || 1;
    this.moveBody(e, tx / l * spd * dt, ty / l * spd * dt, 0.2);
  }
  findTarget(e, R, pred) {
    const r = Math.ceil(R) + 1, x0 = Math.floor(e.x), y0 = Math.floor(e.y); let best = null, bd = R;
    for (let y = y0 - r; y <= y0 + r; y++) for (let x = x0 - r; x <= x0 + r; x++) {
      if (!inMap(x, y)) continue; const id = this.grid[idx(x, y)]; if (!id) continue; const b = this.buildings.get(id); if (!pred(b)) continue;
      const d = Math.hypot(Math.max(0, Math.abs(x + 0.5 - e.x) - 0.5), Math.max(0, Math.abs(y + 0.5 - e.y) - 0.5)); if (d < bd) { bd = d; best = b; }
    }
    return best;
  }
  distB(e, b) { const s = BUILD[b.type].size; return Math.hypot(Math.max(0, b.x - e.x, e.x - b.x - s), Math.max(0, b.y - e.y, e.y - b.y - s)); }
  shoot(e, x, y, dmg, spd = 9) { const a = Math.atan2(y - e.y, x - e.x); this.bullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, t: 1.6, dmg, foe: true, tg: e.tg }); }
  updEnemies(dt) {
    this.updFields();
    const p = this.player, E = this.enemies;
    for (let i = 0; i < E.length; i++) {
      const e = E[i]; if (e.hp <= 0) continue; const D = ENEMY[e.k]; e.cd -= dt; e.scan -= dt; if (e.hit > 0) e.hit -= dt;
      const pd = p.dead ? 1e9 : Math.hypot(p.x - e.x, p.y - e.y);
      if (e.mode === 'sleep') { if (pd < (e.k === 'boss' ? 9 : 5.2) && !this.cheat.freeze) e.mode = 'hunt'; else if (e.k === 'boss') e.hp = Math.min(e.max, e.hp + 30 * dt); continue; }
      if (this.cheat.freeze) continue;
      const spd = D.spd * this.tune.enemySpeed, ez = zoneAt(Math.floor(e.x), Math.floor(e.y));
      if (e.k === 'boss') { this.updBoss(e, D, dt, pd, spd); continue; }
      if (e.mode === 'siege' && !this._bub) e.mode = this.zones[ez].claimed ? 'wave' : 'hunt';
      if (e.mode === 'hunt' && (p.dead || pd > 26 || (this.clean(p.x, p.y) && !this._bub && pd > 12))) { e.mode = this.zones[ez].claimed ? 'wave' : 'sleep'; continue; }
      const chase = e.mode === 'hunt' || (e.k !== 'brute' && pd < 4.2);
      if (chase) {
        if (pd <= D.range + 0.35) { if (e.cd <= 0) { e.cd = D.cd; if (e.k === 'spitter') { e.tg = 0; this.shoot(e, p.x, p.y, D.dmg); } else this.hurtPlayer(D.dmg); } }
        else {
          this.steer(e, 'P', dt, spd);
          const b = e.tg && this.buildings.get(e.tg); if (b && e.cd <= 0 && this.distB(e, b) <= 1) { e.cd = D.cd; this.hurtBuilding(b, D.dmg); if (!this.buildings.has(b.id)) e.tg = 0; }
        }
      } else {
        const siege = e.mode === 'siege';
        if (e.scan <= 0) {
          e.scan = 0.3; const cur = this.buildings.get(e.tg);
          if (!cur || this.distB(e, cur) > D.range + 0.3) {
            const pred = siege ? (b => b.type === 'relay' || e.k === 'spitter') : e.k === 'runner' ? (b => isLogi(b) || b.type === 'hq') : e.k === 'brute' ? (b => b.type === 'gun' || b.type === 'arc' || b.type === 'hq') : () => true;
            const n = this.findTarget(e, D.range, pred); e.tg = n ? n.id : 0;
          }
        }
        const b = e.tg && this.buildings.get(e.tg);
        if (b && this.distB(e, b) <= D.range + 0.1) { if (e.cd <= 0) { e.cd = D.cd; if (e.k === 'spitter') { const [x, y] = this.mid(b); this.shoot(e, x, y, D.dmg); } else this.hurtBuilding(b, D.dmg); } }
        else this.steer(e, siege ? 'S' : e.k === 'runner' ? 'L' : e.k === 'brute' ? 'T' : 'B', dt, spd);
      }
      // soft separation
      for (let j = i + 1; j < E.length; j++) {
        const o = E[j], dx = o.x - e.x, dy = o.y - e.y; if (dx > 1 || dx < -1 || dy > 1 || dy < -1 || o.mode === 'sleep') continue;
        const m = (D.r + ENEMY[o.k].r) * 0.9, d = Math.hypot(dx, dy) || 0.01; if (d >= m) continue;
        const s = (m - d) * 0.25, ux = d > 0.02 ? dx / d : 0.7, uy = d > 0.02 ? dy / d : 0.7; this.moveBody(e, -ux * s, -uy * s, 0.2); this.moveBody(o, ux * s, uy * s, 0.2);
      }
    }
    if (E.some(e => e.hp <= 0)) this.enemies = E.filter(e => e.hp > 0);
  }
  updBoss(e, D, dt, pd, spd) {
    const p = this.player, dep = this.zones[3].deploy;
    if (!dep && (p.dead || pd > 24)) { e.mode = 'sleep'; e.x = e.hx; e.y = e.hy; return; }
    e.s1 -= dt; e.s2 -= dt;
    if (e.s1 <= 0) { e.s1 = 2.6; const n = 14, o = this.rand(); e.tg = 0; for (let i = 0; i < n; i++) { const a = (i + o) * 6.283 / n; this.shoot(e, e.x + Math.cos(a), e.y + Math.sin(a), 13, 6.5); } }
    if (e.s2 <= 0) { e.s2 = 9; for (let i = 0; i < 4; i++) this.spawnEnemy('runner', e.x + this.rand() - 0.5, e.y + this.rand() - 0.5, dep ? 'siege' : 'hunt'); }
    const relay = dep && this.buildings.get(dep.id);
    if (relay && pd > 7) { if (this.distB(e, relay) <= D.range) { if (e.cd <= 0) { e.cd = D.cd; this.hurtBuilding(relay, D.dmg); } } else this.steer(e, 'S', dt, spd); return; }
    if (pd <= D.range + 0.4) { if (e.cd <= 0) { e.cd = D.cd; this.hurtPlayer(D.dmg); } } else this.steer(e, 'P', dt, spd);
  }
  updBullets(dt) {
    const p = this.player;
    for (const b of this.bullets) {
      b.t -= dt; b.x += b.vx * dt; b.y += b.vy * dt; const tx = Math.floor(b.x), ty = Math.floor(b.y);
      if (this.isRock(tx, ty)) { b.t = 0; continue; }
      if (b.foe) {
        if (!p.dead && Math.hypot(p.x - b.x, p.y - b.y) < 0.45) { this.hurtPlayer(b.dmg); b.t = 0; continue; }
        const t = this.at(tx, ty); if (t && (t.id === b.tg || !isLogi(t))) { this.hurtBuilding(t, b.dmg); b.t = 0; }
      } else for (const e of this.enemies) if (e.hp > 0 && Math.hypot(e.x - b.x, e.y - b.y) < ENEMY[e.k].r + 0.18) { this.hurtEnemy(e, b.dmg, b.ap); b.t = 0; break; }
    }
    if (this.bullets.length) this.bullets = this.bullets.filter(b => b.t > 0);
  }

  // ---------- diagnostics ----------
  bottlenecks() {
    const out = [], miss = {}, full = {};
    if (this.power.demand > this.power.supply + 0.5) out.push(['电力不足', Math.round(this.power.sat * 100) + '% 供给', 3]);
    for (const b of this.buildings.values()) {
      if (b.type === 'gun' && b.st === 'noin') miss[BUILD.gun.n + '缺弹'] = (miss[BUILD.gun.n + '缺弹'] || 0) + 1;
      else if ((b.type === 'assembler' || b.type === 'generator') && b.st === 'noin' && b.miss) miss[BUILD[b.type].n + ' 缺 ' + ITEMS[b.miss].n] = (miss[BUILD[b.type].n + ' 缺 ' + ITEMS[b.miss].n] || 0) + 1;
      else if (b.type === 'unloader' && b.st === 'noin') miss['维修站库存耗尽：' + ITEMS[b.miss].n] = 1;
      else if (b.type === 'unloader' && b.st === 'keep') miss['库存降到保留线：' + ITEMS[b.filter].n] = 1;
      else if (['miner', 'smelter', 'salvager'].includes(b.type) && b.st === 'full') full[BUILD[b.type].n + ' 出口堵塞'] = (full[BUILD[b.type].n + ' 出口堵塞'] || 0) + 1;
    }
    for (const k in miss) out.push([k, '×' + miss[k], 2]); for (const k in full) out.push([k, '×' + full[k], 1]);
    if (this.ghosts.length) out.push(['有建筑待重建', '×' + this.ghosts.length + '，按 B', 1]);
    return out.sort((a, b) => b[2] - a[2]).slice(0, 4);
  }

  // ---------- save / load ----------
  serialize() {
    const o = {}; const skip = new Set(['rock', 'ore', 'grid', 'reach', 'poi', 'buildings', 'fx', 'in', 'Y', 'Z', 'N']);
    for (const k in this) if (!skip.has(k) && k[0] !== '_') o[k] = this[k];
    o.b = [...this.buildings.values()]; o.v = 2;
    return JSON.stringify(o, (k, v) => (k[0] === '_' ? undefined : v));
  }
  static load(json) {
    const o = JSON.parse(json); if (o.v !== 1 && o.v !== 2) throw new Error('存档版本不符');
    if (o.v === 1 && 'grace' in o && o.obj > 5) o.obj = Math.max(6, o.obj - 2); // that build had two extra objectives at positions 6 and 7
    const s = new Sim(o.seed, o.layout); s.grid.fill(0); s.buildings.clear();
    for (const k in o) if (k !== 'b' && k !== 'v') s[k] = o[k];
    for (const b of o.b) { s.buildings.set(b.id, b); const n = BUILD[b.type].size; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) s.grid[idx(b.x + i, b.y + j)] = b.id; }
    for (const k in TUNE_DEF) if (!(k in s.tune)) s.tune[k] = TUNE_DEF[k][0];
    s.fx = []; s._dirty = true; s._bub = s.bubble(); return s;
  }
}
