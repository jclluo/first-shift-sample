import {open,sleep} from './browser.mjs';
import assert from 'node:assert/strict';
import {Sim} from '../src/sim.js';
import {playthrough} from '../test/bot.mjs';
const s=new Sim(42);playthrough(s,()=>{});assert.equal(s.won,true);
const d=s.stats.handover;console.log('final accounting',d);
const b=await open(new URL('../dist/index.html',import.meta.url).href,{w:1440,h:900}),j=b.js,key=async c=>{await b.down(c);await b.up(c);await sleep(170)};
try{
 await j('localStorage.setItem("first-shift-save-v037-study",'+JSON.stringify(s.serialize())+');true');
 await j("document.querySelector('#sheet [data-act=begin]').click()");
 await key('Space');await sleep(700);await key('Space');await sleep(1800);
 await j("document.querySelector('[data-act=menu]').click()");await sleep(1350);
 await j("document.querySelector('#sheet [data-act=continue]').click()");
 await key('Space');await sleep(420);await key('KeyH');await sleep(400);
 console.log(await j("[FL.modal,FL.sim.stats.handover]"));
 await j("document.querySelector('#sheet [data-act=replay]').click()");
 await sleep(650);await key('Escape');await sleep(440);
 const txt=await j("document.getElementById('handoff').innerText");console.log(txt.slice(0,115));assert.ok(txt.includes(d.cores+' 枚'));assert.ok(txt.includes(Math.floor(d.elapsed/60)+':'+('0'+d.elapsed%60).slice(-2)));await b.shot('screenshots/actual-end.png');assert.deepEqual(b.errors,[]);
}finally{console.log(b.errors.slice(0,1));await b.close()}