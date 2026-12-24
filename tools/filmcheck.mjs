import {open,sleep} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Sim} from '../src/sim.js';
import {playthrough} from '../test/bot.mjs';
const admin=process.argv.includes('--admin'),release=process.argv.includes('--release');
assert.ok(!(admin&&release),'Choose either --admin or --release');
const url=new URL(admin?'../output/First-Shift-v0.4.4-admin.html':release?'../output/First-Shift-v0.4.4.html':'../dist/index.html?state=2',import.meta.url).href;
const missing=process.argv.includes('--missing');
const readme=new URL('../README.md',import.meta.url);
const link=readFileSync(readme,'utf8').match(/\]\(([^)]+\.mp4)\)/);
assert.ok(link,'README must link to the trailer');
const local=new URL('first-shift-pv.mp4',url);
const fallback=process.argv.includes('--fallback');
if(!missing) {
 const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
 assert.ok(existsSync(new URL('first-shift-pv-h264.mp4',url)));
 const hash=digest(new URL(link[1],readme));
 assert.equal(digest(local),hash,'README and offline trailer must match');
 console.log('Trailer SHA-256',hash);
}
const b=await open(url,{w:1440,h:900,waitForGame:false}),j=b.js,key=async c=>{await b.down(c);await b.up(c);await sleep(180)};
const click=sel=>j("document.querySelector("+JSON.stringify(sel)+").click()");
async function loadLastDefense(){
 const sim=new Sim(42),step=sim.step;
 let save;
 sim.step=function(dt){
   const d=this.zones[3].deploy;
   if(d&&d.dur-d.t<1&&!save)save=this.serialize();
   step.call(this,dt);
 };
 playthrough(sim,()=>{});
 assert.ok(sim.won&&save);
 const saveKey=admin?'first-shift-admin-v043':'first-shift-save-v037-study';
 await j('localStorage.setItem('+JSON.stringify(saveKey)+','+JSON.stringify(save)+');true');
 await b.send('Page.navigate',{url});
 await b.waitFor('!!document.querySelector("[data-act=continue]")&&!document.getElementById("boot")','saved game');
 await click('[data-act=continue]');
 await b.waitFor('document.body.classList.contains("dive")||document.getElementById("modal").hidden','resume');
 await key('Space');
 await b.waitFor('document.getElementById("modal").hidden','entered game',400);
 return sim.stats.handover.cores;
}
async function check(){
 await b.waitFor('!document.getElementById("boot")&&!!document.getElementById("sheet")','game');
 if(missing||fallback) {
   await b.send('Network.enable');
   await b.send('Network.setBlockedURLs',{urls:missing?['*first-shift-pv*.mp4']:['*first-shift-pv.mp4']});
 }
 const dev=await j('!!window.FL');
 let cores=7;
 if(admin)assert.ok(dev && await j('document.title.includes("本地管理员")'),'admin build');
 if(dev&&!admin){
   await b.waitFor('!FL.modal','yard');
   await j("(()=>{const s=FL.sim;s.cheat.god=true;s.stats.manual.core=4;s.stats.auto.core=3;s.claim(2);s.claim(3)})()");
   await sleep(2100);assert.ok(!await j("!!document.querySelector('#endingTrailer')"));
 }else cores=await loadLastDefense();
 const playing='document.getElementById("endingTrailer")?.currentTime>0.1 && !endingTrailer.paused && handoff.hidden';
 const settled='!!document.querySelector("#handoff")&&!document.querySelector("video")&&!handoff.hidden&&skipFilm.hidden';
 if(!missing){
   await b.waitFor(playing,'automatic trailer',300);
   assert.ok(await j('skipFilm.hidden && !document.getElementById("reportFilm")'));
   await key('Space'); await key('Escape'); await click('#skipFilm');
   assert.ok(await j(playing),'automatic playback is locked');
   await j('endingTrailer.pause()');
   await b.waitFor(playing,'resume after media pause');
   if (fallback) assert.ok(await j("endingTrailer.currentSrc.endsWith('-h264.mp4')"));
   const info=await j('[endingTrailer.videoWidth,endingTrailer.videoHeight,endingTrailer.duration,endingTrailer.muted]');
   console.log('trailer',info);
   assert.deepEqual(info.slice(0,2),[1280,720]);assert.ok(Math.abs(info[2]-114.286)<.1);
   await j('endingTrailer.addEventListener("ended",()=>window.playedToEnd=true,{once:true})');
   if(!process.argv.includes('--full'))await j('endingTrailer.currentTime=endingTrailer.duration-1');
 }
 await b.waitFor(settled,'docket',process.argv.includes('--full')?2600:300);
 if(!missing)assert.ok(await j('window.playedToEnd'),'native ended event');
 const txt=await j("handoff.innerText");assert.ok(txt.includes(cores+' 枚'));assert.match(txt,/2,317/);
 if(!missing)for(const code of ['Space','Escape','button']){
   await click('#handoff [data-act=replay]');
   await b.waitFor(playing+'&&!skipFilm.hidden','replayed trailer');
   if(code==='button')await click('#skipFilm');else await key(code);
   assert.ok(await j(settled));
   assert.equal(await j("handoff.innerText"),txt);
 }
 if(!missing){
   await click('#handoff [data-act=close]');await key('KeyH');await click('#sheet [data-act=replay]');
   await b.waitFor(playing+'&&!skipFilm.hidden','H replay');await click('#skipFilm');
   assert.equal(await j("document.querySelector('#handoff').innerText"),txt);
 }
 await click('#handoff [data-act=close]');assert.ok(await j("document.getElementById('modal').hidden"));assert.deepEqual(b.errors,[]);console.log('PV ok')
}
try{await check()}finally{console.log('errors',b.errors.slice(0,2));await b.close()}
