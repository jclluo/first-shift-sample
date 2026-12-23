import {open,sleep} from './browser.mjs';
import assert from 'node:assert/strict';
const b=await open(new URL('../output/First-Shift-v0.3.8.html',import.meta.url).href,{w:1600,h:900}),j=b.js,key=async c=>{await b.down(c);await b.up(c);await sleep(130)};
try{
 await key('Enter'); await key('Space');await sleep(450);await key('Space');await sleep(550);
 await j('FL.sim.skipEntry()');
 await key('KeyH');assert.ok(await j("document.querySelector('#sheet').innerText.includes('1.5 格')"));await key('KeyH');
 await key('KeyC');assert.equal(await j("FL.sim.torch().r"),6.5);await key('KeyV');assert.equal(await j("FL.sim.torch()"),null);await key('KeyV');await key('KeyC');
 const snap=async(f,code)=>{console.log(f,await j(code+';[p.x,p.y,s.enemies.map(e=>s.grade(e))]'));await sleep(270);await b.shot('screenshots/'+f+'.png')};
 await snap('A-Light',`window.s=FL.sim;window.p=s.player;FL.zoom=0;FL.speed=0;FL.g=null;FL.toasts=[];
 Object.assign(p,{x:54.5,y:61.5,ang:0,air:45});Object.assign(FL.cam,{x:54.5,y:61.5,z:1.69});s.enemies=[];s.crates=[];s.drops=[];s.helper.on=false;p.cd=0;
 s.learnDisc(54.5,61.5,12);s.spawnEnemy('brute',59.5,61.2,'hunt');s.spawnEnemy('spitter',63.5,60.3,'hunt');s.spawnEnemy('runner',60.5,63.85,'hunt');s.spawnEnemy('runner',52,62.5,'hunt');s.spawnEnemy('runner',53.4,61.9,'hunt');s.enemies.forEach(e=>{e.hp*=.8;e.locked=true;e.phase='engage'})`);
 await snap('A-Flash',"Object.assign(s.in,{fire:true,ax:1,ay:0});s.step();s.in.fire=false");
 await snap('A-Search',`s.enemies=[];s.crates=[{id:707,z:2,x:55.8,y:62.25,safe:true}];Object.assign(s.in,{ax:-1,ay:0,use:true,fire:false});for(let i=0;i<36;i++)s.step();s.spawnEnemy('runner',52.5,61.5,'hunt')`);
 console.log(await j('[p.ang,p.use,s.t]'));assert.deepEqual(b.errors,[]);
}finally{console.log(b.errors.slice(0,3));await b.close()}