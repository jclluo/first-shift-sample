// Static game data. All balance numbers live here or in TUNE (live-editable from the debug menu).

import { COPY } from './copy.js';
// Names and descriptions come from the copy deck; the tables here only hold rules.
const named = (table, text) => { for (const k in table) Object.assign(table[k], text[k]); return table; };

export const MAP_W = 120;
export const MAP_H = 72;

// Directions: 0 = E, 1 = S, 2 = W, 3 = N
export const DX = [1, 0, -1, 0];
export const DY = [0, 1, 0, -1];

export const ITEMS = named({
  iron_ore:   { c: '#7f9bb3', w: 1 },
  copper_ore: { c: '#b87345', w: 1 },
  coal:       { c: '#4a4a55', w: 1 },
  iron:       { c: '#cfd9e2', w: 1 },
  copper:     { c: '#f0a060', w: 1 },
  ammo:       { c: '#ffd84a', w: 1 },
  circuit:    { c: '#4fd18b', w: 1 },
  filter:     { c: '#7fe3e8', w: 1 },
  alloy:      { c: '#a9a4ff', w: 1 },
  ap:         { c: '#ff8a3c', w: 1 },
  scrap:      { c: '#8d86c9', w: 2, loot: true },
  core:       { c: '#ff5fa2', w: 3, loot: true },
  data:       { c: '#5ab0ff', w: 1, loot: true },
  catalyst:   { c: '#c65bff', w: 2, loot: true },
  relay_kit:  { c: '#ffffff', w: 6, kit: true },
  purifier:   { c: '#aaffee', w: 8, kit: true },
}, COPY.items);
export const LOOT_ITEMS = ['core', 'data', 'scrap', 'catalyst'];

// m: machine type, in: inputs, out: [item, count], t: seconds, tech: required tech
export const RECIPES = {
  iron:      { m: 'smelter',   in: { iron_ore: 1 },             out: ['iron', 1],      t: 1.0 },
  copper:    { m: 'smelter',   in: { copper_ore: 1 },           out: ['copper', 1],    t: 1.0 },
  alloy:     { m: 'smelter',   in: { scrap: 1, coal: 1 },       out: ['alloy', 1],     t: 2.5, tech: 'metallurgy' },
  ammo:      { m: 'assembler', in: { iron: 2 },                 out: ['ammo', 1],      t: 1.5 },
  circuit:   { m: 'assembler', in: { iron: 1, copper: 2 },      out: ['circuit', 1],   t: 2.0 },
  filter:    { m: 'assembler', in: { coal: 2, copper: 1 },      out: ['filter', 1],    t: 3.0 },
  relay_kit: { m: 'assembler', in: { circuit: 10, core: 2 },    out: ['relay_kit', 1], t: 15 },
  ap:        { m: 'assembler', in: { ammo: 2, alloy: 1 },       out: ['ap', 2],        t: 2.0, tech: 'ap' },
  purifier:  { m: 'assembler', in: { alloy: 15, catalyst: 10 }, out: ['purifier', 1],  t: 25, tech: 'purify' },
};

