import {open,sleep} from './browser.mjs';
import {mkdirSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const base=new URL('../output/First-Shift-v0.3.8.html',import.meta.url).href;
const out='output/review/';mkdirSync(out,{recursive:true});
const mode=process.argv[2]||'all';
async function scene(key,query,play,opts={}){
 if(mode!=='all'&&!mode.split(',').includes(key))return;
 const b=await open(base+query,opts),j=b.js;
 const wait=async(expr,ms=10000)=>{const t=Date.now();while(!(await j(expr))){assert.deepEqual(b.errors,[]);if(Date.now()-t>ms)throw Error(expr);await sleep(24)}};
 const shot=async n=>{await sleep(165);await b.shot(out+n+'.png');console.log(n,await j('[+s.t.toFixed(3),p.mag,p.ammo,+p.x.toFixed(2),+p.y.toFixed(2),FL.modal]'));assert.deepEqual(b.errors,[])};
 const press=async c=>{await b.down(c);await b.up(c);await sleep(190)};
 const tick=async n=>{await j('for(let i=0;i<'+n+';i++)s.step(); true');await sleep(45)};
 try{await sleep(950);await j("window.s=FL.sim;window.p=s.player;true");await play({b,j,shot,press,tick,wait});assert.deepEqual(b.errors,[])}
 finally{console.log(key,b.errors.slice(0,1));await b.close()}
}
await scene('intro','',async({j,shot,wait,b})=>{
 const [x,y]=await j("(()=>{let r=document.querySelector('[data-act=scenario]').getBoundingClientRect();return [r.x+10,r.y+10]})()");
 await b.mouse('mousePressed',x,y,'left');await b.mouse('mouseReleased',x,y,'left');
 await wait("!FL.modal && !!FL.sim.player.enter");await j("window.s=FL.sim;window.p=s.player;true");
 for(const [t,n] of [[1,'01-black'],[3.58,'02-door-crack'],[3.93,'03-door-open'],[4.59,'04-headlights'],[5.20,'05-step-out']]){
   await j('FL.speed=1;window.stopAt='+t+';new Promise(done=>{function check(){if(!p.enter||p.enter.t>=stopAt){FL.speed=0;done(true)}else requestAnimationFrame(check)}check()})');
   await shot(n);
 }
 await j('FL.speed=1');await wait('!p.enter&&FL.cam.z<1.27');await shot('06-control');
});
await scene('field','?state=0',async({b,j,shot,press,tick,wait})=>{
 await j("s.enemies=[];FL.speed=0;FL.cam.z=2;FL.toasts=[];true");
 for(const [x,y,n] of [[1180,476,'07-east'],[350,476,'08-west'],[700,120,'09-north'],[700,755,'10-south']]){
  await b.mouse('mouseMoved',x,y);await sleep(70);await tick(1);await shot(n);
 }
 const click=async()=>{await b.mouse('mousePressed',1090,476,'left');await b.mouse('mouseReleased',1090,476,'left');await tick(1)};
 for(let k=1;k<=8;k++){await click();assert.equal(await j('p.mag'),8-k);if(k===1)await shot('11-fire');if(k<8)await tick(18)}
 await j("p.ammo=0;true");await tick(8);await shot('13-empty');await j('p.ammo=256;true');await press('KeyR');await tick(39);await shot('12-reload');await tick(39);
 assert.deepEqual(await j('[p.mag,p.ammo]'),[8,248]);await shot('23-ammo');
 await press('KeyT');await j("document.querySelector('[data-act=up][data-v=rifle]').scrollIntoView({block:'center'})");await shot('24-upgrade');await press('KeyT');
 await press('Tab');await shot('25-bag');
  const hasNote=()=>j("document.body.innerText.includes('一盒等于 16 发')");
  assert.equal(await hasNote(),false);await j("p.bag.ammo=1;true");await sleep(400);assert.equal(await hasNote(),true);
  await j("delete p.bag.ammo;true");await press('Tab');await press('KeyH');await shot('26-keys');await press('KeyH');
 await j("Object.assign(p,{x:43.5,y:55.5});FL.cam.x=p.x+1.6;FL.cam.y=p.y-.4;true");
 await b.down('KeyD');await b.mouse('mouseMoved',1140,476);await sleep(100);
 let last;for(const run of [false,true]){
  if(run){await b.down('ShiftLeft',8);await sleep(75)}
  for(let i=0;i<4;i++){
   const info=await j("new Promise((done)=>{const prev=FL.view.contact;const t0=s.t;function check(){if(s.t>t0+1.3){done(null);return}if(FL.view.contact!==prev){FL.speed=0;done(FL.view.contact)}else{s.step();requestAnimationFrame(check)}}check()})");
   console.log('contact',info);assert.ok(info && info.snow && info.t!==last?.t && info.side!==last?.side);last=info;assert.equal(info.sprint,run);await shot((15+4*Number(run)+i)+'-'+(run?'sprint':'walk')+'-'+(i+1));
  }
 }
 await b.up('KeyD');await b.up('ShiftLeft');
 await j("s.claim(1);p.vx=p.vy=0;p.x=41.3;p.y=19.6;FL.cam.x=42.9;FL.cam.y=19.2;true");await press('KeyT');await j("document.querySelector('[data-act=up][data-v=rifle]').click()");await press('KeyT');await press('KeyR');await tick(80);assert.equal(await j('p.mag'),24);await shot('14-rifle');
});
for(const [w,h,dpr] of [[1366,768,1],[1920,1080,2]])await scene('hud','?state=0',async({j,shot,press,wait})=>{
  await shot((dpr===1?'30-':'31-')+'hud-'+w+'x'+h+'-'+dpr+'x');
  await j("FL.speed=0;Object.assign(p,{x:48.5,y:55.5,airStage:2,air:18,filter:0});true");
  await wait("document.querySelector('#evac').innerText.includes('返程耗时逼近，准备撤离')&&!document.querySelector('#evac').hidden");
  const fits=async expr=>{
    const dims=await j("(()=>{const el="+expr+";el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect();return [el.scrollWidth,el.clientWidth,el.scrollHeight,el.clientHeight,r.x,r.right,r.y,r.bottom]})()");
    console.log('fit',w,dims);const [sw,cw,sh,ch,left,right,top,bottom]=dims;
    assert.ok(sw<=cw+1&&sh<=ch+1&&cw>0&&left>=0&&right<=w+1&&top>=0&&bottom<=h+1);
  };
  await fits("document.querySelector('#evac')");await press('KeyH');
  await fits("[...document.querySelectorAll('.lg')].find(el=>el.innerText.includes('收到返程预警就动身'))");
},{w,h,dpr});
await scene('film','',async({j,wait,b,press})=>{
 const save=readFileSync('tmp/prewin.json','utf8');
 await j('localStorage.setItem("first-shift-save-v037-study",'+JSON.stringify(save)+');location.reload();true');await sleep(1400);await wait('!!window.FL');
 await j("document.querySelector('[data-act=continue]').click()");await press('Space');await wait('FL.sim.won');await wait('!!document.querySelector("#reportFilm")');
 for(const [t,n] of [[10.4,'27-bay'],[21.32,'28-bell-black'],[23.5,'29-handover']]){
  await wait('+reportFilm.dataset.at>='+t,20000);console.log(n,await j('[reportFilm.dataset.at,handoff.hidden,skipFilm.hidden]'));
  if(t===23.5){
    await wait('!handoff.hidden || document.querySelector("#endingTrailer")?.currentTime>0');
    if(await j('handoff.hidden'))await press('Space');
    await wait('!handoff.hidden&&skipFilm.hidden');await sleep(560);
  }else assert.ok(await j('handoff.hidden'));
  await b.shot(out+n+'.png');
 }
 console.log(await j('handoff.innerText'));await j("document.querySelector('#handoff [data-act=replay]').click()");await sleep(750);await press('Escape');assert.ok(await j('!handoff.hidden&&skipFilm.hidden'));
});
