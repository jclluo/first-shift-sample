// Pictures of light and memory for the renderer: how dark each tile is, what has been explored, and the fans of the lamps.
import { MAP_W, MAP_H } from './data.js';
import { cast } from './sight.js';

const SIZE = MAP_W * MAP_H;
const sheet = () => { const c = document.createElement('canvas'); c.width = MAP_W; c.height = MAP_H; const g = c.getContext('2d'); return { c, g, I: g.createImageData(MAP_W, MAP_H) }; };
// Three tiles of soft transition between lit and dark ground.
function blur(src, tmp) {
  for (let k = 0; k < 2; k++) {
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) { const i = y * MAP_W + x; tmp[i] = (src[x ? i - 1 : i] + src[i] * 2 + src[x < MAP_W - 1 ? i + 1 : i]) / 4; }
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) { const i = y * MAP_W + x; src[i] = (tmp[y ? i - MAP_W : i] + tmp[i] * 2 + tmp[y < MAP_H - 1 ? i + MAP_W : i]) / 4; }
  }
}
export class Dark {
  constructor() { this.lit = new Float32Array(SIZE); this.tmp = new Float32Array(SIZE); this.mem = new Float32Array(SIZE); this.shade = sheet(); this.veil = sheet(); this.key = ''; this.snap = true; this.fans = new Map(); this.rev = 0; }
  // Level of the station lamps: they stutter before they stay on.
  lamps(s) { const k = s.lamps; return k >= 1 || k <= 0 ? k : k * (0.55 + 0.45 * Math.sign(Math.sin(k * 47) + Math.sin(k * 23 + 1))); }
  update(s, ground, dt) {
    // Darkness over every tile. Redrawn only while something about it changes.
    const l0 = this.lamps(s), all = s.cheat.reveal, key = [s._bub?.z,l0, s.tune.darkness, all, ...s.zones.map((z, i) => (z.claimed ? Math.min(90, ground.R[i]).toFixed(1) : 0))].join();
    if (key !== this.key) {
      this.key = key; this.rev++; const d = this.shade.I.data;
      for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) { const z = s.zoneOf(x, y); this.lit[y * MAP_W + x] = all || s.relayLight(x+.5,y+.5) ? 1 : z ? (s.zones[z].claimed && !ground.cover(x + 0.5, y + 0.5) ? 1 : 0) : l0; }
      blur(this.lit, this.tmp);
      for (let i = 0; i < SIZE; i++) { d[i * 4] = 10; d[i * 4 + 1] = 17; d[i * 4 + 2] = 28; d[i * 4 + 3] = 255 * s.tune.darkness * (1 - this.lit[i]); }
      this.shade.g.putImageData(this.shade.I, 0, 0);
    }
    // Black where nobody has looked yet. New ground clears within a moment.
    const v = this.veil.I.data, q = this.snap ? 1 : dt * 7; let moved = this.snap; this.snap = false;
    for (let i = 0; i < SIZE; i++) { const to = all || s.known[i] ? 1 : 0, m = this.mem[i]; if (m === to) continue; this.mem[i] = to > m ? Math.min(to, m + q) : to; moved = true; }
    if (moved) { this.rev++; for (let i = 0; i < SIZE; i++) { v[i * 4] = 4; v[i * 4 + 1] = 7; v[i * 4 + 2] = 11; v[i * 4 + 3] = 255 * (1 - this.mem[i]); } this.veil.g.putImageData(this.veil.I, 0, 0); }
  }
  // Draft only permanent survey data. A disappearing beam fades between two
  // terrain-only drawings, never through a frame containing moving enemies.
  recall(s, ground) {
    if (this.chartSource === s.rock) return this.plan;
    this.chartSource = s.rock;
    const P = 24, c = document.createElement('canvas'); c.width = MAP_W * P; c.height = MAP_H * P;
    const g = c.getContext('2d'); g.scale(P, P);
    const path = (pts, colour, w) => {
      g.strokeStyle = colour; g.lineWidth = w; g.beginPath();
      for (const [x,y] of pts) g.lineTo(x,y);
      g.stroke();
    };
    g.fillStyle = '#091725'; g.fillRect(0,0,MAP_W,MAP_H);
    for(let x=0;x<=MAP_W;x++) path([[x,0],[x,MAP_H]],x%5?'#102537':'#153045',.032);
    for(let y=0;y<=MAP_H;y++) path([[0,y],[MAP_W,y]],y%5?'#102537':'#153045',.032);
    for (const {p} of ground.m.lines) {
      path(p,'#255065',.18); path(p,'#0d1c2c',.085);
      for(const [x,y] of p){g.strokeStyle='#31566b';g.lineWidth=.05;g.strokeRect(x-.16,y-.16,.32,.32)}
    }
    for(const x of ground.m.rails){
      for(let y=.25;y<36;y+=.5)path([[x+.22,y],[x+1.78,y]],'#24465b',.068);
      for(const j of [.46,1.54])path([[x+j,0],[x+j,36]],'#3b6375',.062);
    }
    for (let y=0;y<MAP_H;y++) for(let x=0;x<MAP_W;x++){
      const k=y*MAP_W+x;
      if(s.rock[k]){
        g.fillStyle='#152d40';g.fillRect(x,y,1,1);
        for(let h=.25;h<=1;h+=.25){
          path([[x,y+h],[x+h,y]],'#25485b',.031);
          if(h<1) path([[x+h,y+1],[x+1,y+h]],'#25485b',.031);
        }
        for(const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]]) if(!s.isRock(x+dx,y+dy)){
          const cx=x+.5+dx*.45,cy=y+.5+dy*.45;
          path([[cx+dy*.5,cy-dx*.5],[cx-dy*.5,cy+dx*.5]],'#598494',.08);
        }
      }else if(s.ore[k]){
        path([[x+.32,y+.52],[x+.5,y+.31],[x+.68,y+.52],[x+.5,y+.7],[x+.32,y+.52]],'#385e71',.05);
      }
    }
    for (const {x,y} of s.N){
      g.lineWidth=.065;g.strokeStyle='#578497';g.strokeRect(x+.16,y+.16,1.68,1.68);
      g.beginPath();g.arc(x+1,y+1,.44,0,Math.PI*2);g.stroke();
      path([[x+.4,y+1],[x+1.6,y+1]],'#436e81',.052);
    }
    for(const [x,y] of ground.m.pads.filter(Boolean)) {
      g.strokeStyle='#426c81';g.lineWidth=.06;g.beginPath();g.arc(x+1,y+1,.86,0,Math.PI*2);g.stroke();
      g.strokeRect(x+.65,y+.65,.7,.7);
    }
    this.plan=c; return c;
  }
  afterglow(g, f, ox, oy, S, dt) {
    if(!f){this.tail=[];return}
    const tail=this.tail||(this.tail=[]);
    for(const t of tail)t.left-=dt;
    while(tail.length&&tail[0].left<=0)tail.shift();
    const last=tail[tail.length-1];
    if(last && Math.hypot(last.f.x-f.x,last.f.y-f.y)<.015 && Math.abs(last.f.a-f.a)<.003)last.left=.5;else if(!last||last.left<=.42)tail.push({f,left:.5});
    // Dark blue drafting wash fades out over the hatch lines.
    g.save(); g.globalCompositeOperation='source-atop';
    for(const t of tail){if(t===tail[tail.length-1])continue;g.fillStyle='rgba(13,31,45,'+t.left*.54+')';this.path(g,t.f,this.rays(this.chartSource,t.f),ox,oy,S);g.fill()}
    g.restore();
  }
  // How strongly memory covers each tile: fully in frozen land, partly at the blacked-out station, whose machines one knows by heart.
  cover(s) {
    const k = this.key + ':' + s.zones.map(z => +z.claimed).join(''); if (k === this.coverKey) return this.mist.c; this.coverKey = k; if (!this.mist) this.mist = sheet(); const d = this.mist.I.data;
    for (let i = 0; i < SIZE; i++) d[i * 4 + 3] = 255 * (1 - this.lit[i]) * (s.zones[s.zoneOf(i % MAP_W, (i / MAP_W) | 0)].claimed ? 0.5 : 1); this.mist.g.putImageData(this.mist.I, 0, 0); return this.mist.c;
  }
  // Takes a fan or a round spot out of the cover.
  cut(g, f, L, ox, oy, S) {
    const X = ox + f.x * S, Y = oy + f.y * S, round = f.half > 3.1; g.save(); g.globalCompositeOperation = 'destination-out';
    for (const [w, a] of round ? [[1, 1]] : [[1, 0.4], [0.97, 0.5], [0.94, 0.7], [0.91, 1]]) { const G = g.createRadialGradient(X, Y, 0, X, Y, f.r * S); for (const [p, v] of [[0, 1], [f.near ? 0.94 : round ? 0.72 : 0.9, 1], [1, f.near ? 0.75 : round ? 0 : 0.35]]) G.addColorStop(p, `rgba(0,0,0,${a * v})`); g.fillStyle = G; this.path(g, f, L, ox, oy, S, w); g.fill(); }
    g.restore();
  }
  litAt(x, y) { const X = Math.max(0, Math.min(MAP_W - 1, Math.floor(x))), Y = Math.max(0, Math.min(MAP_H - 1, Math.floor(y))); return this.lit[Y * MAP_W + X]; }
  // Sample both sides of every nearby occluder corner. Stop at the front
  // plane, then light only the struck wall cells in a separate subpath.
  rays(rock,f,step=1.6){
    const k=f.id&&[f.a,f.half,f.r,f.x,f.y].join(), old=k&&this.fans.get(f.id);
    if(old&&old.k===k&&old.rock===rock)return old.L;
    const angles=[],n=Math.max(10,Math.ceil(f.half*114.6/(f.half>3?5:step)));
    for(let i=0;i<=n;i++)angles.push((2*i/n-1)*f.half);
    const loX=Math.max(1,Math.floor(f.x-f.r)),hiX=Math.min(MAP_W-1,Math.ceil(f.x+f.r));
    const loY=Math.max(1,Math.floor(f.y-f.r)),hiY=Math.min(MAP_H-1,Math.ceil(f.y+f.r));
    for(let y=loY;y<=hiY;y++)for(let x=loX;x<=hiX;x++){
      const j=y*MAP_W+x,m=rock[j]+rock[j-1]+rock[j-MAP_W]+rock[j-MAP_W-1];
      if(!m||m===4)continue;
      const dx=x-f.x,dy=y-f.y;
      if(dx*dx+dy*dy>f.r*f.r)continue;
      const b=Math.atan2(dy,dx)-f.a,a=Math.atan2(Math.sin(b),Math.cos(b));
      if(Math.abs(a)<f.half-.00002)angles.push(a-.000015,a+.000015);
    }
    angles.sort((a,b)=>a-b);
    const L=[],walls=new Set();
    for(const d of angles){
      const a=f.a+d,dx=Math.cos(a),dy=Math.sin(a),r=cast(rock,f.x,f.y,a,f.r);
      const x=f.x+r*dx,y=f.y+r*dy;
      L.push({d,x,y});
      if(r<f.r){
        const i=Math.floor(x+dx*.000001),j=Math.floor(y+dy*.000001);
        if(i>=0&&i<MAP_W&&j>=0&&j<MAP_H&&rock[j*MAP_W+i])walls.add(j*MAP_W+i);
      }
    }
    L.walls=walls;
    if(k){if(this.fans.size>400)this.fans.clear();this.fans.set(f.id,{k,L,rock})}
    return L;
  }
  path(g,f,L,ox,oy,S,w=1){
    g.beginPath();if(f.half<3.1)g.moveTo(ox+f.x*S,oy+f.y*S);
    for(const p of L)if(Math.abs(p.d)<=f.half*w+.000001)g.lineTo(ox+p.x*S,oy+p.y*S);
    g.closePath();
    if(g.rect)for(const i of L.walls)g.rect(ox+(i%MAP_W)*S-1,oy+Math.floor(i/MAP_W)*S-1,S+2,S+2);
  }
  // Lifts the light buffer inside a fan, soft towards both edges and the far end.
  shine(g, f, L, ox, oy, S, rgb, k) {
    const X = ox + f.x * S, Y = oy + f.y * S; g.save(); g.globalCompositeOperation = 'lighten';
    if (f.half > 3.1) { const G = g.createRadialGradient(X, Y, 0, X, Y, f.r * S); for (const [p, v] of (f.near?[[0,1],[.75,.89],[1,.54]]:[[0, 1], [0.4, 0.94], [0.7, 0.6], [0.88, 0.22], [1, 0]])) G.addColorStop(p, `rgba(${rgb},${v * k})`); g.fillStyle = G; this.path(g, f, L, ox, oy, S); g.fill(); g.restore(); return; } // all round: no edges to soften
    // What counts as seen has to look lit, so the soft edge stays narrow: nine tenths of the fan are at full strength.
    for (const [w, a] of [[1, 0.3], [0.98, 0.3], [0.96, 0.35], [0.94, 0.4], [0.92, 0.5], [0.9, 0.7]]) {
      const G = g.createRadialGradient(X, Y, 0, X, Y, f.r * S); for (const [p, v] of [[0, 1], [0.55, 1], [0.85, 0.68], [1, 0.22]]) G.addColorStop(p, `rgba(${rgb},${a * v * k})`);
      g.fillStyle = G; this.path(g, f, L, ox, oy, S, w); g.fill();
    }
    g.restore();
  }
}