// cat: build bar category. time: seconds one drone needs. power: draw while working. heat: contribution to wave strength.
export const BUILD = named({
  belt:      { cat: '物流', size: 1, time: 0.03, hp: 40,  cost: { iron: 1 }, logi: true },
  fastbelt:  { cat: '物流', size: 1, time: 0.03, hp: 60,  cost: { iron: 1, alloy: 1 }, logi: true, tech: 'fastbelt' },
  junction:  { cat: '物流', size: 1, time: 0.1, hp: 50,  cost: { iron: 2 }, logi: true },
  router:    { cat: '物流', size: 1, time: 0.1, hp: 50,  cost: { iron: 3 }, logi: true },
  sorter:    { cat: '物流', size: 1, time: 0.15, hp: 50,  cost: { iron: 3, copper: 1 }, logi: true },
  unloader:  { cat: '物流', size: 1, time: 0.5, hp: 80,  cost: { iron: 10, copper: 5 } },
  drone:     { cat: '物流', size: 2, time: 6, hp: 200, cost: { alloy: 10, circuit: 10, core: 1 }, power: 25, heat: 1, tech: 'drone' },
  miner:     { cat: '生产', size: 2, time: 1.4, hp: 120, cost: { iron: 10 }, heat: 1 },
  smelter:   { cat: '生产', size: 2, time: 1.8, hp: 150, cost: { iron: 15 }, heat: 2 },
  generator: { cat: '生产', size: 2, time: 2.2, hp: 150, cost: { iron: 15, copper: 10 }, heat: 3 },
  assembler: { cat: '生产', size: 2, time: 2.5, hp: 180, cost: { iron: 20, copper: 10, core: 1 }, power: 20, heat: 2 },
  salvager:  { cat: '生产', size: 2, time: 6, hp: 220, cost: { iron: 25, circuit: 10, core: 2 }, power: 30, heat: 4, tech: 'salvager' },
  gun:       { cat: '防御', size: 1, time: 1.5, hp: 220, cost: { iron: 15, copper: 10, ammo: 2 }, range: 8 },
  arc:       { cat: '防御', size: 1, time: 4, hp: 260, cost: { alloy: 8, circuit: 8, catalyst: 2 }, power: 40, range: 6.5, tech: 'arc' },
  repair:    { cat: '防御', size: 1, time: 3, hp: 160, cost: { iron: 15, circuit: 6, core: 1 }, power: 15, range: 8, tech: 'repair' },
  wall:      { cat: '防御', size: 1, time: 0.3, hp: 500, cost: { iron: 4 } },
  // Not directly buildable
  hq:        { size: 3, hp: 2000, cost: {}, hidden: true },
  relay:     { size: 2, hp: 800, cost: {}, power: 10, hidden: true },
}, COPY.buildings);

export const TECH = named({
  metallurgy: { cost: { data: 4 } },
  repair:     { cost: { data: 4, circuit: 10 } },
  ap:         { cost: { data: 6, alloy: 10 }, req: ['metallurgy'] },
  fastbelt:   { cost: { data: 5, alloy: 10 }, req: ['metallurgy'] },
  drone:      { cost: { data: 8, alloy: 10, circuit: 15 }, req: ['metallurgy'] },
  overclock:  { cost: { data: 6, catalyst: 4 } },
  arc:        { cost: { data: 8, catalyst: 4 }, req: ['metallurgy'] },
  purify:     { cost: { data: 15, catalyst: 6 }, req: ['metallurgy'] },
  salvager:   { cost: {}, auto: true },
}, COPY.tech);

// meta: growth between runs. Not for sale during a run; the station grants the level once that layer exists.
export const UPGRADES = named({
  bag:    { max: 3, cost: [{ data: 2, circuit: 5 }, { data: 4, circuit: 10 }, { data: 8, alloy: 10 }] },
  lung:   { meta: true, max: 3, cost: [{ data: 2, filter: 5 }, { data: 4, filter: 10 }, { data: 8, alloy: 10 }] },
  rifle:  { max: 3, cost: [{ data: 3, iron: 40 }, { data: 5, circuit: 15 }, { data: 9, alloy: 15 }] },
  armor:  { max: 3, cost: [{ data: 3, iron: 60 }, { data: 5, circuit: 15 }, { data: 9, alloy: 15 }] },
}, COPY.upgrades);

export const ENEMY = named({
  runner:  { hp: 32,   spd: 3.3, dmg: 7,  cd: 0.6, range: 0.9, armor: 0, r: 0.32, cost: 1, c: '#ff6b5e' },
  spitter: { hp: 55,   spd: 2.0, dmg: 12, cd: 1.6, range: 6.0, armor: 0, r: 0.38, cost: 2, c: '#b6e04a' },
  brute:   { hp: 260,  spd: 1.4, dmg: 38, cd: 1.2, range: 1.0, armor: 7, r: 0.55, cost: 5, c: '#c0563a' },
  boss:    { hp: 2600, spd: 1.7, dmg: 45, cd: 1.2, range: 1.4, armor: 5, r: 1.1, cost: 99, c: '#ff2fd0' },
}, COPY.enemies);

// Steps a hostile machine would rather walk than break through one tile of this. Open ground and belts cost 1. Whole numbers below 32.
export const DETOUR = { wall: 24, solid: 10 };

