// Headless simulation. No DOM access, fixed timestep, seeded RNG, JSON-serializable state.
// All player actions go through input (this.in) or cmd* methods, so the same class can later run on an
// authoritative multiplayer server. this.player and this.in belong to the acting player, see as(); outside
// of it that is the first one. The construction drones still follow the first player only.
import { DEV } from './flags.js';
import { MAP_W, MAP_H, DX, DY, ITEMS, LOOT_ITEMS, RECIPES, BUILD, TECH, UPGRADES, ENEMY, ZONES, NODES, ORE_ITEM, PATCHES, GATES, TUNE_DEF, OBJECTIVES, YARD, SCENERY, SQUAD, RETUNED, ARMS, GAIT, DETOUR } from './data.js';
import { COPY } from './copy.js';
import { crewMethods } from './crew.js';
import { helperMethods, newHelper } from './helper.js';
import { entryMethods, TRUCK } from './entry.js';
import { sightMethods, isTurret, packKnown, unpackKnown } from './sight.js';

export const DT = 1 / 60;
const GAP = 0.4;            // minimum spacing between items on a belt tile
const INF = 1e9;
const STOCK_CAP = 2000;
const MAX_ENEMIES = 180;    // for one player, more with the size of the shift
const FOE_R = 0.2;          // half width of a hostile machine against rock and buildings
const GOALS = 24;           // flow fields to single points kept at a time, see goalField
const WRECK = 2;            // seconds after a blow against a building during which a machine counts as tearing it down
const SMELTS = ['iron', 'copper', 'alloy'];
const idx = (x, y) => y * MAP_W + x;
const inMap = (x, y) => x >= 0 && y >= 0 && x < MAP_W && y < MAP_H;
const isBelt = b => b.type === 'belt' || b.type === 'fastbelt';
const isLogi = b => !!BUILD[b.type].logi;
export const REACH = 3.5;    // how far the player can handle goods on belts and in machines
const CRAFTERS = ['smelter', 'assembler', 'generator'];

export function zoneAt(x, y) {
  if (x < 42) return 0;
  if (x >= 85) return 3;
  return y < 36 ? 1 : 2;
}

const newNest = (claimed, delay = 0) => ({ state: claimed ? 'thawed' : 'sealed', hp: 300, left: claimed ? 120 : 0, delay });

const newRig = (x, y) => ({
  x, y, hp: 100, dead: 0, ang: 0, air: TUNE_DEF.filterTank[0], alert: 0, alertStage: 0, packCd: 0,
  mag: ARMS.pistol, reload: 0, cd: 0, dash: 0, dashCd: 0, dvx: 0, dvy: 0, vx: 0, vy: 0, use: 0, useKey: null,
  ammo: 0, filter: 0, bag: {}, hand: {}, supCd: 0, raid: null, hurt: 0, airRef: TUNE_DEF.filterTank[0], airStage: 0,
  shotT: -99, hitT: -99, hitA: 0, guard: 0, saved: false, fill: 0, enter: null,
});
const newInput = () => ({ mx: 0, my: 0, ax: 1, ay: 0, fire: false, use: false });

export class Sim {
  // layout 'yard' is the compact sample map: same rules, but the first relay stands right behind the gate.
  // squad: size of the shift, 1 to 4. It sets the difficulty; the number of rigs on the map is players.length.
  constructor(seed = 1337, layout = '', squad = 1) {
    this.layout = layout;
    this.rules = 44; // version of the defaults in tune, see RETUNED
    this.squad = this.squadNext = squad;
    this.Y = layout === 'yard' ? YARD : null;
    this.Z = this.Y ? ZONES.map((z, i) => ({ ...z, ...this.Y.zones[i] })) : ZONES;
    this.N = this.Y ? NODES.map((n, i) => ({ ...n, ...this.Y.nodes[i] })) : NODES;
    this.seed = seed >>> 0;
    this.rs = this.seed;
    this.t = 0;
    this.truck = null;   // engineering truck parked at the station, see entry.js
    this.shutAt = 0;     // when the station door falls shut again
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
    this.plans = [];     // construction queue, see crew.js
    this.crew = [];      // drones that carry it out
    this.fx = [];
    this.events = [];
    this.evN = 0;
    this.power = { supply: 0, demand: 0, sat: 1 };
    this.lamps = 0;      // station lamps, 0..1, see sight.js
    this.known = new Uint8Array(MAP_W * MAP_H); // tiles that have been seen
    this.heat = 0;
    this.obj = 0;
    this.won = false;
    this.lost = false;
    this.guided = false; // fresh start: the UI reveals buildings and explains them stage by stage
    this.cues = [];      // [name, x, y] for the sound layer, emptied by the interface; never saved
    this.fed = {};       // goods put on belts by hand that have not reached the station yet
    this.learn = {};     // tutorial flags: bag opened, first plates picked up
    this.grace = false; // fresh start: hold the wave timer until the defence objective is done
    this.zones = this.Z.map(z => ({ claimed: !!z.claimed, stab: z.claimed ? 100 : 0, deploy: null, tide: 150 }));
    for (const z of [1,2]) this.zones[z].nest = newNest(false);
    this.lastUnload = {};
    this.wave = { n: 0, next: 240, plan: null, queue: [], qcd: 0 };
    this.stats = { auto: {}, manual: {}, kills: 0, built: 0, lostBuildings: 0, crates: 0 };
    this.ringIn = Array.from({ length: 60 }, () => ({}));
    this.ringOut = Array.from({ length: 60 }, () => ({}));
    this.beginRecord('plain');
    this.lastInput = 0;
    this.players = [newRig(19.5, 38)]; this.players[0].filter = 3; this.stock.filter -= 3; // the shift starts with fresh spares in the rig
    this.inputs = [newInput()];
    this.helper = newHelper(); // escort lamp, see helper.js
    this.owe = 0;        // fraction of a machine left over from the last group, see thin
    this._dirty = true;
    this.genMap();
    for (let z = 1; z <= 3; z++) this.populate(z, true);
    if (!this.Y) this.parkTrams();
    // Keep the seed's loot and guard counts. Move initial ambushes out of doorways
    // without consuming random numbers or changing the terrain of old saves.
    for (const e of this.enemies) {
      const z = this.zoneOf(e.x,e.y);
      if (this.awayFromGate(e.x,e.y,8)) continue;
      relocate: for (let r=1;r<=14;r++) for (const d of [0,2,1,3]) {
        const x=e.x+DX[d]*r, y=e.y+DY[d]*r;
        if (this.zoneOf(x,y)!==z || !this.awayFromGate(x,y,8) || this.foeHit(x,y) || !this.reach[idx(Math.floor(x),Math.floor(y))]) continue;
        Object.assign(e,{x,y,hx:x,hy:y,lastX:x,lastY:y}); break relocate;
      }
    }
    this.prebuild();
    this.planWave();
  }

