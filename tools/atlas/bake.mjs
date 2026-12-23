// Bakes the pictures of the opening from the overworld prototype next to this file: the valley at night with one lamp,
// the same view in spring, a close view of the station and a mask of the regions that thaw. Run once: node tools/atlas/bake.mjs
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { open, sleep } from '../browser.mjs';

const here = dirname(fileURLToPath(import.meta.url)), out = join(here, '..', '..', 'assets', 'pictures'), page = join(here, 'baking.html');
let src = readFileSync(join(here, 'overworld.html'), 'utf8');
const cut = (a, b) => { if (src.split(a).length !== 2) throw new Error('not unique: ' + a.slice(0, 60)); src = src.replace(a, b); };
cut(' labels(c,z,ox,oy)}', '}'); // names, snow, clouds and vignette are drawn live by the game
cut("for(const f of flakes){const px=((f.x+time*.035*f.s)%1)*VWpx", "for(const f of []){const px=((f.x+time*.035*f.s)%1)*VWpx");
cut("c.fillStyle=vg;c.fillRect(0,0,VWpx,VHpx);", '');
cut('c.globalAlpha=.62;c.drawImage(fogC,0,0,W,H);', '');
cut('window.__dbg={', `window.__bake=(kind,w,h,z,x,y,q)=>{/* the night pictures are lifted so that the ridges stay readable */if(kind==='spring'){for(const g of REG){setOn(g,true,true);g.v=1}}else{for(const g of REG){setOn(g,false,true);g.v=0}}gaps=[1,1,1];maskUpdate([0,0,GW-1,GH-1]);compose(0,0,W,H);maskCanvas();measure();
 DPR=1;VWpx=w;VHpx=h;cv.width=w;cv.height=h;cam.x=x;cam.y=y;cam.z=z;time=2;worldDraw();if(kind==='spring')return cv.toDataURL('image/webp',q);
 const im=cx.getImageData(0,0,w,h),d=im.data;for(let k=0;k<d.length;k++)if(k%4<3)d[k]=255*Math.pow(d[k]/255,.66);cx.putImageData(im,0,0);return cv.toDataURL('image/webp',q)};
window.__mask=q=>{const c=mk(512,320),g=c.getContext('2d'),m=g.createImageData(512,320),d=m.data,I=['hq','yard','green'].map(i=>R[i].i);for(let y=0;y<320;y++)for(let x=0;x<512;x++){const k=y*2*GW+x*2,p=(y*512+x)*4,w=rw[k]/255;for(let j=0;j<3;j++)d[p+j]=255*((rid[k]===I[j]?w:0)+(rid2[k]===I[j]?1-w:0));d[p+3]=255}g.putImageData(m,0,0);return c.toDataURL('image/webp',q)};
window.__dbg={`);
src = src.replace(/const DPR=|let DPR=/, 'var DPR='); writeFileSync(page, src);
const b = await open(pathToFileURL(page).href); for (let i = 0; i < 200 && !(await b.js('!!window.__ready')); i++) await sleep(50);
await b.js('cancelAnimationFrame(0);window.requestAnimationFrame=()=>0'); await sleep(100);
const save = async (name, e) => { const u = await b.js(e), buf = Buffer.from(u.split(',')[1], 'base64'); writeFileSync(join(out, name + '.webp'), buf); console.log(name, Math.round(buf.length / 1024) + ' KB'); };
await save('atlas_night', "__bake('night',2048,1280,1,1024,640,0.8)");
await save('atlas_station', "__bake('night',1280,800,3,720,650,0.8)");
await save('atlas_spring', "__bake('spring',1536,960,0.75,1024,640,0.74)");
await save('atlas_mask', '__mask(0.8)');
if (b.errors.length) console.log(b.errors); await b.close(); rmSync(page);