export const ZONES = [
  { rect: [[0, 0, 42, 72]],  adj: [1, 2],    drain: 0,   claimed: true },
  { rect: [[42, 0, 43, 36]], adj: [0, 2, 3], drain: 1.0, pad: [62, 11],  nests: [[79, 6]],
    dur: 40, kit: 'relay_kit', crates: 15,
    loot: { crate: { core: [0.55, 1, 1], data: [0.85, 1, 2], scrap: [0.7, 1, 2] }, safe: { core: [1, 2, 2], data: [1, 3, 4], scrap: [0.6, 2, 2] } } },
  { rect: [[42, 36, 43, 36]], adj: [0, 1, 3], drain: 1.3, pad: [62, 59], nests: [[79, 66]],
    dur: 50, kit: 'relay_kit', crates: 15,
    loot: { crate: { catalyst: [0.8, 1, 2], data: [0.8, 1, 2], core: [0.4, 1, 1] }, safe: { catalyst: [1, 3, 4], data: [1, 3, 4], core: [0.8, 1, 2] } } },
  { rect: [[85, 0, 35, 72]], adj: [1, 2],    drain: 1.8, pad: [104, 35], nests: [[114, 9], [114, 62]],
    dur: 60, kit: 'purifier', crates: 12,
    loot: { crate: { catalyst: [0.9, 2, 3], data: [0.9, 2, 3], core: [0.7, 1, 2] }, safe: { catalyst: [1, 4, 5], data: [1, 5, 6], core: [1, 2, 3] } } },
].map((z, i) => ({ ...COPY.zones[i], ...z }));

// Ruin nodes: 2x2 spots where a salvager can be placed.
export const NODES = [
  { x: 74, y: 19, zone: 1, item: 'core',     every: 16 },
  { x: 52, y: 7,  zone: 1, item: 'scrap',    every: 2.6 },
  { x: 55, y: 28, zone: 1, item: 'scrap',    every: 2.6 },
  { x: 72, y: 30, zone: 1, item: 'data',     every: 13 },
  { x: 53, y: 64, zone: 2, item: 'catalyst', every: 7 },
  { x: 74, y: 45, zone: 2, item: 'catalyst', every: 7 },
  { x: 55, y: 44, zone: 2, item: 'core',     every: 16 },
  { x: 72, y: 61, zone: 2, item: 'data',     every: 13 },
  { x: 97, y: 44, zone: 3, item: 'catalyst', every: 7 },
  { x: 111, y: 44, zone: 3, item: 'scrap', every: 2.6 },
];

// Ore ellipses: [oreType, cx, cy, rx, ry]; 1 iron, 2 copper, 3 coal
export const ORE_ITEM = [null, 'iron_ore', 'copper_ore', 'coal'];
export const PATCHES = [
  [1, 9, 25, 5.5, 4.5], [1, 28, 44, 4.5, 3.5], [2, 9, 46, 5, 4], [2, 29, 9, 4, 3], [3, 24, 21, 4.5, 3.5], [3, 22, 59, 4, 3],
  [1, 50, 24, 3.5, 3], [3, 66, 22, 3, 3], [2, 49, 53, 3.5, 3], [1, 64, 46, 3.5, 3],
];

export const GATES = [
  // x, y, w, h (carved openings)
  [40, 15, 5, 8], [40, 50, 5, 8], [59, 34, 8, 5], [82, 14, 6, 8], [82, 51, 6, 8],
];

// Sample yard: overrides for the first contaminated zone so that forge, gate, relay and snow share one screen.
export const YARD = {
  zones: { 1: { pad: [49, 18] } },
  nodes: { 0: { x: 74, y: 19 }, 1: { x: 54, y: 16 } },
  patches: [...PATCHES.slice(0, 6), [1, 47.6, 26, 3, 2], ...PATCHES.slice(7)],
  clear: [[44, 9, 20, 18]],                       // x, y, w, h carved open
  solid: [[52, 8, 3, 6], [58, 18, 3, 6], [46, 11, 1, 1], [55, 21, 1, 1]], // trams and lamp plinths
  crates: [[46.5, 23.5], [51.5, 15.5, true], [56.5, 13.5]],
  guards: [[54.5, 20], [51.5, 23], [48.5, 13.5]],
  rails: [52.5, 58.5],
  props: [['tram', 52, 8, 3, 6], ['tram', 58, 18, 3, 6], ['lamp', 46, 11], ['lamp', 55, 21], ['lamp', 41, 13], ['lamp', 41, 24]],
  conduit: [[31, 19.5], [50, 19.5], [50, 25], [62, 25]],
  view: [44, 18, 13, 9],                          // centre and half size of the paved yard
  spawn: [41.3, 19.6],
};

