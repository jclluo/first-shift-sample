import {open,sleep} from './browser.mjs';
import {writeFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const out='output/review/',url=new URL('../output/First-Shift-v0.3.8.html',import.meta.url).href;
mkdirSync(out,{recursive:true});
const run=async(mode,fn)=>{
 if(process.argv[2]&&!process.argv[2].split(',').includes(mode))return;
 const b=await open(url+(mode==='exit'?'':'?state=0')),j=b.js;
 const grab=async(n,X,Y,w,h,label,cols,rows,scale=1)=>j(`(()=>{
   if(!${n}){window.sheet38=document.createElement('canvas');sheet38.width=${cols*w*scale};sheet38.height=${rows*(h*scale+31)}}
   const g=sheet38.getContext('2d'),x=${n%cols*w*scale},y=${Math.floor(n/cols)*(h*scale+31)};
   g.drawImage(document.getElementById('game'),${X},${Y},${w},${h},x,y,${w*scale},${h*scale});
   g.fillStyle='#121e27';g.fillRect(x,y+${h*scale},${w*scale},31);g.fillStyle='#ffe3a9';g.font='bold 16px Consolas';g.fillText('${label}',x+12,y+${h*scale+21});
   g.strokeStyle='#273945';g.strokeRect(x+.5,y+.5,${w*scale-1},${h*scale+30});
 })()`);
 const save=async n=>writeFileSync(out+n+'.png',Buffer.from(await j("sheet38.toDataURL().split(',')[1]"),'base64'));
 const frame=()=>j('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
 try{
 await sleep(950);await j('FL.speed=0;window.s=FL.sim;window.p=s.player;window.g38=()=>{};true');
 if(mode!=='exit')await j('s.enemies=[];FL.cam.z=2;FL.toasts=[];Object.assign(p,{x:40.5,y:21.35});FL.cam.x=p.x+1.6;FL.cam.y=p.y-.4;true');
 await fn({j,b,grab,save,frame});assert.deepEqual(b.errors,[]);
 }finally{console.log(mode,b.errors.slice(0,1));await b.close()}
};
await run('pose',async({j,b,grab,save,frame})=>{
 for(let auto=0;auto<2;auto++){
  await j('s.up.rifle='+auto+';p.mag=s.magSize();p.shotT=-99;p.cd=0;p.reload=0;s.bullets=[];true');
  for(let i=0;i<8;i++){
    const a=-i*Math.PI/4;
    await j('p.ang='+a);await frame();
    await grab(i,484,237,430,330,['E','NE','N','NW','W','SW','S','SE'][i],4,2);
  }
  await save(auto?'33-rifle-8':'32-pistol-8');
 }
 for(let auto=0;auto<2;auto++){
  await j('s.up.rifle='+auto+';p.mag=s.magSize();p.cd=0;p.reload=0;s.bullets=[];s.in.ax=1;s.in.ay=0;s.in.tap=true;s.step();true');
  for(let i=0;i<3;i++){
   if(i)await j('s.step();s.step();true');await frame();
   const m=await j('[FL.view.muzzle,FL.view.tracer]');
   if(!i)assert.ok(Math.hypot(m[0].x-m[1].origin[0],m[0].y-m[1].origin[1])<.02);
   console.log(auto,i,m);
   await grab(auto*3+i,555,304,430,260,(auto?'RIFLE':'PISTOL')+'  +'+[0,33,67][i]+' ms',3,2);
  }
 }
 await save('34-fire-both');
 await j("s.up.rifle=0;p.mag=0;p.ammo=24;s.cmdReload();for(let i=0;i<39;i++)s.step();true");await sleep(350);
 await b.shot(out+'36-reloading.png');
});
await run('exit',async({j,b,grab,save,frame})=>{
 await j("document.querySelector('[data-act=scenario]').click()");await b.down('Space');await b.up('Space');await sleep(850);
 await j('window.s=FL.sim;window.p=s.player;FL.speed=0;true');
 for(let i=0;i<13;i++){
  const t=(46+i)/10;
  const at=await j('while(s.t+1e-6<'+t+')s.step();s.t');await frame();if(i===0)await sleep(280);
  assert.ok(Math.abs(at-t)<.001);await grab(i,294,239,444,422,t.toFixed(2)+' s',4,4);
 }
 await j("(()=>{const g=sheet38.getContext('2d');g.fillStyle='#121e27';g.fillRect(444,1359,1332,453);g.font='bold 32px Consolas';g.fillStyle='#ffe3a9';g.fillText('FIRST SHIFT    /    0.3.8    /    CAB EXIT',512,1533);g.font='24px Consolas';g.fillStyle='#c7d9e0';g.fillText('4.70 s   DOORWAY       5.46 s   GROUND       5.52 s   CONTROL',512,1600)})()");
 await save('35-dismount');
});
await run('drift',async({j,frame})=>{
 const info=await j(`(async()=>{
   const frame=()=>new Promise(done=>requestAnimationFrame(done)),results=[];
   s.claim(1);s.zones[1].stab=100;
   for(const [kind,load,run] of [['empty',0,false],['full',20,false],['sprint-empty',0,true],['sprint-full',20,true]]){
    let speed=0;
    let raw=0,pixels=0,N=0,frames=0;
    for(const dir of [1,-1]){
     s.enemies=[];s.drops=[];Object.assign(p,{x:dir>0?44:74,y:55.5,vx:0,vy:0,hp:100,air:s.maxAir(),filter:3,alert:0,alertStage:0,bag:{iron:load}});
     FL.cam.x=p.x+1.6;FL.cam.y=p.y-.4;await frame();
     const contacts=new Map();
     for(let i=0;i<(run?310:540);i++){
       Object.assign(s.in,{mx:dir,my:0,ax:dir,ay:0,sprint:run});s.step();await frame();
       if(i>=10){speed=Math.abs(p.vx);if(s.bagW()!==load||Math.abs(speed-(run?5.2:load?2.1:2.8))>.0001||Math.abs(p.y-55.5)>.0001||s.clean(p.x,p.y))throw Error(JSON.stringify([kind,s.bagW(),speed,p.x,p.y]))}
       for(const [side,q] of Object.entries(FL.view.soles)){
         const key=side+':'+q.since;if(!contacts.has(key))contacts.set(key,[]);
         const history=contacts.get(key);
         for(const v of history){
            raw=Math.max(raw,Math.hypot(q.x-v.x,q.y-v.y));
            pixels=Math.max(pixels,Math.hypot(q.pixel[0]-v.pixel[0],q.pixel[1]-v.pixel[1]));
         }
         history.push(q);frames++;
       }
     }
     N+=[...contacts.values()].filter(q=>q.length>2).length;
    }
    results.push({kind,load,speed,N,frames,raw,pixels});
   }return results
 })()`);
 console.log(info);writeFileSync('output/sole-drift-v038.json',JSON.stringify(info,null,2));
 for(const r of info)assert.ok(r.N>=10&&r.raw<=.08&&r.pixels<=.08);
});
