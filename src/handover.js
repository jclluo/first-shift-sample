import { PICTURES, FILES } from './sprites.js';
import { SOUNDS } from './sounds.js';
import { sound, cinemaBus } from './audio.js';

const art={}, limit=x=>Math.max(0,Math.min(1,x)), ease=x=>limit(x)**2*(3-2*limit(x));
const paper='#e1d8be', ink='#172936', ice='#c2e2eb', red='#fb7562';
function preload(){
  return Promise.all(['pv_hub','pv_ice','pv_train','pv_map','atlas_spring','player','t_rubble','d_rubble_1','d_rubble_3','crew_idle','escort_lamp','tram','t_concrete','d_pipe_scrap','belt_straight'].map(k=>{
    if(!art[k]){const im=art[k]=new Image();im.src=PICTURES[k]||FILES[k]}
    return art[k].decode().catch(()=>{});
  }));
}
// Give the moving shots a soft leading edge. The work order feeds in vertically.
const cuts = [[6,.48],[9,.42],[12,.31],[13.6,.33],[15.5,.32],[19.6,.52]];
function projector(canvas,slow){
 const g=canvas.getContext('2d'), layer=document.createElement('canvas');
 layer.width=canvas.width; layer.height=canvas.height;
 const incoming=layer.getContext('2d');
 return t=>{
   const cut=cuts.find(([at,duration])=>t>=at&&t<at+duration);
   if(!cut){lens(g,t,slow);return}
   const [at,duration]=cut, u=ease((t-at)/duration);
   lens(g,at-.001,slow);
   lens(incoming,t,slow);
   g.save();
   if(slow||at===6||at===19.6)g.globalAlpha=u;
   else {
     const paper=at===15.5, feather=paper?140:520, edge=((paper?900:1600)+feather)*u;
     const mask=paper?incoming.createLinearGradient(0,edge-feather,0,edge)
                     :incoming.createLinearGradient(edge-feather,0,edge,0);
     mask.addColorStop(0,'black');mask.addColorStop(1,'transparent');
     incoming.save();incoming.globalCompositeOperation='destination-in';
     incoming.fillStyle=mask;incoming.fillRect(0,0,1600,900);incoming.restore();
   }
   g.drawImage(layer,0,0);g.restore();
 };
}
function lens(g,t,slow){
 const rect=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h)};
 const font=(a,x,y,h,c=ice,b=500,align='left',face='Consolas')=>{
   g.textAlign=align;g.fillStyle=c;g.font=b+' '+h+'px '+face+', "Microsoft YaHei", sans-serif';g.fillText(a,x,y);
 };
 const line=(x,y,X,Y,c,l=1)=>{g.lineWidth=l;g.strokeStyle=c;g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.stroke()};
 function pic(k,x,y,w,h,a=1){const im=art[k];if(!(im&&im.naturalWidth))return;g.save();g.globalAlpha*=limit(a);g.drawImage(im,x,y,w,h||w*im.naturalHeight/im.naturalWidth);g.restore()}
 function glow(x,y,r,c){const b=g.createRadialGradient(x,y,0,x,y,r);b.addColorStop(0,c);b.addColorStop(1,'transparent');g.save();g.globalCompositeOperation='lighter';rect(x-r,y-r,r*2,r*2,b);g.restore()}
 const frame=(k,z,dx=0,dy=0)=>{z=slow?1:z;pic(k,800-800*z+dx,450-450*z+dy,1600*z,900*z)};
 const nextCut=cuts.find(([at])=>at>t);
 const labelAlpha=nextCut?ease((nextCut[0]-t)/.2):1;
 const tab=(id,tag)=>{
   g.save();g.globalAlpha*=labelAlpha;
   rect(66,63,5,28,'#b6dbe8');font('SFT   /   4016     '+id+'    ──    '+tag,86,86,20,ice,600);
   g.restore();
 };
 const caption=(head,tag)=>{
   const b=g.createLinearGradient(0,580,0,900);b.addColorStop(0,'transparent');b.addColorStop(1,'#030c14f0');rect(0,580,1600,320,b);
   g.save();g.globalAlpha*=labelAlpha;
   font(head,68,753,51,'#e6edeb',700);font(tag,72,804,24,ice,500);line(70,833,472,833,'#bedbed88',2);
   g.restore();
 };
 function wind(strength=1){
   if(slow)return;
   for(let i=0;i<182;i++){const z=(i*173%197)/197,x=(i*199.4+12000-t*(115+z*167)*strength)%1650-10,y=(i*83.5+t*(61+z*75))%950;
    line(x,y,x+5+z*11*strength,y-3-z*3,'rgba(216,239,255,'+(.08+z*.21)+')',.7+z)}
 }
 const tex=(x,y,k)=>Math.sin(x*70+y*623+k*47)*.5+.5;
 g.save();rect(0,0,1600,900,'#040c12');
 if(t<6){
   const u=ease((t-.12)/4.44),v=slow?1:Math.exp((1-u)*2.27),x=800-335*u,y=450+13*u;
   pic('pv_map',x-465*v,y-463*v,1600*v,900*v);
   const a=1-ease((u-.06)/.74);
   if(a>0){pic('atlas_spring',x-850*v*.22,y-452*v*.22,1700*v*.22,985*v*.22,a);rect(0,0,1600,900,'rgba(7,34,55,'+a*.38+')')}
   glow(x,y,165*v,'#f991405e');
   for(const [i,j] of [[-35,16],[0,0],[29,-20],[25,26]]){glow(x+i*v,y+j*v,22*v,'#ff9c43db');rect(x+i*v-2,y+j*v-2,4,4,'#fff3c9')}
   if(u>.62){g.globalAlpha=ease((u-.62)*3);line(x,y,x+98,y-103,'#f5d4aa',1.5);line(x+98,y-103,x+326,y-103,'#f5d4aa',1.5);
    font('山谷扇区  /  01—04',x+110,y-117,20,'#ffd8a1',600);g.globalAlpha=1}
   tab('01','热网调度  /  早班实况');
   if(t>1.5){g.globalAlpha=ease((t-1.5)*2);caption('山谷扇区：热网恢复','供暖调度档案    /    第 4,016 天');g.globalAlpha=1}
   if(t>3.69){g.globalAlpha=ease((t-3.69)*4);rect(1085,578,430,233,'#061420e8');line(1085,578,1515,578,'#70acbb',3);
    font('全市供暖覆盖率',1124,638,29);font('4.3%',1118,767,126,'#f1bf7c',700);g.globalAlpha=1}
 }else if(t<9){
   const q=(t-6)/3;frame('pv_hub',1+.085*q);
   for(let j=0;j<4;j++){
    const x=135+j*245+q*164,y=487-37*j-45*Math.sin(q*4+j);
    pic('crew_idle',x,y,78-j*7);glow(x+38,y+47,27,'#8eeaff85');
    if(j===2&&t>8)glow(x+34,y+30,20,'#ff3223d4');
    if(j<3){line(165+255*j,650-36*j,380+240*j,612-36*j,'#71ddfda6',2);line(165+255*j,650-36*j,215+j*255,695-36*j,'#71ddfda6',2)}
   }
   glow(345,365,120,'#77e5ff62');if(t>=7.98){
    glow(920,225,34,'#fa351be0');glow(1120,514,36,'#f0412bcc');
    if(!slow&&t<8.43&&((t-7.98)*8)%1<.45)glow(723,523,57,'#ffac5abe');
   }
   wind();tab('02','拟派任务   /   T2');caption('广域施工与警戒防卫','区域无人机 Hub    /    防线铺设   ·   接敌后启动战斗浮机');
 }else if(t<12){
   const q=(t-9)/3;frame('pv_ice',1+.055*q);
   glow(174,230,39,'#ffc376b8');wind(1.6);tab('03','拟派任务   /   T3');caption('凌汛湾开河','冰面运输中断    /    岩礁物流塔接替输送，向列车空投');
 }else if(t<13.6){
   const q=(t-12)/1.6;
   // The beams expose the ground texture instead of laying flat polygons over it.
   const deck=()=>{
     for(let i=0;i<7;i++)for(let j=0;j<4;j++)pic((i+j)%4?'t_concrete':'t_rubble',i*240,j*240,241,241);
     for(let i=0;i<16;i++)pic(i%2?'d_rubble_1':'d_rubble_3',i*123-94,(i%2?550:0)+Math.sin(i)*128,310);
     pic('d_rubble_3',990,212,293);pic('d_pipe_scrap',682,525,265);pic('d_rubble_1',566,10,288);
   };
   deck();rect(0,0,1600,900,'#020b13ed');
   const squad=[];
   for(let j=0;j<4;j++){
    const x=180+j*135+q*155,y=255+119*j+Math.sin(q*9+j)*8;
    const a=(1.5-j)*.22+Math.sin(j*3+q*3)*.12;
    squad.push([x,y,a]);g.save();g.beginPath();g.moveTo(x,y);
    for(let r=-25;r<=25;r+=.5){
      const phi=a+Math.PI*r/180,dx=Math.cos(phi),dy=Math.sin(phi);
      let d=930;
      for(const [cx,cy,rad] of [[1086,352,79],[816,620,47],[704,167,67]]){
        const u=cx-x,v=cy-y,k=u*dx+v*dy,l=Math.abs(v*dx-u*dy);
        if(k>0&&l<rad)d=Math.min(d,k+Math.sqrt(rad*rad-l*l));
      }
      g.lineTo(x+dx*d,y+dy*d);
    }
    g.closePath();g.clip();g.globalAlpha=.65;deck();g.globalAlpha=1;
    const b=g.createRadialGradient(x,y,0,x,y,920);b.addColorStop(0,'#ffd89688');b.addColorStop(.46,'#d4e8e934');b.addColorStop(.80,'#06182a42');b.addColorStop(1,'#031420da');rect(0,0,1600,900,b);g.restore();
   }
   for(const [x,y,a] of squad){
     g.save();g.translate(x,y);g.rotate(a*.4);g.beginPath();g.ellipse(-38,60,46,13,0,0,7);g.fillStyle='#050b0eaf';g.fill();pic('player',-75,-31,87);glow(-14,-7,30,'#ffe4aece');g.restore();
   }
   wind();tab('04','拟派任务   /   T4');caption('联合出勤','01 — 04    /    交叉掩护');
 }else if(t<15.5){
   const q=(t-13.6)/1.9;frame('pv_train',1+.12*q);wind(2.2);
   glow(1154,232,79,'#ffc06770');glow(458,427,100,'#ff871b58');
   if(!slow&&t>14.31)for(let i=0;i<92;i++){let a=t-14.31,v=tex(i,0,4),x=1280+(v-.48)*997*a,y=655-tex(0,i,1)*588*a+360*a*a;rect(x,y,3+9*v,3+3*v,'#d8ebf5aa')}
   if(!slow&&t>14.59&&t<14.7)glow(641,338,127,'#ffb449bf');
   tab('05','拟派任务   /   T4');caption('02 号破冰移动工厂列车','破冰前进    /    随行冶炼   ·   车载火力');
 }else if(t<19.6){
   const d=t-15.5;rect(0,0,1600,900,'#0a1d29');
   for(let i=0;i<25;i++)line(0,40*i,1600,40*i,'#2f61702c');
   tab('06','冬管局  /  清障工单');
   g.save();g.translate(800,312+28*ease(d*4));g.rotate(-.018);
   rect(-550,-126,1100,252,paper);for(let i=0;i<30;i++)rect(i*36-527,-114,11,9,ink);
   font('市政设施拆除回单      /      北区',-490,-55,22,ink);
   line(-490,-31,490,-31,'#7f7963');font('#0417  北区气象观测站',-490,55,51,ink,700);
   if(d>.7){g.strokeStyle='#993d30';g.lineWidth=5;g.strokeRect(240,-6,234,87);font('已 回 收',357,55,43,'#993d30',700,'center')}g.restore();
   if(d>.96){font('未检测到春季信号',800,612,47,red,700,'center');font('剩余待拆工单：2,317',800,690,44,ice,600,'center')}
   if(t>18.58){g.globalAlpha=labelAlpha;rect(427,737,746,74,'#06121bf0');font('14 号避难所    /    ……收到吗？',800,787,33,'#cce7e8',600,'center');g.globalAlpha=1}
 }else{
   // Carry the shelter transmission into the last chime and the paper report.
   const d=t-19.6, ring=limit((t-21)*1.3);
   rect(0,0,1600,900,'#01070b');
   g.globalAlpha=1-ease((t-22.35)/1.05);
   glow(800,450,385,'#25576d50');
   font('14 号避难所',800,406,29,ice,500,'center');
   const amp=slow?8:5+29*Math.exp(-ring*4)*(t>=21?1:.18);
   g.strokeStyle='#9ad6de';g.lineWidth=2;g.beginPath();
   for(let x=-298;x<=298;x+=2){
     const a=slow?0:d*8;
     const y=450+amp*Math.exp(-x*x/9500)*Math.sin(x*.28-a)*Math.cos(x*.072+a);
     g.lineTo(800+x,y);
   }
   g.stroke();
   font('……收到吗？',800,536,43,'#f3d9ae',600,'center');
 }
 if(t<19.6){
   for(let i=0;i<900;i+=4)rect(0,i,1600,1,'#00152319');
   const r=g.createRadialGradient(800,450,350,800,450,978);r.addColorStop(0,'transparent');r.addColorStop(1,'#020b17a5');rect(0,0,1600,900,r);
   rect(70,868,1460,1,'#a4cdd64d');rect(70,868,1460*t/23.5,2,'#ceeaf3');
   if(t<.48)rect(0,0,1600,900,'rgba(1,8,14,'+(1-t/.48)+')');
 }
 g.restore();
}
// The media clock drives the images. Silent browsers can still finish and review the report.
export function startFilm(canvas,finished,slow){
 const draw=projector(canvas,slow), a=new Audio(SOUNDS.handover);
 let alive=true, frame, base=performance.now(), clock=0, silent=false, wall=base, last=0;
 const ready=preload();
 a.muted=sound.muted; a.volume=.78;cinemaBus(false);
 function tick(ms){
   if(!alive)return;
   if(a.currentTime>last){last=a.currentTime;wall=ms}
   if(!silent&&ms-wall>1600&&!a.ended){silent=true;base=ms-clock*1000;a.pause()}
   clock=silent?(ms-base)/1000:a.ended?23.5:a.currentTime;
   canvas.dataset.at=clock.toFixed(2);
   if(clock>=23.5){finished();return}
   draw(clock);
   frame=requestAnimationFrame(tick)
 }
 ready.then(()=>{
   if(!alive)return;
   base=wall=performance.now();a.play().catch(()=>{silent=true;base=performance.now()});
   frame=requestAnimationFrame(tick);
 });
 return ()=>{alive=false;cancelAnimationFrame(frame);a.pause();cinemaBus(true)}
}
// Allocate media only after the handover. Aborted play promises may settle after a replay.
export function startTrailer(video,finished){
 let active=true, timer, last=-1;
 const done=()=>{if(active)finished()};
 const progress=()=>{
   if(!active || video.currentTime===last)return;
   last=video.currentTime;
   clearTimeout(timer);
   timer=setTimeout(done,10000);
 };
 cinemaBus(false);
 video.playsInline=true;
 video.muted=sound.muted;
 video.volume=.78;
 video.onended=video.onerror=done;
 video.ontimeupdate=progress;
 progress();
 video.src='first-shift-pv.mp4';
 video.play().catch(done);
 return ()=>{
   active=false;
   clearTimeout(timer);
   video.onended=video.onerror=video.ontimeupdate=null;
   video.pause();
   video.removeAttribute('src');
   video.load();
   video.remove();
   cinemaBus(true);
 };
}
export function docket(data,stamp) {
 return '<article class="packet"><header>市政热网调度室　 /　 山谷扇区 <span>SFT—4016　　存根 01</span></header>'+
 '<h2>早班交接批注 · 第 4,016 天</h2><div class="results">'+[['解冻区域',data.sectors+' / 4'],['回收机芯',data.cores+' 枚'],['本班耗时',stamp]].map(([a,b])=>'<section>'+a+'<strong>'+b+'</strong></section>').join('')+'</div>'+
 '<p>这一片暖过来了。但气象站还没修好，冬管局的工单还有 2,317 张。春天已经在门外了——下个班次，往城里走。</p>'+
 '<div class="chop">交接完毕</div><small>正式版规划　 /　 广域建造与警戒防卫 · 凌汛湾空运网 · 1–4 人协作 · 破冰移动工厂列车<br>以上为后续内容预览，本次出勤可在山谷继续自由建厂。</small></article>'+
 '<nav><button data-act="close" class="pri">继续自由建厂</button><button data-act="replay">重看交接实况</button><button data-act="trailer">观看预告片</button><button data-act="log">复制试玩记录 · 反馈</button><button data-act="menu">回到开场</button></nav>'
}