// Dressing for the full map. Trams block the way, everything else is painted ground.
export const SCENERY = {
  solid: [[57, 5, 3, 6], [69, 10, 3, 6]],
  props: [['tram', 57, 5, 3, 6], ['tram', 69, 10, 3, 6], ['lamp', 41, 13], ['lamp', 41, 24], ['lamp', 41, 48], ['lamp', 41, 59]],
  rails: [57.5, 69.5],
  brass: [[[18, 36], [31.5, 36], [31.5, 19], [85, 19]], [[63, 19], [63, 13]], [[31.5, 36], [31.5, 56.5], [44, 56.5]]],
};
// Shared by both layouts. teal: twin heating pipes of the greenhouse sector. core: heavy mains of the heat well.
export const PIPES = {
  teal: [[[44, 56.5], [85, 56.5]], [[63, 56.5], [63, 60]], [[49, 56.5], [49, 41], [81, 41], [81, 56.5]], [[49, 56.5], [49, 66.5], [79, 66.5], [79, 56.5]]],
  core: [[[85, 19], [96, 19], [96, 36], [105, 36]], [[85, 56.5], [96, 56.5], [96, 36]], [[105, 36], [105, 2]], [[105, 36], [105, 70]]],
  lamps: [['lamp', 85, 12], ['lamp', 85, 24], ['lamp', 85, 49], ['lamp', 85, 60], ['lamp', 58, 37], ['lamp', 67, 37]],
  beds: [[51, 38.6, 8, 1.6], [68, 38.6, 8, 1.6], [57, 42.4, 5, 1.8], [44.6, 58.6, 3.4, 5], [55, 61.6, 6, 3.4], [66, 61.6, 5, 3.4], [66.5, 58, 8, 2]],
  well: [105, 36], // centre of the heat well
};

// Strength of a shift by crew size: number of machines, contents of the crates, directions of a raid [least, most].
// Machines never get tougher. The values for two to four are provisional until several people can play.
export const SQUAD = { 1: { foes: 1, loot: 1, dirs: [1, 1] }, 2: { foes: 1.55, loot: 1.4, dirs: [1, 2] }, 3: { foes: 2.05, loot: 1.8, dirs: [2, 2] }, 4: { foes: 2.45, loot: 2.2, dirs: [2, 3] } };

