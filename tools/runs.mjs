// Finishes the game with the scripted player on several seeds: node tools/runs.mjs seed key=value ...
import { Sim } from '../src/sim.js'; import { playthrough } from '../test/bot.mjs';
const [seed, ...kv] = process.argv.slice(2), opt = Object.fromEntries(kv.map(q => q.split('='))), s = new Sim(+seed, '', +opt.squad || 1); delete opt.squad; for (const k in opt) s.tune[k] = +opt[k]; // squad=1..4 is the size of the shift
let log = [], err = ''; try { playthrough(s, m => log.push(m)); } catch (e) { err = e.message.slice(0, 260); }
const R = s.metrics.raids; console.log(`${kv.join(' ')} seed ${seed}: ${s.won ? 'WON' : 'FAIL'} ${Math.round(s.t / 60)} min, deaths ${s.metrics.deaths}, restarts ${s.stats.rescues || 0}, lost buildings ${s.stats.lostBuildings}, waves ${s.wave.n}, raids ${R.length} avg ${Math.round(R.reduce((a, r) => a + r.dur, 0) / Math.max(1, R.length))} s, air left ${R.filter(r => !r.died).map(r => r.air).join('/')}, trips ${R.reduce((a, r) => a + r.trips, 0)} ${err}`);
if (process.env.V) console.log(log.join('\n'));
