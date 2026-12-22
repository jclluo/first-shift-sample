// Sets the title on the cover art. Usage: node tools/cover.mjs [art folder, default ../docs/First-Shift-P0/art]
// Writes docs/cover.jpg (1920x1080) and docs/cover-social.jpg (1200x630). Needs Chrome or Edge.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { open, sleep } from './browser.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), art = resolve(process.argv[2] || join(root, '..', 'docs', 'First-Shift-P0', 'art'));
mkdirSync(join(root, 'docs'), { recursive: true });
const page = (img, w, h, k, x, y) => `<!doctype html><meta charset="utf-8"><style>*{margin:0}body{width:${w}px;height:${h}px;overflow:hidden;background:url("${pathToFileURL(join(art, img)).href}") center/cover}
.t{position:absolute;left:${x}px;top:${y}px;color:#d94f2b}.en{font:700 ${k}px/.86 Bahnschrift,"DIN Condensed","Arial Narrow",Impact,sans-serif;font-stretch:condensed;letter-spacing:.01em}
.cn{display:flex;align-items:center;gap:${k * 0.12}px;margin-top:${k * 0.16}px;color:#1b2d36;font:800 ${k * 0.34}px/1 "Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif}.cn i{flex:1;height:${k * 0.035}px;background:#1b2d36}</style>
<div class="t"><div class="en">FIRST<br>SHIFT</div><div class="cn">春班<i></i></div></div><script>window.FL=1</script>`;
for (const [img, out, w, h, k, x, y] of [['cover.png', 'cover.jpg', 1920, 1080, 165, 110, 54], ['cover-social.png', 'cover-social.jpg', 1200, 630, 106, 60, 38]]) {
  const tmp = join(root, 'docs', '.' + out + '.html'); writeFileSync(tmp, page(img, w, h, k, x, y));
  const b = await open(pathToFileURL(tmp).href, { w, h }); await sleep(500);
  const r = await b.send('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(join(root, 'docs', out), Buffer.from(r.data, 'base64')); await b.close(); rmSync(tmp); console.log(out);
}
