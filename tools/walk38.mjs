import {Sim,DT} from '../src/sim.js';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const rows=[];
for(const seed of [1337,42,7,101,2026])for(const z of [2,3]){
 const s=new Sim(seed),p=s.player;
 s.enemies=[];s.drops=[];
 for(let i=1;i<z;i++)s.zones[i].claimed=true;
 const list=s.crates.filter(c=>c.z===z).map(c=>{p.x=c.x;p.y=c.y;return {...c,...{dist:s.wayBack().dist}}}).sort((a,b)=>b.dist-a.dist);
 const c=list[0],path=[[c.x,c.y]];
 p.x=c.x;p.y=c.y;
 while(!s.clean(p.x,p.y)){
   let q=s.wayBack();p.x=q.x;p.y=q.y;path.push([p.x,p.y]);assert.ok(path.length<100);
 }
 p.filter=3;p.air=s.maxAir();p.airRef=s.airTotal();
 const step=()=>{s.t+=DT;s.updPlayer(DT)};
 function go(points,back=false){
  const t=s.t;
  for(const [x,y] of points){
   while(Math.hypot(x-p.x,y-p.y)>.12){
    if(back&&s.clean(p.x,p.y))return s.t-t;
    assert.ok(s.t-t<55,'route stalled '+[seed,z,p.x,p.y,x,y]);
    const d=Math.hypot(x-p.x,y-p.y);s.in.mx=(x-p.x)/d;s.in.my=(y-p.y)/d;step();
   }
  }
  return s.t-t;
 }
 const out=go([...path].reverse().slice(1));s.in.mx=s.in.my=0;
 s.in.use=true;const st=s.t;
 while(!s.stats.crates && s.t-st<4)step();s.in.use=false;assert.ok(s.stats.crates);
 s.drops=[];p.bag={iron:s.bagCap()};const work=s.t-st;
 const start=s.airTotal()/s.Z[z].drain;
 const back=go(path.slice(1),true);assert.ok(s.clean(p.x,p.y)&&p.hp===100);
 const warn=Math.max(22.5/s.Z[z].drain,c.dist/2.1*1.6+5);
 rows.push({seed,z,x:c.x,y:c.y,safe:c.safe,dist:c.dist,out,work,back,remaining:start-back,margin25:22.5/s.Z[z].drain-back,marginDynamic:warn-back});
}
const json=JSON.stringify(rows,(k,v)=>typeof v==='number'?+v.toFixed(2):v,2);
writeFileSync('output/walk-v038.json',json);console.table(JSON.parse(json));
