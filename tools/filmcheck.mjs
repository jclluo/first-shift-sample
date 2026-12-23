import {open,sleep} from './browser.mjs';
import assert from 'node:assert/strict';
const b=await open(new URL('../dist/index.html?state=2',import.meta.url).href,{w:1440,h:900}),j=b.js,key=async c=>{await b.down(c);await b.up(c);await sleep(180)};
const click=sel=>j("document.querySelector("+JSON.stringify(sel)+").click()");
async function check(){
 await sleep(900);
 console.log('trigger',await j("(()=>{const s=FL.sim;s.cheat.god=true;s.stats.manual.core=4;s.stats.auto.core=3;s.claim(2);s.claim(3);return [s.won,s.stats.handover,FL.modal]})()"));
 await sleep(2300);assert.ok(!await j("!!document.querySelector('#reportFilm')"));await sleep(1400);
 for(const ts of [0.4,5.2,7.5,10.2,12.5,14.2,18.8,20.2,22.9]){
  let t=0;for(let i=0;i<110;i++){t=Number(await j("document.getElementById('reportFilm')?.dataset.at||0"));if(t>=ts)break;await sleep(80)}
  console.log(ts,t,b.errors.slice(0,1));assert.ok(t>=ts);await b.shot('screenshots/pv'+ts+'.png')
 }
 await sleep(1150);let txt=await j("document.querySelector('#handoff').innerText");console.log(txt);assert.match(txt,/7 枚/);assert.match(txt,/2,317/);
 await click('#handoff [data-act=replay]');await sleep(650);
 const visible=await j("[!reportFilm.hidden,!skipFilm.hidden,handoff.hidden,+reportFilm.dataset.at>0,+reportFilm.dataset.at<4,reportFilm.getBoundingClientRect().width>100]");
 assert.deepEqual(visible,[true,true,true,true,true,true]);console.log('replay visible and advancing',visible);
 await key('Escape');
 assert.equal(await j("document.querySelector('#handoff').hidden"),false);
 await click('#handoff [data-act=close]');await key('KeyH');await click('#sheet [data-act=replay]');await sleep(650);assert.equal(await j("!reportFilm.hidden&&handoff.hidden&&!skipFilm.hidden&&+reportFilm.dataset.at>0"),true);await click('#skipFilm');
 assert.equal(await j("document.querySelector('#handoff').innerText"),txt);
 await click('#handoff [data-act=close]');assert.equal(await j("FL.modal"),null);assert.deepEqual(b.errors,[]);console.log('PV ok')
}
try{await check()}finally{console.log('errors',b.errors.slice(0,2));await b.close()}