import {Sim} from '../src/sim.js';
import {playthrough} from '../test/bot.mjs';
import {writeFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
mkdirSync('tmp',{recursive:true});
const s=new Sim(42),step=s.step;let snapshot;
s.step=function(dt){
 const d=this.zones[3].deploy;
 if(d&&d.dur-d.t<1&&!snapshot)snapshot=this.serialize();
 step.call(this,dt);
};
playthrough(s,()=>{});assert.ok(s.won&&snapshot);writeFileSync('tmp/prewin.json',snapshot);console.log(s.stats.handover);
