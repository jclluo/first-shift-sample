import {open,sleep} from './browser.mjs';
import assert from 'node:assert/strict';
const b=await open(new URL('../output/First-Shift-v0.3.8.html?state=0',import.meta.url).href),j=b.js;
async function until(expr){const t=Date.now();while(!await j(expr)){if(Date.now()-t>14000)throw Error(expr);assert.deepEqual(b.errors,[]);await sleep(15)}}
async function move(k,cond){await b.down(k);await until(cond);await b.up(k);await sleep(180)}
const state=async n=>console.log(n,await j('[s.t,p.x,p.y,p.bag,s.bagW(),p.hp,s.airTotal(),s.stats.crates,p.sprinting,s.clean(p.x,p.y)]'));
try{
 await j('window.s=FL.sim;window.p=s.player;s.enemies=[];p.bag.iron=11;p.hand.iron=11;true');
 await sleep(930);await state('yard');
 await move('KeyW','p.y<16.3');await move('KeyD','p.x>=51.22');
 assert.ok(await j("s.useTarget()?.o.safe"));await state('safe');
 await move('KeyE','s.stats.crates===1');await sleep(400);await state('picked');
 assert.ok(await j('s.bagW()===s.bagCap()'));
 await b.down('KeyA');await until('p.x<49');assert.ok(await j('!p.sprinting && Math.abs(p.vx+2.1)<.01'));await until('s.clean(p.x,p.y)');await b.up('KeyA');await sleep(200);await state('home');
 await move('KeyD','p.x>=49');await j("window.foe=s.spawnEnemy('runner',p.x+4.25,p.y,'sleep');true");
 await b.down('ShiftLeft',8);await b.down('KeyA',8);await until("p.sprinting&&foe.mode!=='sleep'&&p.vx<-5.1");
 await state('sprint');await until('s.clean(p.x,p.y)');await b.up('KeyA');await b.up('ShiftLeft');await state('escaped');assert.ok(await j('!p.dead&&p.hp>0'));assert.deepEqual(b.errors,[]);
}finally{console.log(b.errors.slice(0,1));await b.close()}