// Live-tunable parameters (debug menu sliders): [default, min, max, step, label]
// Seconds of the arrival: brakes, engine off, cab door, headlights from the first glow to full, step out, boots on the ground, control.
// The engine sample rings out until off + 0.44, so the door waits for it. shut: how long the cab door takes to close behind the rig.
export const ARRIVAL = { gateOn:.52, gateLit:.78, approach:.92, brake:2.5, off:2.85, door:3.3, light:3.55, lit:4.1, step:3.85, land:4.6, ready:4.65, shut:.7, wait:1.5 };
export const BOOT = { snow:.13, hard:.108, brush:.03, overlap:.10, pan:.06, floor:.64, runGain:1.26, tail:.345 };
export const ARMS = { box:16, pistol:8, rifle:24, gap:.28, autoGap:.13, damage:13, reload:1.3, insert:.58, lock:1.08, reserve:10 };
export const GAIT = { base:5.6, loadBase:.35, loadSnow:.25, walk:2.8, run:5.2, stride:1.54, runStride:1.768, homeStride:1.6, jitter:.04, fade:.6, radius:5 };
export const TUNE_DEF = {
  sprint:       [1, 0, 1, 1, '封冬区冲刺'],
  waveInterval: [120, 20, 300, 5,   '波次间隔 (秒)'],
  waveStrength: [1, 0, 4, 0.1,      '波次强度'],
  heatFactor:   [1, 0, 4, 0.1,      '工业热度影响'],
  filterTank:   [45, 15, 180, 5,    '滤芯主仓 (秒)'],
  filterSpare:  [15, 5, 60, 5,      '每枚备用滤芯 (秒)'],
  filterDrain:  [1, 0, 4, 0.1,      '滤芯余量消耗'],
  filterFill:   [5, 1, 60, 1,       '滤芯恢复 (秒/秒)'],
  gunNoise:     [14, 0, 30, 1,      '枪声传播 (格)'],
  torchRange:   [11, 4, 24, 0.5,    '手电距离 (格)'],
  torchArc:     [50, 30, 360, 5,    '手电角度'],
  footGlow:     [1.5, 0, 6, 0.25,     '近身视野 (格)'],
  turretArc:    [140, 40, 360, 5,   '炮台扇形角度'],
  darkness:     [0.86, 0, 1, 0.02,  '暗处黑度'],
  windUp:       [1.5, 0, 4, 0.1,    '暗处首击前摇 (秒)'],
  alertGain:    [1, 0, 4, 0.1,      '警戒上升'],
  lootMult:     [1, 0.2, 5, 0.1,    '搜刮产出'],
  minerRate:    [1, 0.2, 8, 0.1,    '采矿速度'],
  craftSpeed:   [1, 0.2, 8, 0.1,    '加工速度'],
  beltSpeed:    [1, 0.3, 4, 0.1,    '传送带速度'],
  salvageRate:  [1, 0.2, 8, 0.1,    '拆解速度'],
  playerDmg:    [1, 0.1, 10, 0.1,   '玩家伤害'],
  turretDmg:    [1, 0.1, 10, 0.1,   '炮塔伤害'],
  enemyHp:      [1, 0.1, 5, 0.1,    '拆除机机身'],
  enemySpeed:   [1, 0.2, 3, 0.1,    '拆除机速度'],
  foeCount:     [0.9, 0.1, 2, 0.05, '拆除机数量'],
  helperLight:  [4, 2, 12, 0.5,     '护航浮灯照明半径 (格)'],
  helperReach:  [6, 2, 24, 1,       '护航浮灯离人距离 (格)'],
  helperRescue: [1, 0, 5, 1,        '护航浮灯重启次数'],
  helperDmg:    [4, 0, 30, 1,       '护航浮灯火力'],
  buildRange:   [10, 4, 40, 1,      '施工范围 (格)'],
  buildTime:    [1, 0, 4, 0.1,      '施工耗时'],
  crew:         [2, 1, 8, 1,        '施工浮机数量'],
  haulLoad:     [8, 3, 40, 1,       '浮机载货 (负重)'],
  haulSpeed:    [8, 2, 20, 1,       '浮机送货速度 (格/秒)'],
  mendRate:     [18, 0, 80, 2,      '浮机维修 (耐久/秒)'],
  stabTime:     [120, 5, 400, 5,    '区域稳固耗时 (秒)'],
};

// Defaults that changed after the version that wrote a save. Values set by hand in the debug menu are left alone.
export const RETUNED = { torchArc: 90, helperLight: 5, helperReach: 14 };

// Milestones. d says what counts as done, not how to do it: finding out is the game.
export const OBJECTIVES = [
  s => [s.stats.auto.iron || 0, 10],
  s => [s.stats.auto.copper || 0, 15],
  s => [s.power.supply > 0 ? 1 : 0, 1],
  s => [s.stats.auto.ammo || 0, 10],
  s => [s.countBuildings(b => b.type === 'gun' && b.nr + b.ar > 0), 2],
  s => [s.stats.manual.core || 0, 3],
  s => [s.stats.auto.circuit || 0, 10],
  s => [(s.stats.auto.relay_kit || 0) || s.kitCount('relay_kit') || (s.claimedCount() > 1 ? 1 : 0), 1],
  s => [s.claimedCount() - 1, 1],
  s => [s.lootAuto(), 5],
  s => [s.stats.auto.alloy || 0, 15],
  s => [s.claimedCount() - 1, 2],
  s => [(s.stats.auto.purifier || 0) || s.kitCount('purifier') || (s.won ? 1 : 0), 1],
  s => [s.won ? 1 : 0, 1],
].map((p, i) => ({ ...COPY.objectives[i], p, auto: [0, 1, 3, 6, 9, 10].includes(i) })); // auto: only goods that arrive on their own count
