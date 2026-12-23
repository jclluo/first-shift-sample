// Local merge check. Never publish or start a server.
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Sim } from '../src/sim.js';
import { TUNE_DEF } from '../src/data.js';

const root = fileURLToPath(new URL('../',import.meta.url));
const missing = [];
if (typeof Sim.prototype.routeVia !== 'function') missing.push('src/sim.js (routeVia)');
if (TUNE_DEF.foeCount?.[0] !== .9) missing.push('src/data.js (foeCount)');
if (!existsSync(join(root,'test/rules43.test.mjs'))) missing.push('test/rules43.test.mjs');
if (missing.length) {
  console.error('Incomplete v0.4.3 merge:',missing.join(', '));
  process.exit(1);
}
const tmp=join(root,'work','verify43');
mkdirSync(tmp,{recursive:true});
const run = (...args) => execFileSync(process.execPath,args,{
  cwd:root,stdio:'inherit',env:{...process.env,TMP:tmp,TEMP:tmp,TMPDIR:tmp}
});
run('--test',...readdirSync(join(root,'test')).filter(n=>n.endsWith('.test.mjs')).sort().map(n=>'test/'+n));
run('build.mjs');
run('build.mjs','--admin');
run('build.mjs','--release');
run('tools/check.mjs','work/integrated','--only=v043,opening,arrive','--integrated');
run('tools/release-smoke.mjs');
console.log('v0.4.3 integrated checks passed');
