import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DT } from '../src/sim.js';
import { makeGuided } from '../src/scenario.js';
import { ARMS } from '../src/data.js';
const tick=(s,n=1)=>{for(let i=0;i<n;i++)s.updPlayer(DT)};
function field(){
 const s=new Sim(42); s.rock.fill(0);s.enemies=[];s.drops=[];
 Object.assign(s.player,{x:52,y:23,ammo:16});return s;
}
test('semi-auto trigger, 280 ms lockout, dry fire and 1.3 s partial reload',()=>{
 const s=field(),p=s.player;
 s.in.fire=true;tick(s,60);assert.equal(p.mag,7);assert.equal(s.bullets[0].dmg,13);
 s.in.fire=false;tick(s);s.in.fire=true;tick(s);
 s.in.fire=false;tick(s,15);s.in.fire=true;tick(s);assert.equal(p.mag,6);
 s.cmdReload();tick(s,77);assert.equal(p.mag,6);tick(s);assert.equal(p.mag,8);assert.equal(p.ammo,14);
 p.mag=p.ammo=0;s.in.tap=true;tick(s);assert.equal(s.bullets.length,2);
 p.bag.ammo=1;s.cmdReload();tick(s,78);assert.equal(p.mag,8);assert.equal(s.reserve(),8);
});
test('first upgrade requires district one, held fire and partial box in rifle',()=>{
 const s=field(),p=s.player;s.stock.data=12;
 assert.ok(s.cmdUpgrade('rifle'));assert.equal(s.stock.data,12);s.claim(1);
 assert.equal(s.cmdUpgrade('rifle'),null);assert.equal(s.magSize(),24);
 s.cmdReload();tick(s,78);assert.equal(p.ammo,0);assert.equal(p.mag,24);
 s.in.fire=true;tick(s,60);assert.ok(p.mag<=17);
});
test('migration converts spare boxes once and conserves loaded rounds for each rig',()=>{
 const s=field();s.join();const old=JSON.parse(s.serialize());delete old.rounds;
 old.tune.helperDmg=6;for(const p of old.players)Object.assign(p,{mag:21,ammo:5});
 const a=Sim.load(JSON.stringify(old));assert.equal(a.tune.helperDmg,4);
 for(const p of Sim.load(a.serialize()).players)assert.deepEqual([p.mag,p.ammo],[8,93]);
 old.up.rifle=1;const b=Sim.load(JSON.stringify(old));assert.equal(b.magSize(),24);assert.equal(b.player.ammo,80);
});
test('walk, load, sprint, sprint noise, fallback and distance warning',()=>{
 const s=field(),p=s.player; s.in.mx=1;tick(s,10);assert.equal(p.vx,2.8);
 p.bag.iron=s.bagCap();tick(s,10);assert.ok(Math.abs(p.vx-2.1)<1e-6);
 assert.ok(Math.abs(s.airInfo().back*2.1-s.wayBack().dist)<1e-6);
 const e=s.spawnEnemy('runner',p.x+4.6,p.y,'sleep');s.in.sprint=true;tick(s,5);assert.equal(p.vx,5.2);assert.notEqual(e.mode,'sleep');
 s.tune.sprint=0;p.bag={};tick(s,10);assert.equal(p.vx,5.6);
});
test('truck lights and cues follow the opening clock',()=>{
 const s=makeGuided(42,1,true);let heard=[];
 while(s.player.enter){s.step(DT);if(s.t<3.5)assert.equal(s.truckFan(),null);if(s.t<4.55)assert.equal(s.torch(),null);
 for(const [k] of s.cues.splice(0))if(k.startsWith('truck')||k==='stepHard')heard.push([k,s.t]);}
 assert.deepEqual(heard.map(q=>q[0]),['truckDrive','truckBrake','truckOff','truckDoor','stepHard']);
 heard.forEach((q,i)=>assert.ok(Math.abs(q[1]-[0,2.5,2.85,3.3,4.6][i])<.04));
 assert.equal(s.player.ammo,7*ARMS.box);
});

test('dry trigger clicks once, never wakes an enemy or spends a round',()=>{
 const s=field(),p=s.player;p.mag=p.ammo=0;
 const e=s.spawnEnemy('runner',p.x+4,p.y,'sleep');
 s.in.fire=true;tick(s,20);assert.equal(s.cues.filter(c=>c[0]==='dry').length,1);
 assert.equal(e.mode,'sleep');assert.equal(s.bullets.length,0);
});
test('rig stays in the cab opening until the step down, sound precedes control',()=>{
 const s=makeGuided(42,1,true),p=s.player;
 for(let i=0;i<277;i++)s.step();
 assert.ok(p.enter && s.truckDoor()===1 && p.enter.tread);
 assert.equal(s.cues.filter(c=>c[0]==='stepHard').length,1);
 tick(s,5);assert.equal(p.enter,null);
});

test('depot fills up to ten whole boxes of spare rounds and never overdraws',()=>{
 const s=field(),p=s.player;s.nearDepot=()=>true;p.ammo=0;s.stock.ammo=14;
 tick(s,110);assert.equal(p.ammo,160);assert.equal(s.stock.ammo,4);
 p.ammo=145;tick(s,12);assert.equal(p.ammo,145);assert.equal(s.stock.ammo,4);
 p.ammo=144;tick(s,12);assert.equal(p.ammo,160);assert.equal(s.stock.ammo,3);
});
