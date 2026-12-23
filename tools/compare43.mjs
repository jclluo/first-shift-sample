// Local, deterministic comparison. No snapshots or game files are written.
import { existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { parseArgs } from 'node:util';

const roots = {
  '0.4.2': new URL('../../first-shift-v042/', import.meta.url),
  '0.4.3': new URL('../', import.meta.url)
};
async function load(version) {
  const src = path => new URL(path, roots[version]);
  const files = ['src/sim.js', 'src/data.js', 'test/bot.mjs'];
  const missing = files.filter(path => !existsSync(src(path)));
  if (missing.length) throw Error(version + ' missing ' + missing.join(', '));
  const [{ Sim, DT }, { TUNE_DEF }, { playthrough }] = await Promise.all(files.map(path => import(src(path))));
  if (version === '0.4.3' && (typeof Sim.prototype.routeVia !== 'function' ||
      typeof Sim.prototype.wrecking !== 'function' || TUNE_DEF.foeCount?.[0] !== .9))
    throw Error('Expected v0.4.3 rules (routeVia, wrecking, foeCount)');
  return { Sim, DT, playthrough };
}

function campaign({ Sim, playthrough }, seed) {
  let turrets = 0, stage = 'start', reason = '';
  class Trial extends Sim {
    hurtBuilding(b, ...args) {
      const before = this.stats.lostBuildings;
      const result = super.hurtBuilding(b, ...args);
      if (this.stats.lostBuildings > before && (b.type === 'gun' || b.type === 'arc')) turrets++;
      return result;
    }
    step(...args) {
      if (this.t >= 7200) throw Error('2h simulation limit');
      return super.step(...args);
    }
  }
  const s = new Trial(seed);
  try {
    playthrough(s, msg => { if (msg.startsWith('[')) stage = msg; });
    if (!s.won) reason = 'bot ended without victory';
  } catch (err) {
    if (!/^(HQ lost at |timeout waiting for |plans left: |build |no route |could not claim zone |2h simulation limit)/.test(err.message)) throw err;
    reason = err.message;
  }
  return { won: !!s.won, seconds: Math.round(s.t), turrets, buildings: s.stats.lostBuildings,
    botRouteStop: reason.startsWith('no route '),
    reason: reason && stage + ' / ' + reason };
}

// The campaign bot does not build walls. Send the same group through a separate
// symmetric two-gate field. Sample each enemy only on its first centre crossing.
function gates({ Sim, DT }, seed) {
  const s = new Sim(seed);
  s.rock.fill(0);
  s.enemies = []; s.crates = []; s.drops = [];
  Object.assign(s.cheat, { noWaves: true, god: true, air: true });
  s.tune.alertGain = 0;
  Object.assign(s.player, { x: 60.5, y: 50.5 });
  const gate = y => y >= 46 && y < 48 ? 'upper' : y >= 53 && y < 55 ? 'lower' : null;
  for (let y = 36; y < 65; y++) if (!gate(y)) s.put('wall', 64, y).hp = 1e9;
  // Keep spawn jitter independent of either simulation's RNG consumption.
  let state = seed;
  const jitter = () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 2**32 - .5) * .6;
  const pending = new Set();
  for (let i = 0; i < 16; i++) {
    const e = s.spawnEnemy(i % 4 === 3 ? 'brute' : 'runner',
      68 + Math.floor(i / 4) + jitter(), 49 + i % 4 + jitter(), 'hunt');
    if (!e) throw Error('Cannot spawn gate probe');
    pending.add(e);
  }
  const counts = { upper: 0, lower: 0, throughWall: 0, aroundEnd: 0, peak2s: 0 };
  const arrivals = { upper: [], lower: [] };
  for (let i = 0; pending.size && i < Math.round(25 / DT); i++) {
    for (const e of pending) s.remember(e, 60.5, 50.5, false);
    s.step(DT);
    for (const e of pending) if (e.x <= 64.5) {
      const side = gate(e.y);
      counts[side || (e.y < 36 || e.y >= 65 ? 'aroundEnd' : 'throughWall')]++;
      if (side) {
        const times = arrivals[side];
        times.push(i);
        while ((i - times[0]) * DT >= 2) times.shift();
        counts.peak2s = Math.max(counts.peak2s, times.length);
      }
      pending.delete(e);
    }
  }
  const n = counts.upper + counts.lower;
  return { ...counts, noCross: pending.size, busiestShare: n >= 2 ? Math.max(counts.upper, counts.lower) / n : null };
}

async function main() {
  const { values } = parseArgs({ options: {
    baseline: { type: 'boolean' }, seeds: { type: 'string' }, jobs: { type: 'string' }
  } });
  const seeds = values.seeds?.split(',').map(Number) ?? [...Array.from({length:15}, (_, i) => i + 1), 42, 1337];
  const jobs = Number(values.jobs ?? Math.min(4, availableParallelism()));
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 16 || new Set(seeds).size !== seeds.length ||
      seeds.some(x => !Number.isSafeInteger(x) || x < 1)) throw Error('Use --jobs=1..16 and distinct positive --seeds=7,42,1337');
  const versions = values.baseline ? ['0.4.2'] : Object.keys(roots);
  for (const version of versions) await load(version);
  const tasks = seeds.flatMap(seed => versions.map(version => ({ version, seed })));
  const rows = new Array(tasks.length);
  let next = 0;
  async function run() {
    while (next < tasks.length) {
      const i = next++;
      rows[i] = await new Promise((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url), { workerData: tasks[i] });
        worker.once('message', resolve);
        worker.once('error', reject);
        worker.once('exit', code => reject(Error('Trial exited without result: ' + code)));
      });
      console.error('finished', rows[i].version, rows[i].seed, rows[i].won ? 'won' : 'stopped');
    }
  }
  await Promise.all(Array.from({length:Math.min(jobs,tasks.length)}, run));
  const totals = versions.map(version => {
    const trials = rows.filter(r => r.version === version);
    const sum = key => trials.reduce((n, r) => n + Number(r[key]), 0);
    const comparable = trials.filter(r => r.busiestShare !== null);
    const passed = comparable.reduce((n,r) => n + r.upper + r.lower, 0);
    return { version, trials: trials.length, won: sum('won'), turrets: sum('turrets'), buildings: sum('buildings'),
      upper: sum('upper'), lower: sum('lower'), throughWall: sum('throughWall'), aroundEnd: sum('aroundEnd'),
      noCross: sum('noCross'), peak2s: Math.max(...trials.map(r=>r.peak2s)), comparable: comparable.length,
      busiestShare: passed ? comparable.reduce((n,r) => n + Math.max(r.upper,r.lower), 0) / passed : null };
  });
  // Match campaign seeds across versions. Keep combat losses and gate trials intact.
  const excluded = new Set(rows.filter(r => r.botRouteStop).map(r => r.seed));
  const comparableCampaign = versions.map(version => {
    const trials = rows.filter(r => r.version === version && !excluded.has(r.seed));
    const sum = key => trials.reduce((n, r) => n + Number(r[key]), 0);
    return { version, trials: trials.length, won: sum('won'), turrets: sum('turrets'), buildings: sum('buildings') };
  });
  console.log(JSON.stringify({ totals, comparableCampaign, excludedBotSeeds: [...excluded], rows }, null, 2));
}

if (isMainThread) {
  await main();
} else {
  const { version, seed } = workerData, game = await load(version);
  parentPort.postMessage({ version, seed, ...campaign(game, seed), ...gates(game, seed) });
}