  // ---------- players ----------
  get player() { return this.players[this._who || 0]; }
  set player(p) { this.players[this._who || 0] = p; }
  get in() { return this.inputs[this._who || 0]; }
  set in(v) { this.inputs[this._who || 0] = v; }
  // Runs something on behalf of player i: input, cmd* methods and everything that reads this.player.
  as(i, f) { const w = this._who; this._who = i; try { return f(); } finally { this._who = w; } }
  join() { this.players.push(newRig(19.5 + this.players.length, 38)); this.inputs.push(newInput()); return this.players.length - 1; }
  // The player a machine at this point is after: the nearest one still standing.
  prey(x, y) { let b = this.players[0], bd = Infinity; for (const p of this.players) { const d = p.dead ? 1e8 : Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; b = p; } } return b; }
  // Size of the shift. A running game changes over with the next raid, before the first one at once.
  cmdSquad(n) { if (!SQUAD[n]) return; this.squadNext = n; if (this.grace || !this.wave.plan || this.won) this.squad = n; }
  lootRoll(n) {
    const value=n*this.tune.lootMult*SQUAD[this.squad].loot, base=Math.floor(value);
    return base+(value>base && this.rand()<value-base?1:0);
  }
  crowd(n) { return Math.round(n * SQUAD[this.squad].foes); }
  // Size of a group after the share of machines that stay away. The remainder carries over, so small groups count as well.
  thin(n) { const v = n * this.tune.foeCount + this.owe, k = Math.floor(v + 1e-9); this.owe = Math.max(0, v - k); return k; }

  // ---------- utility ----------
  zoneOf(x, y) { return zoneAt(Math.floor(x), Math.floor(y)); }
  lightsChanged(on) { this.say(on ? COPY.light.powered : COPY.light.blackout, on ? 'good' : 'bad'); }
  rand() {
    this.rs = (this.rs + 0x6d2b79f5) >>> 0;
    let t = this.rs;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  ri(a, b) { return a + Math.floor(this.rand() * (b - a + 1)); }
  say(msg, kind = 'info') { this.events.push({ i: ++this.evN, t: this.t, msg, kind }); if (this.events.length > 80) this.events.shift(); }
  // Starts the playtest record. Prepared scenarios do not begin at zero, so times count from here; auto is what they already recovered.
  beginRecord(mode) { this.metrics = { mode, start: this.t, auto: this.stats ? this.lootAuto() : 0, raids: [], gaps: [], lastReturn: null, deaths: 0, idle: 0, timeline: [], first: {} }; }
  played() { return Math.round(this.t - (this.metrics.start || 0)); }
  // Share of this record without any input. Prepared scenarios start with minutes on the clock, which do not count.
  idleShare() { const n = this.played(); return n > 0 ? Math.min(1, this.metrics.idle / n) : 0; }
  mark(name) { this.metrics.timeline.push([this.played(), name]); const k = { claim: 'claim', death: 'offline' }[name.split(':')[0]]; if (k) this.first(k); }
  // Saves from before this existed have no record, so nothing is guessed for them.
  first(k) { const f = this.metrics.first; if (f && !(k in f)) f[k] = this.played(); }
  float(x, y, s, c = '#fff') { if (this.fx.length < 260) this.fx.push({ k: 'text', x, y, s, c, t: 1.1 }); }
  cueAt(name, x, y) { if (this.cues.length < 48) this.cues.push([name, x, y]); }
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
    if(!this.Y){
      // Two greenhouse routes, valve niches and the ring around the well.
      for(const r of [[44,55,38,3],[47,43,4,15],[49,41,29,3],[76,43,3,15],[61,38,4,18],[49,64,31,3],[57,44,3,6],[69,46,12,3],[53,60,4,5],[92,25,24,22],[94,17,4,40],[87,53,13,4],[87,17,13,4]])fill(...r,0);
      for(const r of [[51,46,4,1],[57,45,1,3],[60,48,3,1],[68,44,4,1],[71,49,5,1],[100,31,2,2],[108,31,2,2],[100,39,2,2],[108,39,2,2],[104,25,2,5],[104,42,2,5],[94,35,5,2],[111,35,5,2]])fill(...r,1);
      for(const n of this.N)fill(n.x,n.y,2,2,0);
    }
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
  awayFromGate(x,y,r) {
    return GATES.every(([a,b,w,h]) => Math.hypot(x-a-w/2,y-b-h/2)>=r);
  }
  safeSpawn(x, y, kind) {
    const refill = kind === 'refill';
    if (this.players.some(p => Math.hypot(p.x-x,p.y-y) < (kind === 'wave' ? 5 : 14))) return false;
    if (!this.awayFromGate(x,y,refill ? 14 : 8)) return false;
    const sector = this.zones[this.zoneOf(x,y)];
    if (sector.deploy && !sector.deploy.awake) return false;
    if (kind === 'wave') return true; // visible, permanent hatch, preceded by its shutter
    if (refill && this.zones[this.zoneOf(x,y)].claimed) return true;
    return !this.canSee(x,y,.5);
  }
  freeSpot(z, minD, list, refill = false) {
    const [zx, zy, zw, zh] = this.Z[z].rect[0];
    for (let i = 0; i < 60; i++) {
      const x = zx + 2 + Math.floor(this.rand() * (zw - 4)), y = zy + 2 + Math.floor(this.rand() * (zh - 4)), k = idx(x, y);
      if (this.rock[k] || this.ore[k] || !this.reach[k] || this.grid[k]) continue;
      if (refill && !this.safeSpawn(x+.5,y+.5,'refill')) continue;
      if (this.poi.some(p => Math.hypot(p[0] - x, p[1] - y) < 4)) continue;
      if (list && list.some(c => Math.hypot(c.x - x, c.y - y) < minD)) continue;
      return { x: x + 0.5, y: y + 0.5 };
    }
    return null;
  }
  populate(z, first) {
    const Z = this.Z[z];
    let need = Z.crates - this.crates.filter(c => c.z === z).length;
    const warm = this.zones[z].claimed;
    if (!first) need = warm ? Math.min(1, need) : Math.ceil(need * 0.6);
    for (let i = 0; i < need; i++) {
      const s = this.freeSpot(z, 4.5, this.crates, !first); if (!s) continue;
      const safe = !warm && this.rand() < 0.24;
      this.crates.push({ id: this.nextId++, x: s.x, y: s.y, z, safe });
      if (!warm && this.rand() < (safe ? 0.95 : 0.5)) {
        const n = this.crowd(this.ri(1, 2) + (safe ? 1 : 0) + (z === 3 ? 1 : 0));
        const keep = this.thin(n); // the ones left out still draw their numbers, so a seed keeps its layout
        for (let k = 0; k < n; k++) this.spawnEnemy(this.rand() < (z === 1 ? 0.2 : 0.45) ? 'spitter' : 'runner', s.x + this.rand() * 3 - 1.5, s.y + this.rand() * 3 - 1.5, 'sleep', k >= keep, first ? null : 'refill');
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
    if (!this.Y && z===2) {
      const boxes=this.crates.filter(c=>c.z===2);
      for(const c of boxes)c.safe=false;
      for(const [i,[x,y]] of [[58.5,46.5],[55.5,62.5],[76.5,47.5]].entries()){
        const c=boxes[i]||{id:this.nextId++,z};if(!boxes[i])this.crates.push(c);
        Object.assign(c,{x,y,safe:true});
      }
      this.spawnEnemy('runner',77.5,48.5,'sleep');
      for(const x of [68.5,74.5])this.spawnEnemy('spitter',x,56.5,'sleep');
    }
    const [px, py] = Z.pad;
    const guard = z === 1 ? ['brute', 'runner', 'runner', 'runner'] : z === 2 ? ['brute', 'brute', 'spitter', 'spitter', 'runner'] : ['boss', 'spitter', 'spitter'];
    if (this.squad > 1) { const L = guard.filter(k => k !== 'boss'); for (let i = this.crowd(L.length) - L.length; i > 0; i--) guard.push(L[i % L.length]); }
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
    else if (type === 'unloader') { b.one = true; b.filter = null; b.cd = 0; b.keep = null; } // null: default reserve, see keepOf
    else if (type === 'miner') { const o = this.oreUnder(x, y); b.ore = o.type; b.n = o.n; b.prog = 0; b.on = 0; b.cd = 0; }
    else if (type === 'smelter' || type === 'assembler') { b.inv = {}; b.cur = null; b.prog = 0; b.out = null; b.on = 0; b.cd = 0; if (type === 'assembler') b.recipe = null; else b.outs = {}; }
    else if (type === 'generator') { b.coal = 0; b.fuel = 0; }
    else if (type === 'salvager') { b.node = this.N.findIndex(n => n.x === x && n.y === y); b.prog = 0; b.on = 0; b.cd = 0; }
    else if (type === 'gun') { b.nr = 2 * ARMS.box; b.ar = 0; b.cd = 0; b.tg = 0; b.ang = dir * Math.PI / 2; b.scan = 0; }
    else if (type === 'arc') { b.cd = 0; b.tg = 0; }
    else if (type === 'repair') { b.cd = 0; }
    else if (type === 'drone') { b.buf = {}; b.cnt = 0; b.wait = 0; b.dr = [{ s: 0, p: 0, cargo: null }, { s: 0, p: 0, cargo: null }]; }
    if (extra) Object.assign(b, extra);
    this.buildings.set(b.id, b);
    for (let j = 0; j < D.size; j++) for (let i = 0; i < D.size; i++) this.grid[idx(x + i, y + j)] = b.id;
    if (type === 'hq') this.hqId = b.id;
    this._dirty = true; this._wade = null;
    return b;
  }
  del(b) {
    const s = BUILD[b.type].size;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) if (this.grid[idx(b.x + i, b.y + j)] === b.id) this.grid[idx(b.x + i, b.y + j)] = 0;
    this.buildings.delete(b.id);
    this._dirty = true; this._wade = null;
  }
  hq() { return this.buildings.get(this.hqId); }
  oreUnder(x, y) {
    const c = [0, 0, 0, 0];
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) if (inMap(x + i, y + j)) c[this.ore[idx(x + i, y + j)]]++;
    let type = 0, n = 0; for (let k = 1; k < 4; k++) if (c[k] > n) { n = c[k]; type = k; }
    return { type, n };
  }
  // With bag set, the backpack is emptied first and the station pays the rest. Everything the player pays for works that way.
  afford(cost, bag) { if (this.cheat.free) return true; for (const k in cost) if ((this.stock[k] || 0) + (bag ? this.player.bag[k] || 0 : 0) < cost[k]) return false; return true; }
  pay(cost, bag) {
    if (this.cheat.free) return;
    for (const k in cost) {
      let n = cost[k];
      // Loot spent in the field counts as brought back, otherwise the first raid could never be completed that way.
      if (bag) while (n > 0 && this.player.bag[k] > 0) { const h = this.takeBag(k); n--; if (!h && ITEMS[k].loot) this.stats.manual[k] = (this.stats.manual[k] || 0) + 1; }
      this.stock[k] = (this.stock[k] || 0) - n;
    }
  }
  // How a cost splits between backpack and stock: [item, needed, in backpack, in stock, paid from backpack].
  split(cost) { return Object.keys(cost).map(k => { const b = this.player.bag[k] || 0; return [k, cost[k], b, Math.floor(this.stock[k] || 0), Math.min(b, cost[k])]; }); }
  // The backpack remembers how many units were taken by hand; those are not banked automatically. Returns true if a hand-taken unit left.
  addBag(k, hand) { const p = this.player; p.bag[k] = (p.bag[k] || 0) + 1; if (hand) p.hand[k] = (p.hand[k] || 0) + 1; }
  takeBag(k, handFirst) {
    const p = this.player, h = p.hand[k] || 0, hand = h > 0 && (handFirst || h >= p.bag[k]);
    if (--p.bag[k] <= 0) delete p.bag[k]; if (hand && --p.hand[k] <= 0) delete p.hand[k]; return hand;
  }
  fits(k) { return this.bagW() + ITEMS[k].w <= this.bagCap(); }
  refund(cost) { if (this.cheat.free) return; for (const k in cost) this.stock[k] = Math.min(STOCK_CAP, (this.stock[k] || 0) + cost[k]); }

  // Returns null if placement is legal, otherwise a reason string.
  whyNot(type, x, y, ignoreCost, auto) {
    const D = BUILD[type];
    if (!D || D.hidden) return '不可建造';
    if (!this.hasTech(D.tech)) return '尚未解锁';
    // Frozen land comes first: any other reason would tell what stands on ground nobody has seen.
    if (!this.cheat.anywhere) for (let j = 0; j < D.size; j++) for (let i = 0; i < D.size; i++) if (!this.clean(x + i, y + j)) return COPY.hints.buildBlocked;
    let node = null;
    for (const n of this.N) if (x < n.x + 2 && x + D.size > n.x && y < n.y + 2 && y + D.size > n.y) node = n;
    if (type === 'salvager' && !(node && node.x === x && node.y === y)) return `只能装在${COPY.landmarks.node}上`;
    if ([1,2].some(z => {
      const [a,b] = this.Z[z].nests[0];
      return this.zones[z].nest.state!=='razed' && x<a+1 && x+D.size>a-1 && y<b+1 && y+D.size>b-1;
    })) return '请先清除拆除机库';
    if (type !== 'salvager' && node) return `${COPY.landmarks.node}只能装${BUILD.salvager.n}`;
    for (let j = 0; j < D.size; j++) for (let i = 0; i < D.size; i++) {
      const cx = x + i, cy = y + j;
      if (this.isRock(cx, cy)) return '有岩石';
      if (this.truckAt(cx, cy)) return '工程车停在这里';
      const o = this.at(cx, cy);
      // Machines and defences replace logistics under them; only a repair tower leaves whatever stands there alone.
      if (o && !(isLogi(o) && (!D.logi ? !auto : o.type !== type)) && !(isBelt(o) && isBelt({ type }))) return '已有建筑';
      for (let z = 1; z < 4; z++) { const [px, py] = this.Z[z].pad; if (cx >= px && cx < px + 2 && cy >= py && cy < py + 2) return COPY.landmarks.pad; }
      if (this.crates.some(c => Math.floor(c.x) === cx && Math.floor(c.y) === cy)) return '有未搜刮的箱子';
    }
    if (type === 'miner' && !this.oreUnder(x, y).n) return '需要放在矿上';
    if (!ignoreCost && !this.afford(D.cost, !auto)) return '材料不足';
    return null;
  }
  // Logistics that building this here would replace.
  covers(type, x, y) {
    const n = BUILD[type].size, out = new Set();
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = this.at(x + i, y + j); if (o && isLogi(o)) out.add(o); }
    return [...out];
  }
  // A straight row from one cell towards another, spaced by the size of the building: [{ x, y, why }].
  // Cells the materials do not reach are marked as well, so that the preview shows what will really be built.
  planRow(type, x0, y0, x1, y1) {
    const D = BUILD[type], dx = x1 - x0, dy = y1 - y0, wide = Math.abs(dx) >= Math.abs(dy), d = wide ? dx : dy, n = type === 'salvager' ? 0 : Math.floor(Math.abs(d) / D.size), g = Math.sign(d) * D.size, out = [];
    let left = this.canPay(D.cost);
    for (let i = 0; i <= n; i++) { const x = x0 + (wide ? i * g : 0), y = y0 + (wide ? 0 : i * g); let why = this.whyNot(type, x, y, true); if (!why && left-- <= 0) why = '材料不足'; out.push({ x, y, why }); }
    return out;
  }
  // How many times a cost can be paid from backpack and station together.
  canPay(cost) { if (this.cheat.free) return Infinity; let n = Infinity; for (const k in cost) n = Math.min(n, Math.floor(((this.stock[k] || 0) + (this.player.bag[k] || 0)) / cost[k])); return n; }
  bank(o) { for (const k in o) this.stock[k] = Math.min(STOCK_CAP, (this.stock[k] || 0) + o[k]); }
  // auto: placed by a repair tower, which never spends what the player carries.
  cmdBuild(type, x, y, dir = 0, opt, auto) {
    if (this.lost) return '维修站失守了';
    const old = BUILD[type] && BUILD[type].size === 1 ? this.at(x, y) : null;
    if (old && old.type === type && isBelt(old)) { if (old.dir !== dir) { old.dir = dir; this._dirty = true; } return null; }
    const why = this.whyNot(type, x, y, false, auto); if (why) return why;
    this.pay(BUILD[type].cost, !auto); this.raise(type, x, y, dir, opt);
    return null;
  }
  // Puts up a building that has been paid for.
  raise(type, x, y, dir, opt, id) {
    let keep = null;
    // What is replaced is refunded in full, together with the goods on it.
    for (const o of this.covers(type, x, y)) { if (isBelt(o) && isBelt({ type })) keep = o.items; else this.bank(this.contents(o)); this.refund(BUILD[o.type].cost); this.del(o); }
    const b = this.put(type, x, y, dir, id && { id });
    if (keep) b.items = keep;
    if (type === 'unloader') b.one = opt?.one !== false;
    if (opt?.returnOff) b.returnOff = true;
    if (opt) { if (opt.recipe && type === 'assembler') b.recipe = opt.recipe; if (opt.filter && 'filter' in b) b.filter = opt.filter; if (Number.isFinite(opt.keep) && 'keep' in b) b.keep = opt.keep; }
    this.ghosts = this.ghosts.filter(g => !this.overlap(g, b));
    this.stats.built++;
    return b;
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
    const m = this.made(b); for (const k in m) add(k, m[k]);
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
    this.bank(this.contents(b));
    this.del(b);
    return null;
  }
  cmdRotate(id) {
    const b = this.buildings.get(id) || this.plans.find(q => q.id === id); if (!b) return; b.dir = ((b.dir || 0) + 1) % 4;
    if (b.type === 'unloader') (b.opt || b).one = true;
    if (isTurret(b.type)) { b.ang = b.dir * Math.PI / 2; b.tg = 0; this._fansAt = -1; }
  }
  cmdRecipe(id, r) {
    const b = this.buildings.get(id); if (!b || b.type !== 'assembler' || b.recipe === r) return;
    if (r && !this.hasTech(RECIPES[r].tech)) return;
    this.bank(this.contents(b));
    b.recipe = r; b.inv = {}; b.cur = null; b.prog = 0; b.on = 0; b.out = null; b.jam = null;
  }
  cmdFilter(id, f) { const b = this.buildings.get(id); if (b && 'filter' in b) b.filter = f; }
  keepOf(b) { return b.keep !== null && b.keep !== undefined ? b.keep : b.filter === 'iron' || b.filter === 'copper' ? 50 : 0; }
  outlet(x,y) {
    const d = DX.findIndex((dx,i)=>this.at(x-dx,y-DY[i])?.type==='hq');
    return d < 0 ? 0 : d;
  }
  cmdKeep(id, n) { const b = this.buildings.get(id); if (b && b.type === 'unloader') b.keep = n; }
  cmdOverclock(id) {
    const b = this.buildings.get(id);
    if (!b || !this.hasTech('overclock') || b.oc || !['miner', 'smelter', 'assembler', 'salvager'].includes(b.type)) return '无法超频';
    if (!this.afford({ catalyst: 3 }, true)) return `需要 3 份${ITEMS.catalyst.n}`;
    this.pay({ catalyst: 3 }, true); b.oc = true; return null;
  }
  techWhy(k) {
    const T = TECH[k]; if (this.tech[k]) return '已研究'; if (T.auto) return '接管封冬区后解锁';
    for (const r of T.req || []) if (!this.tech[r]) return '需要先研究 ' + TECH[r].n;
    return this.afford(T.cost, true) ? null : '材料不足';
  }
  cmdTech(k) { const w = this.techWhy(k); if (w) return w; this.pay(TECH[k].cost, true); this.tech[k] = true; this.cueAt('research', this.player.x, this.player.y); this.say('研究完成：' + TECH[k].n, 'good'); this.mark('tech:' + k); return null; }
  cmdUpgrade(k) {
    if (this.rifleLocked(k)) return COPY.upgrades.rifle.reqZone1;
    const U = UPGRADES[k], l = this.up[k]; if (U.meta) return COPY.crew.meta; if (l >= U.max) return '已满级'; if (!this.afford(U.cost[l], true)) return '材料不足';
    this.pay(U.cost[l], true); this.up[k]++; this.cueAt('research', this.player.x, this.player.y); if (k === 'armor') this.player.hp += 35; this.say(k==='rifle' && !l ? COPY.hints.weaponUnlocked : U.n + ' 升至 ' + this.up[k] + ' 级', 'good'); return null;
  }
  cmdTakeKit(k) {
    if (!this.nearHq()) return COPY.bag.notNear; if (!(this.stock[k] >= 1)) return '没有库存';
    if (!this.fits(k)) return COPY.bag.full;
    this.stock[k]--; this.addBag(k, !ITEMS[k].kit); return null;
  }
  cmdStoreKit(k) { if (!this.nearHq()) return COPY.bag.notNear; while (this.player.bag[k]) { const hand = this.takeBag(k); this.addStock(k, 1, hand || ITEMS[k].kit ? null : 'manual'); } return null; }
  cmdDrop(k) {
    const p = this.player; if (!p.bag[k] || p.dead) return;
    this.drops.push({ x: p.x, y: p.y, i: k, n: 1, hand: this.takeBag(k) ? 1 : 0, cd: 3 });
  }
  inReach(b) { const p = this.player, s = BUILD[b.type].size; return !p.dead && Math.hypot(Math.max(0, b.x - p.x, p.x - b.x - s), Math.max(0, b.y - p.y, p.y - b.y - s)) <= REACH; }
  // The belt tile itself plus its neighbours in the same line, so that a moving item can still be caught.
  beltRun(b) {
    const out = [b]; let n = b;
    for (let i = 0; i < 2; i++) { n = this.at(n.x + DX[n.dir], n.y + DY[n.dir]); if (!n || !isBelt(n) || out.includes(n)) break; out.push(n); }
    n = b; for (let i = 0; i < 2; i++) { let q = null; for (let k = 0; k < 4 && !q; k++) { const o = this.at(n.x - DX[k], n.y - DY[k]); if (o && isBelt(o) && o.dir === k && !out.includes(o)) q = o; } if (!q) break; out.push(q); n = q; }
    return out;
  }
  // What can be taken from a building by hand: { item: count }.
  goods(b) {
    const o = {}, add = (k, n) => { if (k && n > 0) o[k] = (o[k] || 0) + n; };
    if (isBelt(b)) for (const t of this.beltRun(b)) for (const it of t.items) add(it.i, 1);
    else { if (b.inv) for (const k in b.inv) add(k, b.inv[k]); for (const [k, n] of Object.entries(this.made(b))) add(k, n); if (b.type === 'generator') add('coal', b.coal); }
    return o;
  }
  // Finished products waiting inside a machine.
  made(b) {
    const o = {}; if (b.outs) for (const k in b.outs) if (b.outs[k] > 0) o[k] = b.outs[k];
    if (b.on > 0) { const k = b.type === 'miner' ? ORE_ITEM[b.ore] : b.type === 'salvager' ? this.N[b.node].item : b.out; if (k) o[k] = (o[k] || 0) + b.on; }
    return o;
  }
  // Takes every finished product (or everything on a belt run) that fits. Returns null on success, otherwise a reason.
  cmdGrab(id) {
    const b = this.buildings.get(id); if (!b) return COPY.belt.gone; if (!this.inReach(b)) return COPY.belt.far;
    const o = isBelt(b) ? this.goods(b) : this.made(b); let got = false, why = COPY.machine.none;
    for (const k in o) { const w = this.cmdTake(id, k, o[k]); if (w) why = w; else got = true; }
    return got ? null : why;
  }
  // The nearest machine in reach with something finished in it.
  grabTarget() {
    let best = null, bd = 1e9;
    for (const b of this.buildings.values()) { if (isLogi(b) || !this.inReach(b) || !Object.keys(this.made(b)).length) continue; const [x, y] = this.mid(b), d = Math.hypot(x - this.player.x, y - this.player.y); if (d < bd) { bd = d; best = b; } }
    return best;
  }
  // Moves up to n items by hand. Returns null on success, otherwise a reason.
  cmdTake(id, k, n = 1) {
    const b = this.buildings.get(id); if (!b) return COPY.belt.gone; if (!this.inReach(b)) return COPY.belt.far;
    let got = 0;
    while (got < n) {
      if (!this.goods(b)[k]) break;
      if (!this.fits(k)) { if (!got) return COPY.bag.full; break; }
      if (isBelt(b)) { const t = this.beltRun(b).find(q => q.items.some(i => i.i === k)); t.items.splice(t.items.findIndex(i => i.i === k), 1); }
      else if (b.outs && b.outs[k]) b.outs[k]--;
      else if (b.type !== 'generator' && b.on > 0 && this.made(b)[k]) b.on--;
      else if (b.type === 'generator') b.coal--;
      else b.inv[k]--;
      this.addBag(k, true); got++;
    }
    if (!got) return COPY.belt.gone;
    this.cueAt('pickup', this.player.x, this.player.y); this.float(this.player.x, this.player.y - 0.8, `+${got} ${ITEMS[k].n}`); return null;
  }
  // Puts one backpack item on a belt or into a machine.
  cmdPut(id, k) {
    const b = this.buildings.get(id); if (!b) return COPY.belt.gone; if (!this.inReach(b)) return COPY.belt.far; if (!this.player.bag[k]) return COPY.belt.nothing;
    if (b.type === 'hq') return this.cmdStoreKit(k);
    if (isBelt(b)) {
      const L = b.items, at = [0.5, 0.2, 0, 0.6, 0.1, 0.3, 0.4].find(p => L.every(i => Math.abs(i.p - p) >= GAP - 1e-9));
      if (at === undefined) return COPY.belt.noRoom;
      let i = L.findIndex(q => q.p < at); if (i < 0) i = L.length; L.splice(i, 0, { i: k, p: at, e: b.dir }); this.fed[k] = (this.fed[k] || 0) + 1;
    } else if (![...CRAFTERS, 'gun', 'drone'].includes(b.type) || !this.offer(b, k, -1, -1)) return this.uses(b, k) ? COPY.belt.noRoom : this.locked(b, k) ? COPY.machine.research.replace('{tech}', TECH[this.locked(b, k)].n) : COPY.belt.refuse;
    this.takeBag(k, true); return null;
  }
  // The research a smelter needs before it accepts this material, or null.
  locked(b, k) { if (b.type !== 'smelter' || this.uses(b, k)) return null; const r = SMELTS.find(r => RECIPES[r].in[k]); return r ? RECIPES[r].tech : null; }
  // True if the machine has a slot for the item, full or not.
  uses(b, k) {
    if (b.type === 'smelter') return SMELTS.some(r => RECIPES[r].in[k] && this.hasTech(RECIPES[r].tech));
    if (b.type === 'assembler') return !!b.recipe && !!RECIPES[b.recipe].in[k];
    return b.type === 'generator' ? k === 'coal' : b.type === 'gun' ? k === 'ammo' || k === 'ap' : b.type === 'drone' || isBelt(b);
  }
  cmdDash() {
    const p = this.player; if (p.dead || p.dashCd > 0) return;
    let vx = this.in.mx, vy = this.in.my; if (!vx && !vy) { vx = Math.cos(p.ang); vy = Math.sin(p.ang); }
    const l = Math.hypot(vx, vy) || 1; p.dvx = vx / l; p.dvy = vy / l; p.dash = 0.17; p.dashCd = 1.1; this.cueAt('dash', p.x, p.y);
  }
  rifleLocked(k) { return k === 'rifle' && !this.up.rifle && !this.zones[1].claimed; }
  magSize() { return this.up.rifle ? ARMS.rifle : ARMS.pistol; }
  reserve(p=this.player) { return p.ammo + (p.bag.ammo || 0) * ARMS.box; }
  walkSpeed(load, home=false) {
    return home || !this.tune.sprint ? GAIT.base * (1-GAIT.loadBase*load) : GAIT.walk * (1-GAIT.loadSnow*load);
  }
  cmdReload() { const p = this.player; if (!p.dead && !p.enter && p.reload <= 0 && p.mag < this.magSize() && (this.reserve() || this.cheat.ammo)) { p.reload = ARMS.reload; this.cueAt('reload', p.x, p.y); } }
  cmdRebuild(R = 12, max = 99) {
    const p = this.player; let n = 0;
    for (const g of [...this.ghosts]) {
      if (n >= max) break;
      const s = BUILD[g.type].size / 2;
      if (Math.hypot(g.x + s - p.x, g.y + s - p.y) <= R && (BUILD[g.type].logi || !this.covers(g.type, g.x, g.y).length) && !this.cmdBuild(g.type, g.x, g.y, g.dir, g)) n++;
    }
    return n;
  }

  // ---------- belt routing ----------
  // Dijkstra over (cell, direction). Existing belts may be crossed at a right angle or followed along their own direction.
  // avoid: cells the path must not use, as a set of map indices.
  route(x0, y0, x1, y1, avoid) {
    if (!inMap(x0, y0) || !inMap(x1, y1)) return null;
    if (x0 === x1 && y0 === y1) return [[x0, y0]];
    const sb = this.look(x0, y0), eb = this.look(x1, y1), N = MAP_W * MAP_H;
    const own = (b, s) => b && s && b.id === s.id;
    const block = new Uint8Array(N); // 0 free, 1 blocked, 2 crossable belt
    const legal = (x, y) => {
      const k = idx(x, y); if (block[k]) return block[k] - 1;
      let r = 0; const b = this.look(x, y);
      if (this.isRock(x, y) || this.truckAt(x, y) || (!this.cheat.anywhere && !this.clean(x, y)) || (avoid && avoid.has(k))) r = 1;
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
          if (l === 2 && !(nx === x1 && ny === y1) && this.look(nx, ny).dir === (nd + 2) % 4) continue;
          const nc = c + 2 + (nd !== d ? 1 : 0) + (l >= 2 ? 3 : 0), ns = idx(nx, ny) * 4 + nd;
          if (nc < dist[ns]) { dist[ns] = nc; prev[ns] = s; push(ns, nc); }
        }
      }
    }
    if (goal < 0) return null;
    const out = []; for (let s = goal; s >= 0; s = prev[s]) out.push([(s >> 2) % MAP_W, ((s >> 2) / MAP_W) | 0]);
    return out.reverse();
  }
  // A path through fixed corners in the given order, or null. Corners need free ground; the two ends may lie on belts and
  // machines as in route. No cell is used twice. Repeated points in a row count once.
  routeVia(points) {
    if (!Array.isArray(points) || !points.length || points.some(p => !Array.isArray(p) || !Number.isInteger(p[0]) || !Number.isInteger(p[1]) || !inMap(p[0], p[1]))) return null;
    const P = points.filter((p, i) => !i || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]).map(p => [p[0], p[1]]), n = P.length - 1;
    if (n < 2) return this.route(...P[0], ...P[n]);
    const cells = P.map(p => idx(...p)); if (new Set(cells).size <= n) return null;
    for (let i = 1; i < n; i++) if (this.look(...P[i]) || !this.openCell(...P[i])) return null;
    // Legs laid first may cut off later ones, so a second attempt starts from the other end.
    const forth = Array.from({ length: n }, (_, i) => i);
    for (const order of [forth, [...forth].reverse()]) {
      const legs = [], used = new Set(cells); let whole = true;
      for (const i of order) {
        used.delete(cells[i]); used.delete(cells[i + 1]);
        const leg = this.route(...P[i], ...P[i + 1], used); if (!leg) { whole = false; break; }
        legs[i] = leg; for (const c of leg) used.add(idx(...c));
      }
      if (!whole) continue;
      const out = legs.flatMap((leg, i) => i ? leg.slice(1) : leg); if (new Set(out.map(c => idx(...c))).size === out.length) return out;
    }
    return null;
  }
  // Ground a belt may use, apart from what is built or planned there.
  openCell(x, y) {
    if (this.isRock(x, y) || this.truckAt(x, y) || (!this.cheat.anywhere && !this.clean(x, y))) return false;
    if (this.N.some(n => x >= n.x && y >= n.y && x < n.x + 2 && y < n.y + 2) || this.crates.some(c => Math.floor(c.x) === x && Math.floor(c.y) === y)) return false;
    for (let z = 1; z < 4; z++) { const [px, py] = this.Z[z].pad; if (x >= px && x < px + 2 && y >= py && y < py + 2) return false; }
    return true;
  }
  // Turns a path into build steps, inserting junctions at crossings and a router when branching off a live belt.
  planBelt(path, type, dir0 = 0) {
    if (path.length === 1) { const [x, y] = path[0]; return [{ type, x, y, dir: dir0, why: this.whyPlan(type, x, y) }]; }
    const sb = this.look(...path[0]), eb = this.look(...path[path.length - 1]), steps = [];
    let pd = -1;
    for (let i = 0; i < path.length; i++) {
      const [x, y] = path[i], b = this.look(x, y);
      let d = pd;
      if (i < path.length - 1) for (let k = 0; k < 4; k++) if (x + DX[k] === path[i + 1][0] && y + DY[k] === path[i + 1][1]) d = k;
      const st = { type, x, y, dir: d, why: null };
      if (b && sb && b.id === sb.id) {
        if (!isBelt(b)) { pd = d; continue; }
        if (b.dir !== d) { const f = this.look(b.x + DX[b.dir], b.y + DY[b.dir]); if (f) st.type = 'router'; }
      } else if (b && eb && b.id === eb.id) { pd = d; continue; }
      else if (b && b.type === 'junction') { pd = d; continue; }
      else if (b && isBelt(b) && b.dir !== d && b.dir % 2 === d % 2) { st.why = '反向穿过已有传送带，请改道'; steps.push(st); pd = d; continue; }
      else if (b && isBelt(b) && b.dir % 2 !== d % 2) st.type = 'junction';
      st.why = st.type === type && b && isBelt(b) ? null : this.whyPlan(st.type, x, y);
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
      case 'hq': { const hand = this.fed[item] > 0; if (hand) this.fed[item]--; this.addStock(item, 1, hand ? 'manual' : 'auto'); return true; } // hand-fed goods do not count as automation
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
        if (item === 'ammo' && t.nr <= 40) { t.nr += ARMS.box; return true; }
        if (item === 'ap' && t.ar <= 40) { t.ar += 20; return true; }
        return false;
      case 'drone': if (t.cnt >= 24) return false; t.buf[item] = (t.buf[item] || 0) + 1; t.cnt++; return true;
    }
    return false;
  }
  // True for a splitter or crossing that supplies a smelter or assembler which has another outlet: products put in there
  // would return to the machine, or block the next one on the same supply line.
  feedsBack(b, t) {
    if (!isLogi(t) || isBelt(t) || (b.type !== 'smelter' && b.type !== 'assembler')) return false;
    // Splitters and crossings may be chained, so the belt that feeds them can be several tiles away.
    let fed = false; const todo = [t], seen = new Set(todo);
    while (todo.length && !fed) { const q = todo.pop(); for (let k = 0; k < 4; k++) { const n = this.at(q.x - DX[k], q.y - DY[k]); if (!n || !isLogi(n) || seen.has(n)) continue; if (!isBelt(n)) { seen.add(n); todo.push(n); } else if (n.dir === k) fed = true; } }
    return fed && this.perim(b).some(([x, y, sx, sy]) => { const o = this.at(x, y); return o && o !== t && (o.type === 'hq' || o.type === 'drone' || (isBelt(o) && !(x + DX[o.dir] === sx && y + DY[o.dir] === sy))); });
  }
  dump(b, item) {
    const per = this.perim(b), n = per.length;
    for (let k = 0; k < n; k++) {
      const c = per[((b.dr0 || 0) + k) % n], t = this.at(c[0], c[1]);
      if (t && t !== b && !this.feedsBack(b, t) && this.offer(t, item, c[2], c[3])) { b.dr0 = ((b.dr0 || 0) + k + 1) % n; return true; }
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
    for (let i = 0; i < this.players.length; i++) this.as(i, () => this.updPlayer(dt));
    this.updHelper(dt);
    this.updCrew(dt);
    this.updPower(dt);
    // Settle all inputs before sharing scarce stock. Rotate only after an accepted delivery.
    const groups = new Map();
    for (const b of this.buildings.values()) {
      if (b.type !== 'unloader' || !b.filter) { this.updBuilding(b,dt); continue; }
      if (!groups.has(b.filter)) groups.set(b.filter,[]);
      groups.get(b.filter).push(b);
    }
    for (const [item, machines] of groups) {
      const start = machines.findIndex(b=>b.id===this.lastUnload[item])+1;
      for (let i=0; i<machines.length; i++) this.updBuilding(machines[(start+i)%machines.length],dt);
    }
    this.updZones(dt);
    this.updWave(dt);
    this.updEnemies(dt);
    this.updBullets(dt);
    this.updSight(dt);
    for (const f of this.fx) f.t -= dt;
    if (this.fx.length) this.fx = this.fx.filter(f => f.t > 0);
  }
  everySecond() {
    const i = Math.floor(this.t) % 60; this.ringIn[i] = {}; this.ringOut[i] = {};
    // Emergency fabrication prevents an unrecoverable iron shortage.
    if ((this.stock.iron || 0) < 40) this.stock.iron = (this.stock.iron || 0) + 0.5;
    if (this.t - this.lastInput > 8) this.metrics.idle++;
    if (this.lootAuto() > (this.metrics.auto || 0)) this.first('autoLoot');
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
  // Consumption by machine type: { full, list: [[type, count, now, at full load]] }, largest first. Waiting machines draw a tenth.
  powerUse() {
    const o = {}; let full = 0;
    for (const b of this.buildings.values()) { const w = this.active(b) ? this.drawOf(b) : 0; if (!w || b.type === 'generator') continue; const q = o[b.type] || (o[b.type] = [b.type, 0, 0, 0]); q[1]++; q[2] += b.want ? w : w * 0.1; q[3] += w; full += w; }
    return { full, list: Object.values(o).sort((a, b) => b[2] - a[2] || b[3] - a[3]) };
  }
  updBuilding(b, dt) {
    const D = BUILD[b.type];
    if (!this.active(b)) { b.st = 'inert'; b.want = false; if (b.tg) b.tg = 0; return; }
    if (b.st === 'inert') b.st = 'ok';
    if (b.hp < D.hp) {
      if (this.zones[b.zone].stab >= 100) b.hp = Math.min(D.hp, b.hp + (b.zone === 0 ? 2 : 4) * dt); // everything beyond this trickle is up to the drones and repair towers
    }
    const sat = this.power.sat;
    switch (b.type) {
      case 'belt': case 'fastbelt': {
        const L = b.items; if (!L.length) return;
        const mv = (b.type === 'belt' ? 2 : 4) * this.tune.beltSpeed * dt;
        let lim = 1;
        for (let k = 0; k < L.length; k++) { const it = L[k]; if (it.p < lim) it.p = Math.min(lim, it.p + mv); lim = it.p - GAP; }
        if (L[0].p >= 1) { const t = this.at(b.x + DX[b.dir], b.y + DY[b.dir]); if (!t) return;
          if (this.offer(t, L[0].i, b.x, b.y)) L.shift();
          // Each material has its own slot: a full one does not keep the others on this tile from getting in.
          else if (CRAFTERS.includes(t.type)) for (let k = 1; k < L.length; k++) if (L[k].i !== L[0].i && this.offer(t, L[k].i, b.x, b.y)) { L.splice(k, 1); break; }
        }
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
        if ((b.cd -= dt) > 0) return;
        if (!b.filter) { b.st = 'norecipe'; return; }
        const nearHq = this.perim(b).some(c => { const t = this.at(c[0], c[1]); return t && t.type === 'hq'; });
        if (!nearHq) { b.st = 'nohq'; return; }
        if (!(this.stock[b.filter] >= 1)) { b.st = 'noin'; b.miss = b.filter; return; }
        // The reserve keeps automated consumers from starving construction.
        if (this.stock[b.filter] < this.keepOf(b)+1) { b.st = 'keep'; return; }
        b.st = 'ok';
        const per = this.perim(b);
        for (let k = 0; k < (b.one ? 1 : 4); k++) {
          const c = per[b.one ? b.dir : (b.rr + k) % 4], t = this.at(c[0], c[1]);
          // Skip belts that lead straight back into HQ, otherwise the item would loop forever.
          if (!t || t.type === 'hq' || (isBelt(t) && (this.at(t.x + DX[t.dir], t.y + DY[t.dir]) || {}).type === 'hq')) continue;
          if (this.offer(t, b.filter, c[2], c[3])) { b.cd = .2; this.lastUnload[b.filter] = b.id; b.rr = (b.rr + k + 1) % 4; this.stock[b.filter]--; const r = this.ringOut[Math.floor(this.t) % 60]; r[b.filter] = (r[b.filter] || 0) + 1; break; }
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
      if (b.prog >= 1) { if (smelt) b.outs[r.out[0]] = (b.outs[r.out[0]] || 0) + r.out[1]; else { b.out = r.out[0]; b.on += r.out[1]; } b.cur = null; b.prog = 0; }
    }
    if (!b.cur) {
      b.want = false; b.st = 'noin'; b.miss = null;
      const list = smelt ? SMELTS : b.recipe ? [b.recipe] : [];
      if (!list.length) b.st = 'norecipe';
      for (let i = 0; i < list.length; i++) {
        const li = smelt ? (b.rr + i) % list.length : i, rk = list[li], r = RECIPES[rk];
        if (smelt && !this.hasTech(r.tech)) continue;
        if (this.stocked(r.out[0])) { b.st = 'stocked'; continue; }
        let ok = true; for (const k in r.in) if ((b.inv[k] || 0) < r.in[k]) { ok = false; if (!smelt || Object.keys(r.in).some(i => b.inv[i] > 0)) b.miss = k; }
        if (!ok) continue;
        const cap = ITEMS[r.out[0]].kit ? 1 : 8;
        // Every smelter product has its own slot, so a blocked one does not stop the others.
        if (smelt ? (b.outs[r.out[0]] || 0) >= cap : b.on > 0 && (b.out !== r.out[0] || b.on >= cap)) { b.st = 'full'; continue; }
        for (const k in r.in) b.inv[k] -= r.in[k];
        b.cur = rk; b.want = true; b.st = 'ok'; if (smelt) b.rr = (li + 1) % list.length; break;
      }
    }
    if ((b.cd -= dt) <= 0) {
      b.cd = 0.05;
      if (smelt) { const n = SMELTS.length; for (let i = 0; i < n; i++) { const j = ((b.oi || 0) + i) % n, k = SMELTS[j]; if (b.outs[k] > 0 && this.dump(b, k)) { b.outs[k]--; b.oi = (j + 1) % n; b.cd = 0.08; break; } } }
      else if (b.on > 0 && this.dump(b, b.out)) { b.on--; b.cd = 0.08; }
    }
    if ((b.jt = (b.jt || 0) - dt) <= 0) { b.jt = 0.5; const j = b.st === 'noin' ? this.jamOf(b) : null; b.jam = j && b.jam && b.jam.block === j.block ? { ...j, n: b.jam.n + 1 } : j; }
    if (b.st === 'noin' && (b.ot = (b.ot || 0) - dt) <= 0) b.ot = this.bypass(b) ? 0.12 : 0.2;
  }
  // On a mixed belt the material there is too much of would block the ones the machine waits for. The surplus is handed on
  // to the station, but only if more than one material comes down that line and the outlet really ends at the station:
  // a line of its own simply waits, and on any other outlet the surplus would just cause the next jam. Returns true if one moved.
  bypass(b) {
    if (b.returnOff) return false;
    const per = this.perim(b), wants = k => this.uses(b, k) && (b.inv[k] || 0) < this.slotCap(b, k);
    for (const [x, y, sx, sy] of per) {
      const h = this.waiting(x, y, sx, sy); if (!h || !this.uses(b, h.i) || wants(h.i) || !this.upstream(h.t, wants, h.d)) continue;
      for (const [ox, oy, ix, iy] of per) {
        const o = this.at(ox, oy); if (!o || o === h.t || !this.leadsHome(ox, oy, ix, iy, h.i) || !this.offer(o, h.i, ix, iy)) continue;
        h.take(); if (b.jam) b.jam.n = 0; b.sent = { i: h.i, t: this.t, dx: ox-ix, dy: oy-iy };
        b.returns = (b.returns || []).filter(q => this.t-q.t<60);
        b.returns.push(b.sent);
        return true;
      }
    }
    return false;
  }
  // True if a line ending in this belt carries, or is supplied with, an item that passes the test.
  upstream(b, test, dir = b.dir) {
    const todo = [[b, dir]], seen = new Set();
    const yields = n => Object.keys(this.made(n)).some(test) || (n.type === 'unloader' ? !!n.filter && test(n.filter) && this.stock[n.filter] > this.keepOf(n) : n.type === 'miner' ? test(ORE_ITEM[n.ore]) : n.type === 'salvager' && test(this.N[n.node].item));
    while (todo.length) {
      const [q, d] = todo.pop(), cross = q.type === 'junction', key = q.id * 4 + (cross ? d : 0); if (seen.has(key)) continue; seen.add(key);
      if (cross ? q.q[d].some(i => test(i.i)) : Object.keys(this.contents(q)).some(test)) return true;
      for (let k = 0; k < 4; k++) { // k: the direction in which goods would enter q
        if (cross ? k !== d : isBelt(q) && k === (q.dir + 2) % 4) continue;
        const n = this.at(q.x - DX[k], q.y - DY[k]); if (!n || !this.active(n)) continue;
        if (isBelt(n) ? n.dir === k : isLogi(n)) todo.push([n, k]); else if (!isLogi(n) && yields(n)) return true;
      }
    }
    return false;
  }
  // True if an item entering (x, y) from (sx, sy) can only end up in the station, whichever way routers send it.
  leadsHome(x, y, sx, sy, item) {
    const todo = [[x, y, sx, sy]], seen = new Set(); let home = false;
    while (todo.length) {
      const [cx, cy, fx, fy] = todo.pop(), b = this.at(cx, cy); if (!b) return false;
      if (b.type === 'hq' || b.type === 'drone') { home = true; continue; }
      let d = 0; for (let k = 0; k < 4; k++) if (cx - DX[k] === fx && cy - DY[k] === fy) d = k;
      const key = b.id * 4 + (b.type === 'junction' ? d : 0); if (seen.has(key)) continue; seen.add(key);
      if (isBelt(b)) { if (b.dir === (d + 2) % 4) return false; todo.push([cx + DX[b.dir], cy + DY[b.dir], cx, cy]); }
      else if (b.type === 'junction') todo.push([cx + DX[d], cy + DY[d], cx, cy]);
      else if (isLogi(b)) for (const k of b.type === 'sorter' && item === b.filter ? [d] : b.type === 'sorter' ? [(d + 1) % 4, (d + 3) % 4] : [d, (d + 1) % 4, (d + 3) % 4]) {
        // A splitter skips neighbours that refuse the item, so only further lines and the station matter here.
        const n = this.at(cx + DX[k], cy + DY[k]); if (n && (isBelt(n) ? n.dir !== (k + 2) % 4 : isLogi(n) || n.type === 'hq' || n.type === 'drone')) todo.push([cx + DX[k], cy + DY[k], cx, cy]);
      }
      else return false;
    }
    return home;
  }
  // How many of a material the machine holds.
  slotCap(b, k) { return b.type === 'generator' ? 8 : this.invCap(b.type === 'smelter' ? SMELTS.find(r => RECIPES[r].in[k]) : b.recipe, k); }
  // The item held up on the tile (x, y) in front of a machine cell (sx, sy): { i, t: tile, d: direction, take }, or null.
  // The last tile may be a splitter or a crossing as well as a belt.
  waiting(x, y, sx, sy) {
    const t = this.at(x, y); if (!t || !isLogi(t)) return null;
    let d = 0; for (let k = 0; k < 4; k++) if (x + DX[k] === sx && y + DY[k] === sy) d = k;
    if (isBelt(t)) { const h = t.items[0]; return t.dir === d && h && h.p >= 1 ? { i: h.i, t, d, take: () => t.items.shift() } : null; }
    if (t.type === 'junction') { const h = t.q[d][0]; return h && h.t <= 0 ? { i: h.i, t, d, take: () => t.q[d].shift() } : null; }
    // A sorter only counts for items it would send this way.
    const way = t.type === 'sorter' ? (t.item === t.filter ? d === t.from : d % 2 !== t.from % 2) : d !== (t.from + 2) % 4;
    return t.item && t.cd <= 0 && way ? { i: t.item, t, d, take: () => { t.item = null; } } : null;
  }
  // A waiting machine whose incoming belt is held up by an item it cannot take: { block, need, full }.
  jamOf(b) {
    for (const [x, y, sx, sy] of this.perim(b)) {
      const h = this.waiting(x, y, sx, sy); if (!h) continue;
      const full = this.uses(b, h.i);
      return { block: h.i, need: b.miss, full, n: 0 };
    }
    return null;
  }
  mid(b) { const s = BUILD[b.type].size / 2; return [b.x + s, b.y + s]; }
  nearestFoe(x, y, R, fan) {
    let best = null, bd = R;
    for (const e of this.enemies) { if (e.mode === 'sleep' || e.hp <= 0) continue; const d = Math.hypot(e.x - x, e.y - y) - ENEMY[e.k].r; if (d < bd && (!fan || this.inFan(fan, e.x, e.y, ENEMY[e.k].r))) { bd = d; best = e; } }
    return best;
  }
  // Awake machines inside a fan that are still in one piece.
  foesIn(fan) { return this.enemies.filter(e => e.mode !== 'sleep' && e.hp > 0 && this.inFan(fan, e.x, e.y, ENEMY[e.k].r)); }
  // How much a machine gun wants a target: rounds that suit its armour first, then whatever is tearing down a building.
  worth(e, ap) { const a = ENEMY[e.k].armor; return ((ap ? a > 0 : a < 4.5) ? 2 : 0) + (this.wrecking(e) ? 1 : 0); }
  updGun(b, dt) {
    b.cd -= dt; b.scan -= dt;
    if (b.nr <= 40 || b.ar <= 40) {
      for (const c of this.perim(b)) {
        const t = this.at(c[0], c[1]); if (!t || !t.items) continue;
        const k = t.items.findIndex(it => (it.i === 'ammo' && b.nr <= 40) || (it.i === 'ap' && b.ar <= 40));
        if (k >= 0) { if (t.items[k].i === 'ap') b.ar += 20; else b.nr += ARMS.box; t.items.splice(k, 1); break; }
      }
      const p = b.nr + b.ar <= 0 && this.players.find(q => !q.dead && q.ammo >= ARMS.box * 2 && Math.hypot(b.x + 0.5 - q.x, b.y + 0.5 - q.y) < 2.4);
      if (p) { p.ammo -= ARMS.box; b.nr += ARMS.box; this.float(b.x + 0.5, b.y, '装弹', '#ffd84a'); }
    }
    if (b.nr + b.ar <= 0) { b.st = 'noin'; b.miss = 'ammo'; b.tg = 0; return; }
    b.st = 'ok';
    if (b.cd > 0) return;
    // A turret only sees and hits what stands in its own fan. It stays on a target until that is down, out of the fan or
    // clearly less urgent than another one.
    const fan = this.fanOf(b), held = b.tg && this.enemies.find(q => q.id === b.tg); let e = held && held.hp > 0 && this.inFan(fan, held.x, held.y, ENEMY[held.k].r) ? held : null;
    if (b.scan <= 0 || b.tg && !e) {
      b.scan = 0.15; let top = e ? this.worth(e, b.ar > 0) : -1, bd = -Infinity; // an equal one never replaces the target it has
      for (const q of this.foesIn(fan)) { const w = this.worth(q, b.ar > 0), d = Math.hypot(q.x - fan.x, q.y - fan.y) - ENEMY[q.k].r; if (w > top || w === top && d < bd) { top = w; bd = d; e = q; } }
    }
    b.tg = e ? e.id : 0;
    if (!e) { if (b.scan <= 0.05) b.ang = fan.a; return; }
    b.ang = Math.atan2(e.y - b.y - 0.5, e.x - b.x - 0.5); b.cd = 0.2;
    this.cueAt('turret', b.x, b.y); const ap = b.ar > 0; if (ap) b.ar--; else b.nr--;
    this.fx.push({ k: 'line', x: b.x + 0.5, y: b.y + 0.5, x2: e.x, y2: e.y, c: ap ? '#ff8a3c' : '#ffe27a', t: 0.06 });
    this.hurtEnemy(e, (ap ? 20 : 9) * this.tune.turretDmg, ap ? 12 : 0);
  }
  // The machines one discharge starting at e runs through, in order.
  arcChain(e, foes) {
    const out = [e]; let cur = e;
    while (out.length < 4) { let n = null, bd = 3.5; for (const q of foes) { if (out.includes(q)) continue; const d = Math.hypot(q.x - cur.x, q.y - cur.y); if (d < bd) { bd = d; n = q; } } if (!n) break; out.push(n); cur = n; }
    return out;
  }
  updArc(b, dt, sat) {
    b.cd -= dt * sat; const fan = this.fanOf(b), foes = this.foesIn(fan);
    b.want = foes.length > 0; b.st = sat < 0.3 ? 'nopower' : 'ok';
    if (!foes.length || sat < 0.2) { b.tg = 0; return; }
    if (b.cd > 0) { if (!foes.some(e => e.id === b.tg)) b.tg = 0; return; }
    // Starts where it reaches the most machines, then the most of those tearing down buildings, then close by.
    let hit = null, top = null;
    for (const e of foes) {
      const c = this.arcChain(e, foes), v = [c.length, c.filter(q => this.wrecking(q)).length, -Math.hypot(e.x - fan.x, e.y - fan.y)], i = top ? v.findIndex((k, j) => k !== top[j]) : 0;
      if (!top || i >= 0 && v[i] > top[i]) { top = v; hit = c; }
    }
    b.cd = 0.8; b.tg = hit[0].id; let x = b.x + 0.5, y = b.y + 0.5;
    for (const q of hit) { this.fx.push({ k: 'line', x, y, x2: q.x, y2: q.y, c: '#9fe8ff', t: 0.12, w: 3 }); x = q.x; y = q.y; this.hurtEnemy(q, 34 * this.tune.turretDmg, 99); }
  }
  updRepair(b, dt, sat) {
    const [cx, cy] = this.mid(b), R = BUILD.repair.range; b.want = false;
    for (const t of this.buildings.values()) { if (t.hp >= BUILD[t.type].hp) continue; const [x, y] = this.mid(t); if (Math.hypot(x - cx, y - cy) <= R) { t.hp = Math.min(BUILD[t.type].hp, t.hp + 16 * sat * dt); b.want = true; } }
    b.cd -= dt * sat;
    if (b.cd <= 0) { b.cd = 1; for (const g of this.ghosts) if (Math.hypot(g.x + 0.5 - cx, g.y + 0.5 - cy) <= R) { b.want = true; if (!this.cmdBuild(g.type, g.x, g.y, g.dir, g, true)) { this.float(g.x + 0.5, g.y, '重建', '#8f8'); break; } } }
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
  maxAir() { return this.tune.filterTank + this.up.lung * 25; }
  nearHq() { const p = this.player; return Math.abs(p.x - 16.5) < 4 && Math.abs(p.y - 35.5) < 4; }
  nearDepot() {
    if (this.nearHq()) return true;
    for (const b of this.buildings.values()) if (b.type === 'drone' && this.active(b) && this.power.sat > 0.2 && Math.hypot(b.x + 1 - this.player.x, b.y + 1 - this.player.y) < 3) return true;
    return false;
  }
  useTarget() {
    const p = this.player; let best = null, bd = 1.7;
    for (const c of this.crates) { const d = Math.hypot(c.x - p.x, c.y - p.y); if (d < bd) { bd = d; best = { k: 'crate', o: c, key: 'c' + c.id, time: c.safe ? 3 : 2 }; } }
    if (best) return best;
    for (let z = 1; z < 4; z++) {
      const Z = this.Z[z], S = this.zones[z];
      if (!S.claimed && !S.deploy && Math.hypot(Z.pad[0] + 1 - p.x, Z.pad[1] + 1 - p.y) < 2.8) return { k: 'pad', z, key: 'p' + z, time: 2.4, ok: !!p.bag[Z.kit], kit: Z.kit };
    }
    return null;
  }
  updPlayer(dt) {
    const p = this.player, inp = this.in, C = this.cheat;
    p.hurt = Math.max(0, p.hurt - dt); p.guard = Math.max(0, p.guard - dt);
    if (p.saved) { this.updSaved(p, dt); return; }
    if (p.dead > 0) { p.dead -= dt; p.vx = p.vy = 0; if (p.dead <= 0) { p.dead = 0; p.hp = this.maxHp(); p.air = this.maxAir(); p.alert = 0; p.alertStage = 0; p.mag = this.magSize(); if (this.Y) { p.x = this.Y.spawn[0] - 1.8; p.y = this.Y.spawn[1]; p.ammo = 16 * ARMS.box; p.filter = 3; } else this.comeOut(p); } return; }
    if (p.enter) { this.updEntry(p, dt); return; }
    // Sample yard: a lost claim can be retried on the spot, without a trip to the repair station.
    if (this.Y && !this.zones[1].claimed && !this.zones[1].deploy && !p.bag.relay_kit) p.bag.relay_kit = 1;
    // movement
    let mx = inp.mx, my = inp.my; const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
    const load = Math.min(1, this.bagW() / this.bagCap());
    const home = this.clean(p.x,p.y);
    p.sprinting = !!(this.tune.sprint && !home && inp.sprint && ml && p.dash <= 0);
    let sp = (p.sprinting ? GAIT.run : this.walkSpeed(load,home)) * (C.speed ? 2.5 : 1);
    if (p.dash > 0) { p.dash -= dt; mx = p.dvx; my = p.dvy; sp = 17; }
    p.dashCd -= dt;
    // Short run-up and a slightly shorter stop: about 0.1 s each, so control stays direct.
    if (p.dash > 0) { p.vx = mx * sp; p.vy = my * sp; }
    else { const dx = mx * sp - p.vx, dy = my * sp - p.vy, d = Math.hypot(dx, dy), m = (mx || my ? 56 : 75) * (C.speed ? 2.5 : 1) * dt, k = d > m ? m / d : 1; p.vx += dx * k; p.vy += dy * k; }
    const ox = p.x, oy = p.y; this.moveBody(p, p.vx * dt, p.vy * dt, 0.35);
    if (p.x === ox) p.vx = 0; if (p.y === oy) p.vy = 0;
    if (p.sprinting && (ox !== p.x || oy !== p.y)) this.noise(p.x,p.y,false,GAIT.radius);
    p.ang = Math.atan2(inp.ay, inp.ax);
    // environment
    const tx = Math.floor(p.x), ty = Math.floor(p.y), z = zoneAt(tx, ty), clean = this.clean(p.x, p.y);
    if (clean) {
      // The filter breathes back slowly: the main tank first, then the spares one by one out of the station's stock.
      const full = this.maxAir(), more = p.filter < 3 && this.stock.filter >= 1 && this.nearDepot();
      if (p.air < full) { p.air = Math.min(full, p.air + this.tune.filterFill * dt); p.fill = 0; }
      else if (!more) p.fill = 0; else if ((p.fill += this.tune.filterFill * dt) >= this.tune.filterSpare) { p.fill = 0; p.filter++; this.stock.filter--; this.cueAt('filter', p.x, p.y); }
      if (p.hurt <= 0) p.hp = Math.min(this.maxHp(), p.hp + 7 * dt);
      p.alert = Math.max(0, p.alert - 6 * dt); if (p.alert < 5) p.alertStage = 0;
    } else {
      p.fill = 0; if (!C.air) p.air -= dt * this.Z[z].drain * this.tune.filterDrain;
      if (p.air <= 0) { if (p.filter > 0) { p.filter--; p.air += this.tune.filterSpare; p.swapT = this.t; this.cueAt('filter', p.x, p.y); } else { p.air = 0; this.hurtPlayer(9 * dt, true); if (p.dead) return; } }
      this.addAlert(0.45 * z * dt);
      if (p.alert >= 100 && (p.packCd -= dt) <= 0) { p.packCd = 13; this.spawnPack(3 + z * 2); }
    }
    this.updAir(p, clean);
    this.trackRaid(clean && !this._bub, z, dt);
    // resupply & bank
    if ((p.supCd -= dt) <= 0) {
      p.supCd = 0.12;
      if (p.ammo < 1 && p.bag.ammo) { this.takeBag('ammo', true); p.ammo += ARMS.box; } // the pouch is refilled from the backpack once it is empty
      if (p.filter < 1 && p.bag.filter) { this.takeBag('filter', true); p.filter++; }
      if (this.nearDepot()) {
        if (p.ammo <= (ARMS.reserve-1)*ARMS.box && this.stock.ammo >= 1) { p.ammo += ARMS.box; this.stock.ammo--; }
        for (const k in p.bag) if (!ITEMS[k].kit && p.bag[k] > (p.hand[k] || 0)) { this.takeBag(k); this.addStock(k, 1, 'manual'); if (p.raid === null && this._lastRaid) this._lastRaid.value += ITEMS[k].w; this.float(p.x, p.y - 0.8, '+' + ITEMS[k].n, ITEMS[k].c); break; }
      }
    }
    // pick up drops
    for (const d of this.drops) {
      d.cd -= dt; if (d.cd > 0 || d.n <= 0 || Math.hypot(d.x - p.x, d.y - p.y) > 1.2) continue;
      while (d.n > 0 && this.fits(d.i)) { d.n--; this.addBag(d.i, d.hand > 0 && d.hand-- > 0); this.cueAt('pickup', d.x, d.y); if (d.first) this.learn.picked = true; this.float(d.x, d.y - 0.4, '+' + ITEMS[d.i].n, ITEMS[d.i].c); }
    }
    if (this.drops.length) this.drops = this.drops.filter(d => d.n > 0);
    // interaction (hold)
    const u = inp.use ? this.useTarget() : null;
    if (!u || (u.k === 'pad' && !u.ok)) { p.use = 0; p.useKey = null; }
    else {
      const target=u.k==='crate'?[u.o.x,u.o.y]:this.Z[u.z].pad.map(v=>v+1);
      p.ang=Math.atan2(target[1]-p.y,target[0]-p.x);
      if (p.useKey !== u.key) { p.useKey = u.key; p.use = 0; p.srch = 0; }
      p.use += dt; if (u.k === 'crate' && (p.srch = (p.srch || 0) - dt) <= 0) { p.srch = 0.35; this.noise(u.o.x,u.o.y,false,u.o.safe?10:6); this.cueAt(u.o.safe ? 'searchSafe' : 'search', u.o.x, u.o.y); }
      this.addAlert((u.k === 'crate' && u.o.safe ? 4.5 : 2) * dt);
      if (p.use >= u.time) { p.use = 0; p.useKey = null; if (u.k === 'crate') this.openCrate(u.o); else this.startDeploy(u.z); }
    }
    // weapon
    p.cd -= dt;
    if (p.reload > 0) { p.reload -= dt;
      if (p.reload < 1e-8) {
        p.reload = 0;
        const need = this.magSize()-p.mag;
        while (!C.ammo && p.ammo < need && p.bag.ammo) { this.takeBag('ammo',true); p.ammo += ARMS.box; }
        const n = C.ammo ? need : Math.min(need,p.ammo);
        if (!C.ammo) p.ammo -= n;
        p.mag += n;
      } }
    else if (p.mag <= 0) this.cmdReload();
    const trigger = inp.tap || (inp.fire && (this.up.rifle || !p.held));
    if (!p.use && !p.mag && !p.reload && !this.reserve() && (inp.tap || inp.fire && !p.held) && !(this.t-p.dryT<.25)) {
      p.dryT=this.t;this.cueAt('dry',p.x,p.y);
    }
    p.held = !!inp.fire; inp.tap = false;
    if (!p.use && trigger && p.mag > 0 && p.cd <= 0 && p.reload <= 0) {
      if(!(this.t-p.burstAt<.40)){p.burstAt=this.t;p.bx=p.x;p.by=p.y}
      p.shotT = this.t; p.cd = this.up.rifle ? ARMS.autoGap : ARMS.gap; p.mag--; this.cueAt('shot', p.x, p.y);
      const a = p.ang + (this.rand() - 0.5) * 0.07, lv = this.up.rifle;
      this.bullets.push({ fromRig:true, fired:this.t, x: p.x + Math.cos(a) * 0.5, y: p.y + Math.sin(a) * 0.5, vx: Math.cos(a) * 24, vy: Math.sin(a) * 24, t: 0.5, dmg: ARMS.damage * (1 + 0.4 * lv) * this.tune.playerDmg, ap: lv >= 2 ? 5 : 0, foe: false });
      if (!clean) this.addAlert(0.5);
      this.noise(p.x, p.y, clean && !this._bub);
    }
  }
  // Gunfire carries. Whatever sleeps within earshot comes for the player, and raiders at the base turn round for a moment.
  // The orders (wave / siege / hunt) are separate from a machine's perception.
  noise(x, y, home, radius = this.tune.gunNoise) {
    for (const e of this.enemies) {
      const d = Math.hypot(e.x-x,e.y-y);
      if (e.k === 'boss' && this.zoneOf(x,y)!==3 || d >= radius || (home && d >= 12)) continue;
      if (e.mode === 'sleep' && this.zones[this.zoneOf(e.x,e.y)].deploy?.t<5-1e-8) continue;
      if (e.mode === 'sleep') this.rouse(e);
      else if (e.mode === 'wave' && e.k !== 'brute') { e.lure = 4; e.spot = this.t; }
      if (e.mode === 'hunt' || e.lure > 0) this.remember(e,x,y,false);
    }
  }
  remember(e,x,y,seen) {
    e.lastX=x; e.lastY=y; e.contact=this.t;
    if (seen) {
      if (!e.locked) { this.cueAt('lock',e.x,e.y); e.spot=this.t; e.locked=true; }
      e.phase='stalk';
    } else if (!e.locked) e.phase='investigate';
  }
  rouse(e) {
    if (e.mode === 'sleep') {
      e.spot=this.t; this.cueAt(e.k+'Rouse',e.x,e.y);
      e.holdUntil=this.t+(e.k==='runner'?.25:0);
    }
    e.inspection=0; e.mode='hunt'; this.remember(e,e.x,e.y,false);
  }
  // Straight towards a point, sliding along whatever is in the way.
  approach(e,x,y,step) {
    const dx=x-e.x,dy=y-e.y,d=Math.hypot(dx,dy);
    if(d<.08)return;
    const a=Math.atan2(dy,dx),m=Math.min(step,d); e._want=(e._want||0)+m;
    for(const off of [0,.8,-.8,1.42,-1.42]){
      const ux=Math.cos(a+off),uy=Math.sin(a+off);
      if(!this.foeHit(e.x+ux*.26,e.y+uy*.26)){
        this.moveFoe(e,m*ux,m*uy);return;
      }
    }
  }
  // Walks to a point: straight on while nothing is in between, otherwise along a flow field. Breaks whatever the way leads through.
  chase(e,x,y,step) {
    const f=this.openWay(e.x,e.y,x,y)?null:this.goalField(x,y), here=f?f.d[idx(Math.floor(e.x),Math.floor(e.y))]:0;
    if(!here||here>=INF){this.approach(e,x,y,step);return;}
    const b=this.follow(e,f,step); if(b)this.bite(e,b);
  }
  // A blow against the building right in front.
  bite(e,b) {
    e.tg=b.id; if(e.cd>0)return;
    e.phase='engage'; e.cd=ENEMY[e.k].cd; this.wreck(e,b);
  }
  wreck(e,b) {
    e.bit=this.t; if(e.k==='spitter')this.shoot(e,...this.mid(b),ENEMY.spitter.dmg); else this.hurtBuilding(b,ENEMY[e.k].dmg);
  }
  // True while a machine is tearing down a building.
  wrecking(e) { return this.t-(e.bit??-9)<WRECK; }
  lostContact(e,dt,spd) {
    const age=this.t-(e.contact??this.t), limit=e.locked?7:10;
    e.wind=0; e.tg=0;
    if(age<limit){
      e.phase=e.locked?'stalk':'investigate';
      this.chase(e,e.lastX,e.lastY,spd*dt*.71); return;
    }
    if(e.phase!=='search'){ e.phase='search'; this.cueAt('vent',e.x,e.y); }
    const a=(age-limit)*3.2+e.id;
    if(age<limit+4.5){
      this.approach(e,e.lastX+1.3*Math.cos(a),e.lastY+.91*Math.sin(a),spd*dt);return;
    }
    if(age<limit+9 && Math.hypot(e.x-e.hx,e.y-e.hy)>.35){
      this.chase(e,e.hx,e.hy,spd*dt);return;
    }
    Object.assign(e,{mode:'sleep',phase:'dormant',locked:false,beam:0,hot:undefined,tg:0,slide:0});
  }
  sabotage(e,dt,spd,retreat) {
    const heavy=e.k==='brute';
    if(!heavy && !(e.k==='runner' && retreat))return false;
    const seen=b=>this.clearLine(e.x,e.y,...this.mid(b));
    if((e.nextPick??0)<=this.t) {
      e.nextPick=this.t+.33;
      const old=heavy&&this.buildings.get(e.pick); // on the way round a wall another turret may be closer for a moment
      if(!(old&&this.watching(old)&&this.distB(e,old)<9&&seen(old))) {
        const b=this.findTarget(e,heavy?7:3.4,b=>(heavy?this.watching(b):b.type==='belt'||b.type==='fastbelt') && seen(b));
        e.pick=b?.id;
      }
    }
    const b=this.buildings.get(e.pick);
    if(!b||!seen(b))return false;
    e.tg=b.id;
    if(!this.touches(e,b,.87))this.chase(e,...this.mid(b),spd*dt);
    else if(e.cd<=0){
      e.phase='engage'; e.cd=ENEMY[e.k].cd;this.wreck(e,b);
      if(!heavy&&!this.buildings.has(b.id)){e.contact=this.t-7;e.locked=true;e.retire=this.t+2;}
    }
    return true;
  }
  stalk(e,p,pd,dt,spd) {
    const D=ENEMY[e.k], sign=e.id%2?1:-1, a=Math.atan2(e.y-p.y,e.x-p.x);
    const lit=this.inFan(this.torch(p),e.x,e.y);
    const retreat=p.vx*Math.cos(a)+p.vy*Math.sin(a)<-.7;
    if(!(e.lockEnd>this.t)&&this.sabotage(e,dt,spd,retreat))return;
    e.tg=0;
    if(e.k==='runner' && pd>5 && lit && this.openWay(e.x,e.y,p.x,p.y)){
      const side=Math.sin(a-p.ang),dir=p.ang+(Math.abs(side)<.02?sign:Math.sign(side))*.84;
      this.approach(e,p.x+Math.cos(dir)*pd*.66,p.y+Math.sin(dir)*pd*.66,spd*dt);return;
    }
    if(e.k==='spitter'){
      if(e.slide>0){
        e.slide-=dt;this.approach(e,e.sx,e.sy,spd*dt);return;
      }
      if(pd>10){this.chase(e,p.x,p.y,spd*dt);return;}
      if(!e.wind && e.cd<=0){e.wind=this.t+1.5;this.cueAt('spitterWind',e.x,e.y);}
      if(e.wind){
        e.phase='engage';
        if(this.t>=e.wind){
          const lead=this.enemies.some(o=>o.k==='runner'&&o.phase==='engage'&&Math.hypot(o.x-e.x,o.y-e.y)<12)?.36:0;
          this.shoot(e,p.x+lead*p.vx,p.y+lead*p.vy,D.dmg);this.cueAt('spitterStrike',e.x,e.y);
          e.cd=D.cd;e.wind=0;e.slide=3.5/Math.max(spd,.1);
          const side=Math.sign(Math.sin(a-p.ang))||sign;
          e.sx=e.x-3.5*side*Math.sin(a);e.sy=e.y+3.5*side*Math.cos(a);
        }
      } else {
        const edge=lit?p.ang+(Math.sign(Math.sin(a-p.ang))||sign)*.49:a;
        this.approach(e,p.x+8.4*Math.cos(edge),p.y+8.4*Math.sin(edge),dt*spd);
      }
      return;
    }
    if(pd>D.range+.35||this.shielded(e,p)){
      if(pd>D.range+3)e.wind=0;
      this.chase(e,p.x,p.y,dt*spd);
    }else{
      e.phase='engage';
      if(e.cd<=0&&this.ready(e)){
        e.cd=D.cd;this.cueAt(e.k+'Strike',e.x,e.y);
        this.hurtPlayer(D.dmg,false,p,a);
      }
    }
  }

  // Whether a machine may strike the player now. The first strike out of the dark is wound up audibly.
  ready(e) {
    if (e.wind && this.t > e.wind + 1) e.wind = 0; // broken off: the next attempt is announced again
    if (e.hot !== undefined && this.t - e.hot < 8 || !e.wind && this.sighted(e, false)) { e.hot = this.t; e.wind = 0; return true; }
    if (!e.wind) { e.wind = this.t + this.tune.windUp; this.cueAt(e.k + 'Wind', e.x, e.y); }
    if (this.t < e.wind) return false; e.wind = 0; e.hot = this.t; return true;
  }
  // Remaining time in frozen land, spare filters included, against what the player set out with.
  updAir(p, clean) {
    const total = this.airTotal();
    if (clean) { p.airRef = Math.max(total, this.maxAir() + (p.filter + (p.bag.filter || 0)) * this.tune.filterSpare); p.airStage = 0; return; } // against a full tank, so a short stop does not reset the scale
    p.airRef = Math.max(p.airRef, total);
    const a = this.airInfo(), st = a.pct <= 0.1 || a.sec < a.back + 2 ? 3 : a.pct <= 0.25 || a.sec < a.back * 1.6 + 5 ? 2 : a.pct <= 0.5 ? 1 : 0;
    if (st > p.airStage && st > 1) this.say(COPY.filter['warn' + st], 'bad'); // half empty is left for the player to notice
    if (st > p.airStage || a.pct > 0.55) p.airStage = st;
  }
  airTotal() { const p = this.player; return p.air + (p.filter + (p.bag.filter || 0)) * this.tune.filterSpare; }
  airInfo() {
    const p = this.player, z = zoneAt(Math.floor(p.x), Math.floor(p.y)), rate = Math.max(0.01, this.Z[z].drain * this.tune.filterDrain), total = this.airTotal(), h = this.wayBack();
    return { sec: this.cheat.air ? 999 : total / rate, pct: this.cheat.air ? 1 : total / Math.max(1, p.airRef), back: h.dist / this.walkSpeed(Math.min(1, this.bagW() / this.bagCap())), dist: h.dist, x: h.x, y: h.y };
  }
  // Walking distance to the nearest thawed ground and a point a few tiles along that way.
  wayBack() {
    const key = this.zones.map(z => +z.claimed).join('') + (this.bubble() || { z: 0 }).z;
    if (!this._home || this._home.key !== key) {
      // Walking distance in tenths of a tile: 10 straight, 14 diagonal, never across the corner of a wall.
      const N = MAP_W * MAP_H, d = new Int32Array(N).fill(-1), B = [[]], put = (k, v) => { if (d[k] < 0 || v < d[k]) { d[k] = v; (B[v] || (B[v] = [])).push(k); } };
      for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) if (!this.rock[idx(x, y)] && this.clean(x + 0.5, y + 0.5)) put(idx(x, y), 0);
      for (let v = 0; v < B.length; v++) for (const k of B[v] || []) {
        if (d[k] !== v) continue; const x = k % MAP_W, y = (k / MAP_W) | 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if ((i || j) && !this.isRock(x + i, y + j) && !(i && j && (this.isRock(x + i, y) || this.isRock(x, y + j)))) put(idx(x + i, y + j), v + (i && j ? 14 : 10));
      }
      this._home = { key, d };
    }
    // The arrow aims at the farthest point of that way which can be reached in a straight line.
    const d = this._home.d, p = this.player; let k = idx(Math.floor(p.x), Math.floor(p.y)), to = k; const dist = Math.max(0, d[k]) / 10;
    const open = q => { const x = q % MAP_W + 0.5 - p.x, y = ((q / MAP_W) | 0) + 0.5 - p.y, n = Math.ceil(Math.hypot(x, y) * 4); for (let i = 1; i <= n; i++) if (this.bodyHit(p.x + x * i / n, p.y + y * i / n, 0.35)) return false; return true; };
    for (let i = 0; i < 9 && d[k] > 0; i++) {
      let b = k; const x = k % MAP_W, y = (k / MAP_W) | 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const n = idx(x + i, y + j); if (d[n] >= 0 && d[n] < d[b] && !(i && j && (this.isRock(x + i, y) || this.isRock(x, y + j)))) b = n; }
      if (b === k) break; k = b; if (i < 1 || open(k)) to = k;
    }
    return { dist, x: to % MAP_W + 0.5, y: ((to / MAP_W) | 0) + 0.5 };
  }
  bodyHit(x, y, r) { return this.isRock(Math.floor(x - r), Math.floor(y - r)) || this.isRock(Math.floor(x + r), Math.floor(y - r)) || this.isRock(Math.floor(x - r), Math.floor(y + r)) || this.isRock(Math.floor(x + r), Math.floor(y + r)); }
  moveBody(o, dx, dy, r) {
    const hit = (x, y) => this.bodyHit(x, y, r);
    if (!hit(o.x + dx, o.y)) o.x += dx;
    if (!hit(o.x, o.y + dy)) o.y += dy;
  }

  // ---------- hostile machines against walls ----------
  // Cost of a step onto each tile: 1 for open ground and belts, more for buildings that have to be broken first, see DETOUR.
  wade() {
    if (this._wade) return this._wade;
    const w = this._wade = new Uint8Array(MAP_W * MAP_H).fill(1);
    for (const b of this.buildings.values()) { if (isLogi(b)) continue; const n = BUILD[b.type].size, c = DETOUR[b.type] || DETOUR.solid; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) w[idx(b.x + i, b.y + j)] = c; }
    return w;
  }
  // The building on a tile that stops hostile machines, or undefined. The player and the drones pass everything.
  solidAt(x, y) { return inMap(x, y) && this.wade()[idx(x, y)] > 1 ? this.at(x, y) : undefined; }
  foeShut(x, y) { return this.isRock(x, y) || this.wade()[idx(x, y)] > 1; }
  foeHit(x, y, r = FOE_R) { const l = Math.floor(x - r), t = Math.floor(y - r), q = Math.floor(x + r), u = Math.floor(y + r); return this.foeShut(l, t) || this.foeShut(q, t) || this.foeShut(l, u) || this.foeShut(q, u); }
  moveFoe(e, dx, dy) {
    if (!this.foeHit(e.x + dx, e.y)) e.x += dx;
    if (!this.foeHit(e.x, e.y + dy)) e.y += dy;
  }
  // Two machines pushing into the same narrow opening would hold each other back for good. One that walks without getting
  // anywhere is left out of the shoving for a second, see the separation in updEnemies. Walls still stop it.
  unjam(e) {
    if (this.t < e._look) return;
    if (e._want > 0 && Math.hypot(e.x - e._x, e.y - e._y) < e._want * 0.2) e.slip = this.t + 1;
    e._look = this.t + 0.5; e._want = 0; e._x = e.x; e._y = e.y;
  }
  // True if a hostile machine can walk there in a straight line.
  openWay(x, y, x2, y2) { const dx = x2 - x, dy = y2 - y, n = Math.ceil(Math.hypot(dx, dy) * 5); for (let i = 1; i <= n; i++) if (this.foeHit(x + dx * i / n, y + dy * i / n)) return false; return true; }
  // The first building on a line that would stop a blow, other than the one named.
  between(x, y, x2, y2, own) { const dx = x2 - x, dy = y2 - y, n = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 10)); for (let i = 0; i <= n; i++) { const b = this.solidAt(Math.floor(x + dx * i / n), Math.floor(y + dy * i / n)); if (b && b !== own) return b; } return null; }
  // Whether something stands between a machine and the player. A building the player is inside of is no cover at arm's length.
  shielded(e, p) { return !!this.between(e.x, e.y, p.x, p.y, this.solidAt(Math.floor(p.x), Math.floor(p.y))); }
  // Whether a machine reaches a building with nothing else in between.
  touches(e, b, R) {
    if (this.distB(e, b) > R) return false;
    const s = BUILD[b.type].size - 0.01, near = (v, a) => Math.max(a + 0.01, Math.min(a + s, v));
    return !this.between(e.x, e.y, near(e.x, b.x), near(e.y, b.y), b);
  }
  // Something was built on top of a machine, or it came to stand against rock: it steps out the short way, or breaks what holds it.
  unstick(e, step) {
    const own = new Set(); for (const i of [-FOE_R, FOE_R]) for (const j of [-FOE_R, FOE_R]) { const b = this.solidAt(Math.floor(e.x + i), Math.floor(e.y + j)); if (b) own.add(b); }
    for (let r = 0.05; r <= 2.2; r += 0.05) for (let a = 0; a < 16; a++) {
      const ux = Math.cos(a * Math.PI / 8), uy = Math.sin(a * Math.PI / 8); if (this.foeHit(e.x + ux * r, e.y + uy * r)) continue;
      let ok = true; for (let q = 0; q < r && ok; q += 0.1) { const x = Math.floor(e.x + ux * q), y = Math.floor(e.y + uy * q), b = this.solidAt(x, y); ok = !this.isRock(x, y) && (!b || own.has(b)); }
      if (ok) { const m = Math.min(step, r); e.x += ux * m; e.y += uy * m; return; }
    }
    for (const b of own) { this.bite(e, b); return; }
  }
  // Flow field towards a single point, shared by everything that heads there. Kept until a building changes.
  goalField(x, y) {
    x = Math.floor(x); y = Math.floor(y); if (!inMap(x, y)) return null;
    const G = this._goals || (this._goals = new Map()), k = idx(x, y), w = this.wade(); let f = G.get(k);
    if (!f || f.w !== w || this.t - f.at > 5) {
      if (this._goalAt !== this.t) { this._goalAt = this.t; this._goalN = 0; }
      if (this._goalN >= 3) return f || null; // the rest follow within the next steps
      this._goalN++;
      if (!f) { if (G.size >= GOALS) { const [old, q] = G.entries().next().value; G.delete(old); f = q; } else f = { d: new Int32Array(MAP_W * MAP_H) }; }
      this.flood(f.d, [k]); f.w = w; f.at = this.t;
    }
    G.delete(k); G.set(k, f); (this._f || (this._f = {})).P = f; return f;
  }

  addAlert(v) {
    const p = this.player; if (this.clean(p.x, p.y)) return;
    p.alert = Math.min(100, p.alert + v * this.tune.alertGain);
    const s = p.alert >= 100 ? 3 : p.alert >= 66 ? 2 : p.alert >= 33 ? 1 : 0;
    if (s > p.alertStage) { p.alertStage = s; p.packCd = 13; this.spawnPack(2 + s + zoneAt(Math.floor(p.x), Math.floor(p.y))); }
  }
  spawnPack(k0) {
    const p = this.player;
    for (let tries = 0; tries < 40; tries++) {
      const a = this.rand() * 6.283, d = 14 + this.rand() * 4, x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
      const k = idx(Math.floor(x), Math.floor(y)); if (!inMap(Math.floor(x), Math.floor(y)) || !this.reach[k] || this.clean(x, y) || !this.safeSpawn(x,y,'hunt')) continue;
      if (tries < 25 && this.clearLine(p.x,p.y,x,y)) continue;
      const z = zoneAt(Math.floor(x), Math.floor(y)), n = this.thin(this.crowd(k0));
      for (let i = 0; i < n; i++) { const e = this.spawnEnemy(i % 4 === 3 ? 'spitter' : (z >= 2 && i === 0 && n > 6) ? 'brute' : 'runner', x, y, 'hunt', false, 'hunt'); if(e)this.remember(e,p.x,p.y,false); if (e && !i) this.cueAt(e.k + 'Rouse', x, y); }
      return;
    }
  }
  // from: direction the blow came from. The rig is knocked the other way.
  hurtPlayer(d, env, p = this.player, from) {
    if (p !== this.player) { this.as(this.players.indexOf(p), () => this.hurtPlayer(d, env, p, from)); return; }
    if (this.cheat.god || p.dead || (!env && (p.dash > 0 || p.guard > 0))) return;
    p.hp -= d; p.hurt = 3; if (!env) { p.hitT = this.t; p.hitA = from; const c = from === undefined ? 0 : 1; if (c) { p.vx = p.vx * 0.3 - Math.cos(from) * 6; p.vy = p.vy * 0.3 - Math.sin(from) * 6; } this.cueAt('hurt', p.x + c * Math.cos(from || 0) * 4, p.y + c * Math.sin(from || 0) * 4); } if (p.hp > 0) return;
    p.hp = 0; if (this.saveRig(p)) return;
    p.dead = this.Y ? 4 : 2.8; this.metrics.deaths++; // the way out of the station takes the rest of the four seconds
    this.mark('death');
    let any = false; for (const k in p.bag) { this.drops.push({ x: p.x + this.rand() - 0.5, y: p.y + this.rand() - 0.5, i: k, n: p.bag[k], hand: p.hand[k] || 0, cd: 0, bag: true }); any = true; }
    p.bag = {}; p.hand = {}; p.ammo = 0; p.filter = 0; p.use = 0; p.reload = 0;
    if (p.raid) { p.raid.died = true; p.raid.at = [Math.round(p.x), Math.round(p.y)]; this.endRaid(); }
    this.say(any ? '工偶离线。背包掉在原地，可以回去取。' : this.Y ? COPY.hints.playerRespawn : '工偶离线。', 'bad');
  }
  trackRaid(home, z, dt) {
    const p = this.player;
    if (!home && !p.raid && !this.clean(p.x, p.y)) {
      p.raid = { zone: z, start: this.t, away: 0, value: 0, died: false, sent: 0, trips: 0 };
      if (this.metrics.lastReturn !== null) this.metrics.gaps.push(Math.round(this.t - this.metrics.lastReturn));
    } else if (p.raid) { p.raid.zone = Math.max(p.raid.zone, z); if (home) { p.raid.away += dt; if (p.raid.away > 1) this.endRaid(); } else { p.raid.away = 0; p.raid.air = Math.round(this.airTotal()); p.raid.load = this.bagW(); } }
  }
  endRaid() {
    const p = this.player, r = p.raid; p.raid = null; const dur = this.t - r.start; if (dur < 6 && !r.died) return;
    this._lastRaid = { zone: r.zone, dur: Math.round(dur), value: r.value || 0, died: r.died, at: this.played(), air: r.air || 0, load: r.load || 0, sent: r.sent || 0, trips: r.trips || 0, where: r.at || null };
    this.metrics.raids.push(this._lastRaid); this.metrics.lastReturn = this.t;
  }
  openCrate(c) {
    this.crates = this.crates.filter(o => o !== c); this.stats.crates++; this.cueAt('crate', c.x, c.y); this.first('crate'); const o = this.stats.opened || (this.stats.opened = [0, 0, 0, 0]); o[c.z]++;
    const tb = this.Z[c.z].loot[c.safe ? 'safe' : 'crate'];
    for (const k in tb) { const [pr, a, b] = tb[k]; if (this.rand() > pr) continue; const n = Math.max(1, this.lootRoll(this.ri(a,b))); this.drops.push({ x: c.x + this.rand() - 0.5, y: c.y + this.rand() - 0.5, i: k, n, cd: 0.25 }); }
  }

  // ---------- zones ----------
  startDeploy(z) {
    const Z = this.Z[z]; this.takeBag(Z.kit, true);
    const b = this.put('relay', Z.pad[0], Z.pad[1], 0);
    this.zones[z].deploy = { t: 0, dur: Z.dur, next: 5, k: 0, id: b.id };
    this._bub = this.bubble();
    this.say(COPY.hints.relayDeploying, 'warn'); this.mark('deploy:' + z);
    // Deploying with the boss alive is allowed but enrages it; killing it first is the safer, slower route.
    const boss = z === 3 && this.enemies.find(e => e.k === 'boss' && e.hp > 0);
    if (boss) { boss.max *= 1.5; boss.hp = boss.max; if (this.sighted(boss)) this.say(COPY.events.bossEnrage, 'bad'); }
  }
  wakeDefense(z) {
    const Z = this.Z[z];
    for (const e of this.enemies) if (e.mode === 'sleep' && zoneAt(Math.floor(e.x), Math.floor(e.y)) === z && Math.hypot(e.x - Z.pad[0], e.y - Z.pad[1]) < 16) {
      if (e.k === 'boss') this.rouse(e);
      else e.mode = 'siege';
    }
  }
  updZones(dt) {
    for (let z = 1; z < 4; z++) {
      const S = this.zones[z], Z = this.Z[z];
      if (S.deploy) {
        const d = S.deploy; d.t += dt; d.next -= dt;
        if (!d.awake && d.t >= 5-1e-8) { d.awake = true; this.wakeDefense(z); }
        if(z===3){
          const stage=Math.min(2,Math.floor(d.t/20));
          if(stage!==d.stage){
            d.stage=stage;
            this.cueAt(['lampOn','vent','lampOn'][stage],105,36);
            this.say(['旧城照明已恢复','温室冻雾喷口已关闭','三号避难所电梯预热中'][stage],'good');
          }
        }
        if (d.awake && d.next <= 1e-8) {
          d.next = 7.5; d.k++;
          const n = this.thin(this.crowd((3 + d.k + z) * (0.6 + 0.4 * this.tune.waveStrength)));
          for (let tries = 0; tries < 60; tries++) {
            const a = this.rand() * 6.283, r = 14 + this.rand() * 8, x = Z.pad[0] + Math.cos(a) * r, y = Z.pad[1] + Math.sin(a) * r;
            if (!inMap(Math.floor(x), Math.floor(y)) || !this.reach[idx(Math.floor(x), Math.floor(y))] || zoneAt(Math.floor(x), Math.floor(y)) !== z || !this.safeSpawn(x,y,'siege')) continue;
            for (let i = 0; i < n; i++) this.spawnEnemy(i % 5 === 4 ? 'spitter' : (d.k >= 3 && i === 0) ? 'brute' : 'runner', x, y, 'siege', false, 'siege');
            break;
          }
        }
        if (d.t >= d.dur) this.claim(z);
        continue;
      }
      if (S.claimed) {
        if ((S.tide -= dt) <= 0) { S.tide = 180; this.populate(z, false); }
        if (S.nest && !this.won) this.tickNest(z, dt);
        const relay = this.at(...Z.pad);
        if (relay && this.power.sat > 0.5 && S.stab < 100) { S.stab = Math.min(100, S.stab + dt * 100 / this.tune.stabTime); if (S.stab >= 100) { this.say(COPY.hints.zoneStabilized, 'good'); this.mark('stable:' + z); } }
      } else if ((S.tide -= dt) <= 0) {
        S.tide = 150; if (!this.players.some(p => this.zoneOf(p.x, p.y) === z)) this.populate(z, false); else S.tide = 20;
      }
    }
  }
  tickNest(z, dt) {
    const n = this.zones[z].nest;
    if (n.state !== 'thawed') return;
    if (n.delay > 0) {
      const wait = Math.min(dt,n.delay);
      dt -= wait; n.delay -= wait;
      if (n.delay > 1e-8) return;
      n.delay = 0;
      this.say(this.Z[z].n + '拆除机库已暴露，120 秒内开火摧毁', 'warn');
    }
    const before = n.left;
    n.left = Math.max(0, before - dt);
    if (before > 30 && n.left <= 30) this.say(this.Z[z].n + '拆除机库将在 30 秒后恢复出怪', 'warn');
    if (n.left < 1e-8) {
      n.left = 0; n.state = 'active';
      this.say(this.Z[z].n + '拆除机库恢复出怪，仍可摧毁', 'bad');
      this.planWave();
    }
  }
  hitNest(z, damage) {
    const n = this.zones[z]?.nest;
    if (!n || n.delay > 0 || !['thawed','active'].includes(n.state)) return false;
    n.hp = Math.max(0, n.hp - damage);
    const [x,y] = this.Z[z].nests[0];
    this.cueAt('hit',x,y);
    if (!n.hp) {
      n.state = 'razed'; n.left = 0; this.clearOrigin(z);
      this.cueAt('boom',x,y); this.fx.push({k:'boom',x,y,t:.4,c:'#ffaf69'});
      this.say(this.Z[z].n + '拆除机库已清除，邻区仍会来袭', 'good');
      this.mark('raze:'+z);
    }
    return true;
  }
  clearOrigin(z) {
    this.wave.queue = this.wave.queue.filter(([,x,y]) => zoneAt(x,y) !== z);
    const plan = this.wave.plan;
    if (plan && (plan.from || [[plan.zone]]).some(([a])=>a===z)) this.planWave();
  }
  claim(z) {
    const S = this.zones[z], Z = this.Z[z]; S.deploy = null; S.claimed = true; S.stab = 0; this._bub = this.bubble();
    if (S.nest) S.nest = newNest(true,4.2);
    S.tide = 180;
    this.clearOrigin(z);
    if (!this.at(...Z.pad)) this.put('relay', Z.pad[0], Z.pad[1], 0);
    for (const e of this.enemies) if (zoneAt(Math.floor(e.x), Math.floor(e.y)) === z) { e.hp = 0; this.fx.push({ k: 'boom', x: e.x, y: e.y, t: 0.3, c: '#aaffee' }); }
    this.enemies = this.enemies.filter(e => e.hp > 0);
    this.fx.push({ k: 'ring', x: Z.pad[0] + 1, y: Z.pad[1] + 1, t: 1.4, c: '#aaffee' });
    this.say(COPY.hints.zoneClaimed, 'good'); this.mark('claim:' + z); this.cueAt('claim', Z.pad[0], Z.pad[1]);
    if (!this.tech.salvager) { this.tech.salvager = true; this.say(`解锁「${BUILD.salvager.n}」：把它装到${COPY.landmarks.node}上`, 'good'); }
    if (z === 3) {
      this.stats.handover ??= {sectors:this.claimedCount(), cores:(this.stats.manual.core||0)+(this.stats.auto.core||0), elapsed:this.played()};
      this.won = true; this.stats.pendingFilm = true; this.mark('win'); this.wave.queue = []; }
    this._dirty = true;
  }
  relapse(z) {
    const S = this.zones[z]; S.claimed = false; S.stab = 0; S.tide = 30; S.deploy = null; this._bub = this.bubble(); this._dirty = true;
    if (S.nest) S.nest = newNest(false);
    this.planWave();
    this.say(COPY.hints.relayLost, 'bad'); this.mark('relapse:' + z); this.cueAt('relayLost', this.player.x, this.player.y);
  }

  // ---------- waves ----------
  frontier() { const r = []; for (let z = 1; z < 4; z++) if (this.zones[z].nest?.state === 'active' || (!this.zones[z].claimed && this.Z[z].adj.some(a => this.zones[a].claimed))) r.push(z); return r; }
  waveBudget(n) { return (4 + 2.16 * n) * (1 + this.tune.heatFactor * this.heat / 90) * this.tune.waveStrength * SQUAD[this.squad].foes; }
  // from: the gates it comes through, as [zone, index of the nest]. Fewer than wanted when the frozen land has no more.
  planWave() {
    const f = this.frontier(), n = this.wave.n + 1; if (!f.length) { this.wave.plan = null; return; }
    const zone = f[this.ri(0, f.length - 1)], own = this.Z[zone].nests.length, [lo, hi] = SQUAD[this.squad].dirs, want = lo + (hi > lo ? this.ri(0, hi - lo) : 0), from = [[zone, own > 1 ? this.ri(0, own - 1) : 0]];
    if (want > 1) { const rest = f.flatMap(z => this.Z[z].nests.map((_, i) => [z, i])).filter(q => q[0] !== zone || q[1] !== from[0][1]); while (from.length < want && rest.length) from.push(...rest.splice(this.ri(0, rest.length - 1), 1)); }
    this.wave.plan = { zone, from };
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
    if (W.queue.length && (W.qcd -= dt) <= 0) { W.qcd = 0.3 / SQUAD[this.squad].foes; const q = W.queue.shift(), origin = this.zones[zoneAt(q[1],q[2])];
      if (!origin.claimed || origin.nest?.state === 'active') {
        const e = this.spawnEnemy(q[0], q[1]+this.rand()*2-1, q[2]+this.rand()*2-1, 'wave', false, 'wave');
        if (!e) {
          q[3] ??= this.t + this.tune.waveInterval*.75;
          if (q[3]>this.t) W.queue.push(q);
        }
      } }
    if (this.cheat.noWaves || this.won || !W.plan) return;
    if (this.grace) { if (this.obj < 5 && this.t < 900) return; this.grace = false; W.next = 90; }
    W.next -= dt; if (W.next <= 0) this.fireWave();
    else if (Math.floor(this.t * 60) % 120 === 0) this.sizeWave(W.n + 1);
  }
  fireWave() {
    const W = this.wave; if (this.squad !== this.squadNext) { this.squad = this.squadNext; W.plan = null; }
    if (!W.plan) this.planWave(); if (!W.plan) return;
    W.n++; this.sizeWave(W.n); W.next = this.tune.waveInterval * (0.75 + 0.5 * this.rand()); // no rhythm to count on
    const nests = (W.plan.from || [[W.plan.zone, 0]]).map(([z, i]) => this.Z[z].nests[i]), u = W.plan.units, L = [];
    let turn = 0; for (const k in u) for (let i = this.thin(u[k]); i > 0; i--) { const ns = nests[turn++ % nests.length]; L.push([k, ns[0], ns[1]]); }
    for (let i = L.length - 1; i > 0; i--) { const j = this.ri(0, i); [L[i], L[j]] = [L[j], L[i]]; }
    if (!W.queue.length) W.qcd = 1.2;
    W.queue.push(...L); this.mark('wave:' + W.n); for (const q of nests) this.cueAt('shutter', ...q); // nothing is announced, a gate rattles where they come from
    this.planWave();
  }

  // ---------- enemies ----------
  // skip: draws the same numbers and takes the same id, but nobody appears.
  spawnEnemy(k, x, y, mode, skip, source) {
    const origin = this.zoneOf(x,y);
    if (this.Y && k !== 'boss') k = 'runner'; // the sample ships one enemy type
    if (this.enemies.length >= this.crowd(MAX_ENEMIES)) return null;
    if (this.foeShut(Math.floor(x), Math.floor(y))) { x = Math.floor(x) + 0.5; y = Math.floor(y) + 0.5; let f = false; for (let r = 1; r < 5 && !f; r++) for (let a = 0; a < 8 && !f; a++) { const nx = x + Math.round(Math.cos(a * 0.785)) * r, ny = y + Math.round(Math.sin(a * 0.785)) * r; if (!this.foeShut(Math.floor(nx), Math.floor(ny))) { x = nx; y = ny; f = true; } } if (!f) return null; }
    if (source && (origin !== this.zoneOf(x,y) || !this.safeSpawn(x,y,source))) return null;
    const hp = ENEMY[k].hp * this.tune.enemyHp, e = { id: this.nextId++, k, x, y, hp, max: hp, mode, phase:mode==='sleep'?'dormant':'investigate',lastX:x,lastY:y,contact:this.t, cd: this.rand(), tg: 0, scan: 0, s1: 3, s2: 8, hx: x, hy: y };
    if (skip) return null; this.enemies.push(e); return e;
  }
  hurtEnemy(e, dmg, pierce) {
    if (e.hp <= 0) return;
    const ar = Math.max(0, ENEMY[e.k].armor - pierce), d = Math.max(dmg * 0.25, dmg - ar);
    e.hp -= d; e.hit = 0.08; if (e.mode === 'sleep') this.rouse(e);
    if (e.hp <= 0) { this.stats.kills++; this.cueAt('boom', e.x, e.y); if (this.sighted(e)) this.fx.push({ k: 'boom', x: e.x, y: e.y, t: 0.25, c: ENEMY[e.k].c }); if (e.k === 'brute' && this.rand() < 0.5) this.drops.push({ x: e.x, y: e.y, i: 'data', n: 1, cd: 0 }); if (e.k === 'boss') { this.say(COPY.events.bossDown, 'good'); this.mark('boss'); for (const k of LOOT_ITEMS) this.drops.push({ x: e.x + this.rand() * 2 - 1, y: e.y + this.rand() * 2 - 1, i: k, n: 5, cd: 0 }); } }
  }
  hurtBuilding(b, d) {
    if (b.type === 'hq' && this.cheat.god) return;
    if (this.t - (b.gnaw || -9) > 0.6) { b.gnaw = this.t; this.cueAt('gnaw', ...this.mid(b)); }
    if (d>0 && (b.type==='hq' || b.type==='relay') && !(b.alertUntil>this.t)) {
      b.alertUntil = this.t + 5;
      this.cueAt('underAttack',...this.mid(b));
      this.say((b.type==='hq' ? '维修站' : this.Z[b.zone].n+'信标')+'正在遭受攻击！','bad');
    }
    b.hp -= d; b.hitT = this.t; if (b.hp > 0 || !this.buildings.has(b.id)) return;
    this.del(b); this.stats.lostBuildings++; const [x, y] = this.mid(b); this.cueAt('boom', x, y); this.fx.push({ k: 'boom', x, y, t: 0.4, c: '#ffaa55' });
    if (b.type === 'hq') { this.lost = true; this.mark('lost'); this.say('维修站被拆毁', 'bad'); return; }
    if (b.type === 'relay') {
      const z = b.zone; if (this.zones[z].deploy) { this.zones[z].deploy = null; this._bub = null; this.say(COPY.hints.relayLost, 'bad'); this.mark('deployFail:' + z); this.cueAt('relayLost', x, y); } else this.relapse(z);
      return;
    }
    this.ghosts.push({ type: b.type, x: b.x, y: b.y, dir: b.dir, recipe: b.recipe, filter: b.filter, keep: b.keep, one: !!b.one, returnOff: b.returnOff }); if (this.ghosts.length > 200) this.ghosts.shift();
  }
  // Bucketed Dijkstra. Buildings are passable at extra cost because enemies chew through them; belts are simply walked across.
  field(name, sources, maxD) {
    const F = this._f || (this._f = {}), f = F[name] || (F[name] = { d: new Int32Array(MAP_W * MAP_H), at: -1 });
    f.at = this.t; this.flood(f.d, sources, maxD); return f;
  }
  flood(dist, sources, maxD = 4000) {
    const w = this.wade(), bk = Array.from({ length: 32 }, () => []); let left = 0; dist.fill(INF); // one bucket per cost, so a step must cost less than 32
    for (const s of sources) if (dist[s] !== 0) { dist[s] = 0; bk[0].push(s); left++; }
    for (let c = 0; left > 0 && c < maxD; c++) {
      const L = bk[c & 31];
      for (let i = 0; i < L.length; i++) {
        const k = L[i]; left--; if (dist[k] !== c) continue;
        const x = k % MAP_W, y = (k / MAP_W) | 0;
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d], ny = y + DY[d]; if (!inMap(nx, ny)) continue;
          const nk = k + DX[d] + DY[d] * MAP_W; if (this.rock[nk]) continue;
          const nc = c + w[nk]; if (nc < dist[nk]) { dist[nk] = nc; bk[nc & 31].push(nk); left++; }
        }
      }
      if (L.length) bk[c & 31] = [];
    }
  }
  cellsOf(pred) {
    const r = []; for (const b of this.buildings.values()) { if (!pred(b)) continue; const s = BUILD[b.type].size; for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) r.push(idx(b.x + i, b.y + j)); }
    return r;
  }
  updFields() {
    const F = this._f || {}, t = this.t, stale = (n, m) => !F[n] || t - F[n].at > m;
    const needW=this.enemies.some(e=>e.mode==='wave'||e.mode==='siege'||e.k==='boss'&&this.zones[3].deploy);
    if (needW && ((this._dirty && stale('B', 0.6)) || stale('B', 5))) {
      this._dirty = false; const all = this.cellsOf(b => b.type !== 'wall'), L = this.cellsOf(b => isLogi(b) || b.type === 'unloader' || b.type === 'drone'), T = this.cellsOf(b => b.type === 'gun' || b.type === 'arc');
      this.field('B', all); this.field('L', L.length ? L : all); this.field('T', T.length ? T : all);
      const dep = this.zones.find(z => z.deploy); if (dep) this.field('S', this.cellsOf(b => b.id === dep.deploy.id));
    }
  }
  steer(e, name, dt, spd) {
    const f = this._f && this._f[name], b = f && this.follow(e, f, spd * dt); if (b) e.tg = b.id;
    return b;
  }
  // One step down a flow field. Returns the building in the way once the machine stands in front of it.
  follow(e, f, step) {
    const x = Math.floor(e.x), y = Math.floor(e.y), here = f.d[idx(x, y)]; let best = here, bx = 0, by = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      if (!i && !j) continue; const nx = x + i, ny = y + j; if (this.isRock(nx, ny)) continue;
      if (i && j && (this.foeShut(nx, ny) || this.foeShut(x + i, y) || this.foeShut(x, y + j))) continue;
      const v = f.d[idx(nx, ny)] + (i && j ? 0.4 : 0); if (v < best) { best = v; bx = i; by = j; }
    }
    if (!bx && !by) return null;
    const cx = x + bx + 0.5, cy = y + by + 0.5, blk = this.solidAt(x + bx, y + by);
    if (blk && Math.max(Math.abs(cx - e.x), Math.abs(cy - e.y)) <= 0.95) return blk;
    const tx = cx - e.x, ty = cy - e.y, l = Math.hypot(tx, ty) || 1; e._want = (e._want || 0) + step;
    this.moveFoe(e, tx / l * step, ty / l * step);
    return null;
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
    const E = this.enemies;
    if(!this.cheat.freeze && this.t>=(this._nextHum||0)){
      this._nextHum=this.t+2;
      for(const b of this.buildings.values())if((b.type==='generator'&&b.fuel>0||b.type==='salvager'&&b.st==='ok')&&this.active(b)){
        const [x,y]=this.mid(b);
        for(const e of E)if(e.mode==='sleep' && !(this.zones[this.zoneOf(e.x,e.y)].deploy?.t<5-1e-8) && Math.hypot(e.x-x,e.y-y)<5){
          this.rouse(e);this.remember(e,x,y,false);
        }
      }
    }
    for (let i = 0; i < E.length; i++) {
      const e = E[i]; if (e.hp <= 0) continue; const p = this.prey(e.x, e.y), D = ENEMY[e.k]; e.cd -= dt; e.scan -= dt; if (e.hit > 0) e.hit -= dt;
      const pd = p.dead ? 1e9 : Math.hypot(p.x - e.x, p.y - e.y);
      if(this.cheat.freeze)continue;
      let spd=D.spd*this.tune.enemySpeed, ez=this.zoneOf(e.x,e.y);
      const sight=e.k==='boss'?15:e.k==='spitter'?11:9;
      const dark=p.blackout&&!p.use, range=dark&&this.t-p.shotT>1&&!this.litZone(this.zoneOf(p.x,p.y))?sight*.6:sight;
      const direct=pd<=sight && !this.inside(p) && this.clearLine(e.x,e.y,p.x,p.y);
      if(direct&&pd<8&&e.k==='brute'&&e.mode!=='sleep')p.heavyUntil=this.t+.25;
      if(direct&&pd<12&&e.k==='boss'&&e.mode!=='sleep')p.bossUntil=this.t+.3;
      if(e.k==='brute'){
        e.glare=!p.flood&&this.inFan(this.core(this.torch(p)),e.x,e.y)?(e.glare||0)+dt:0;
        if(e.glare>=.9){e.lockEnd=this.t+3;e.inspection=0;e.lure=3;e.retire=0;this.remember(e,p.x,p.y,true);}
        if(e.lockEnd>this.t)spd*=1.25;
      }
      const visible=direct&&(pd<=range||e.lockEnd>this.t);
      if (e.mode === 'sleep' && this.zones[ez].deploy?.t < 5-1e-8) continue;
      if(e.mode==='sleep'){
        if(pd>Math.max(9,this.tune.torchRange)){e.beam=0;continue;}
        const torch=pd<=this.tune.torchRange&&this.torch(p);
        e.beam=torch&&this.inFan(torch,e.x,e.y)?(e.beam||0)+dt:0;
        const foot=pd<(dark?2.9:3.8)&&Math.hypot(p.vx,p.vy)>.6&&!this.inside(p);
        if(foot||e.beam>.4||visible&&pd<(e.k==='boss'?9:dark?1.9:3.2)){
          this.rouse(e);this.remember(e,p.x,p.y,false);
          // A brief inspection alerts the rig without authorising immediate escort fire.
          if(e.beam>.4&&!foot&&pd>4)e.inspection=this.t+.8;
        }else{
          if(e.k==='boss')e.hp=Math.min(e.max,e.hp+30*dt);
          continue;
        }
      }
      if(this.foeHit(e.x,e.y)){this.unstick(e,spd*dt);continue;}
      this.unjam(e);
      if(e.mode==='siege'&&e.phase==='dormant')e.phase='investigate';
      if(e.mode==='siege'&&!this._bub)e.mode=this.zones[ez].claimed?'wave':'hunt';
      if(e.lure>0)e.lure-=dt;
      if(e.contact==null)this.remember(e,e.x,e.y,false);
      if(this.t<e.holdUntil)continue;
      const sees=visible&&!(this.t<e.retire);
      const chase=e.mode==='hunt'||e.lure>0||e.k!=='brute'&&sees&&pd<4.2;
      if(sees&&chase)this.remember(e,p.x,p.y,true);
      if(e.k==='boss'&&e.hp<=e.max*.70)this.releaseGuards(e);
      if(e.k==='boss' && (this.zones[3].deploy||sees)){
        this.updBoss(e,D,dt,sees?pd:Infinity,spd,p);continue;
      }
      if(chase){
        if(sees)this.stalk(e,p,pd,dt,spd);
        else this.lostContact(e,dt,spd);
      }else{
        if(this.sabotage(e,dt,spd,false))continue;
        // Only shots go past a wall, and then they hit it.
        const siege = e.mode === 'siege', near = (b, more) => e.k === 'spitter' ? this.distB(e, b) <= D.range + more : this.touches(e, b, D.range + more);
        if (e.scan <= 0) {
          e.scan = 0.3; const cur = this.buildings.get(e.tg);
          if (!cur || !near(cur, 0.3)) {
            // Nobody picks a wall by choice: it is only broken when the way leads through it, or hit by a shot at what stands behind.
            const pred = e.k === 'spitter' ? (b => b.type !== 'wall') : siege ? (b => b.type === 'relay') : e.k === 'runner' ? (b => isLogi(b) || b.type === 'hq') : e.k === 'brute' ? (b => b.type === 'gun' || b.type === 'arc' || b.type === 'hq') : () => true;
            const n = this.findTarget(e, D.range, b => pred(b) && near(b, 0.1)); e.tg = n ? n.id : 0;
          }
        }
        const b = e.tg && this.buildings.get(e.tg);
        if (b && near(b, 0.1)) { e.phase='engage'; if (e.cd <= 0) { e.cd = D.cd; this.wreck(e, b); } }
        else this.steer(e, siege ? 'S' : e.k === 'runner' ? 'L' : e.k === 'brute' ? 'T' : 'B', dt, spd);
      }
      // soft separation
      if (!(this.t < e.slip)) for (let j = i + 1; j < E.length; j++) {
        const o = E[j], dx = o.x - e.x, dy = o.y - e.y; if (dx > 1 || dx < -1 || dy > 1 || dy < -1 || o.mode === 'sleep' || this.t < o.slip) continue;
        const m = (D.r + ENEMY[o.k].r) * 0.9, d = Math.hypot(dx, dy) || 0.01; if (d >= m) continue;
        const s = (m - d) * 0.25, ux = d > 0.02 ? dx / d : 0.7, uy = d > 0.02 ? dy / d : 0.7; this.moveFoe(e, -ux * s, -uy * s); this.moveFoe(o, ux * s, uy * s);
      }
    }
    if (E.some(e => e.hp <= 0)) this.enemies = E.filter(e => e.hp > 0);
  }
  releaseGuards(e){
    const dep=this.zones[3].deploy;
    if (dep && !dep.awake) return;
    for (const [j,ratio] of [.70,.35].entries()) {
      if(e.hp>e.max*ratio || (e.opened||0)>j) continue;
      e.opened=j+1;
      const x=94.5,y=j?44.5:27.5;
      this.cueAt('shutter',x,y);
      for(let i=0;i<this.crowd(3);i++){
        let unit;
        for (let k=0; k<24 && !unit; k++) {
          const a = k * 2.4, r = k*.38;
          unit = this.spawnEnemy('runner',x+i*.49+Math.cos(a)*r,y+Math.sin(a)*r,dep?'siege':'hunt',false,'guard');
        }
        if(unit)this.remember(unit,e.lastX,e.lastY,false);
      }
    }
  }
  updBoss(e, D, dt, pd, spd, p) {
    const dep = this.zones[3].deploy;
    if (!dep && (p.dead || pd > 24)) { e.mode = 'sleep'; e.x = e.hx; e.y = e.hy; return; }
    e.s1 -= dt; e.s2 -= dt;
    if(e.vol)e.phase='engage';
    if (e.s1 <= 1.5 && !e.vol) { e.vol = true; e.s1=1.5; this.cueAt('bossWind', e.x, e.y); } // a volley out of the dark is heard coming
    if (e.s1 <= 0) { e.s1 = 2.6; e.vol = false; const n = 14, o = this.rand(); e.tg = 0; for (let i = 0; i < n; i++) { const a = (i + o) * 6.283 / n; this.shoot(e, e.x + Math.cos(a), e.y + Math.sin(a), 13, 6.5); } }
    if(pd>4&&pd<=12){
      const a=Math.atan2(e.y-36,e.x-105)+.28;
      this.approach(e,105+5.6*Math.cos(a),36+5.6*Math.sin(a),spd*dt*.78);
      return;
    }
    const relay = dep && this.buildings.get(dep.id);
    if (relay && pd > 7) { const b = this.touches(e, relay, D.range) ? relay : this.steer(e, 'S', dt, spd); if (b) this.bite(e, b); return; }
    if (pd <= D.range + 0.4 && !this.shielded(e, p)) { e.phase='engage'; if (e.cd <= 0 && this.ready(e)) { e.cd = D.cd; this.cueAt('bossStrike', e.x, e.y); this.hurtPlayer(D.dmg, false, p, Math.atan2(e.y - p.y, e.x - p.x)); } } else if(Number.isFinite(pd)) this.chase(e,p.x,p.y,dt*spd);
  }
  updBullets(dt) {
    for (const b of this.bullets) {
      b.t -= dt; b.x += b.vx * dt; b.y += b.vy * dt; const tx = Math.floor(b.x), ty = Math.floor(b.y);
      if (this.isRock(tx, ty)) { b.t = 0; continue; }
      if (b.foe) {
        const p = this.players.find(q => !q.dead && Math.hypot(q.x - b.x, q.y - b.y) < 0.45); if (p) { this.hurtPlayer(b.dmg, false, p, Math.atan2(-b.vy, -b.vx)); b.t = 0; continue; }
        const t = this.at(tx, ty); if (t && (t.id === b.tg || !isLogi(t))) { this.hurtBuilding(t, b.dmg); b.t = 0; }
      } else if (b.fromRig && [1,2].some(z=>{
        const [x,y] = this.Z[z].nests[0];
        return Math.hypot(b.x-x,b.y-y) <= 1.25 && this.hitNest(z,b.dmg);
      })) b.t=0;
      else for (const e of this.enemies) if (e.hp > 0 && Math.hypot(e.x - b.x, e.y - b.y) < ENEMY[e.k].r + 0.18) { this.cueAt('hit', e.x, e.y); this.hurtEnemy(e, b.dmg, b.ap);
        if (e.hp>0 && e.k==='runner' && !(e.knockUntil>this.t)) {
          const scale = .25 / (Math.hypot(b.vx,b.vy)||1);
          this.moveFoe(e,b.vx*scale,b.vy*scale); e.knockUntil=this.t+.45;
        }
        b.t = 0; break; }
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
      else if (b.type === 'smelter' && b.st === 'noin' && b.jam && b.jam.n > 3) full[BUILD.smelter.n + ' 进口堵塞'] = (full[BUILD.smelter.n + ' 进口堵塞'] || 0) + 1;
      else if (['miner', 'smelter', 'salvager'].includes(b.type) && b.st === 'full') full[BUILD[b.type].n + ' 出口堵塞'] = (full[BUILD[b.type].n + ' 出口堵塞'] || 0) + 1;
    }
    for (const k in miss) out.push([k, '×' + miss[k], 2]); for (const k in full) out.push([k, '×' + full[k], 1]);
    if (this.ghosts.length) out.push(['有建筑待重建', '×' + this.ghosts.length + '，按 B', 1]);
    return out.sort((a, b) => b[2] - a[2]).slice(0, 4);
  }

  // ---------- save / load ----------
  serialize() {
    const o = {}; const skip = new Set(['known', 'rock', 'ore', 'grid', 'reach', 'poi', 'buildings', 'fx', 'cues', 'inputs', 'Y', 'Z', 'N']);
    for (const k in this) if (!skip.has(k) && k[0] !== '_') o[k] = this[k];
    o.rounds = true; o.b = [...this.buildings.values()]; o.v = 2; o.known = packKnown(this.known);
    return JSON.stringify(o, (k, v) => (k[0] === '_' ? undefined : v));
  }
  static load(json) {
    const o = JSON.parse(json); if (o.v !== 1 && o.v !== 2) throw new Error('存档版本不符');
    if (o.v === 1 && 'grace' in o && o.obj > 5) o.obj = Math.max(6, o.obj - 2); // that build had two extra objectives at positions 6 and 7
    const s = new Sim(o.seed, o.layout, o.squad || 1); s.grid.fill(0); s.buildings.clear();
    for (const k in o) if (k !== 'b' && k !== 'v') s[k] = o[k];
    // One player and no shift size before v0.3.3; saves from v0.1 also lack a few fields of the rig.
    if (o.player) s.players = [o.player]; for (const p of s.players) for (const [k, v] of Object.entries(newRig(0, 0))) if (!(k in p)) p[k] = v; while (s.inputs.length < s.players.length) s.inputs.push(newInput());
    if (!o.rounds) {
      for (const p of s.players) {
        p.ammo = p.ammo * ARMS.box + Math.max(0,p.mag-s.magSize());
        p.mag = Math.min(p.mag,s.magSize());
        if (p.reload > 0) p.reload *= ARMS.reload;
      }
      if (s.tune.helperDmg === 6) s.tune.helperDmg = TUNE_DEF.helperDmg[0];
    }
    for (const b of o.b) { if (b.type === 'smelter' && !b.outs) { b.outs = b.on && b.out ? { [b.out]: b.on } : {}; b.on = 0; b.out = null; } s.buildings.set(b.id, b); const n = BUILD[b.type].size; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) s.grid[idx(b.x + i, b.y + j)] = b.id; }
    for (const k in TUNE_DEF) if (!(k in s.tune) || !('rules' in o) && s.tune[k] === RETUNED[k]) s.tune[k] = TUNE_DEF[k][0];
    if (!DEV) {
      s.cheat = { god: false, air: false, ammo: false, weight: false, speed: false, free: false, anywhere: false, noWaves: false, freeze: false, reveal: false };
      for (const k in TUNE_DEF) s.tune[k] = TUNE_DEF[k][0];
      for (const p of s.players) p.air = Math.min(p.air, s.maxAir());
      if (s.wave && Number.isFinite(s.wave.next)) s.wave.next = Math.min(s.wave.next, s.tune.waveInterval);
    }
    for (const z of [1,2]) s.zones[z].nest ??= newNest(s.zones[z].claimed);
    if ((o.rules||0)<44) {
      if (s.tune.waveInterval===120) s.tune.waveInterval=132;
      for (const z of s.zones) if (z.deploy) z.deploy.awake=true;
      for (const b of s.buildings.values()) if (b.type==='unloader') b.one ??= false;
      for (const p of s.plans) if (p.type==='unloader') p.opt.one=false;
      for (const g of s.ghosts) if (g.type==='unloader') g.one=false;
      s.rules=44;
    }
    s.known = 'known' in o ? unpackKnown(o.known) : new Uint8Array(MAP_W * MAP_H);
    if (!('known' in o)) { s.lamps = s.power.supply > 0 ? 1 : 0; for (const b of [...s.buildings.values(), ...s.plans]) if (isTurret(b.type)) { b.dir = s.facing(b.x, b.y); b.ang = b.dir * Math.PI / 2; } } // turrets had no direction before v0.3.1
    s.fx = []; s._dirty = true; s._wade = null; s._bub = s.bubble(); return s;
  }
}
Object.assign(Sim.prototype, crewMethods, sightMethods, helperMethods, entryMethods);
