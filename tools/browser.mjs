// Minimal Chrome DevTools client for screenshots and in-browser checks. No dependencies.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PATHS = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'];
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function open(url, { w = 1600, h = 900, dpr = 1 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fs-')), bin = PATHS.find(p => p && existsSync(p)); if (!bin) throw new Error('No Chrome or Edge found, set CHROME');
  const proc = spawn(bin, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=' + dpr, `--window-size=${w},${h}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws0 = await new Promise((ok, no) => { let b = ''; proc.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); proc.on('exit', () => no(new Error('browser exited: ' + b))); });
  const list = await (await fetch(`http://${new URL(ws0).host}/json`)).json(), ws = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl); await new Promise(r => (ws.onopen = r));
  let id = 0; const wait = new Map(), errors = [];
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { const q = wait.get(d.id); wait.delete(d.id); d.error ? q[1](new Error(d.error.message)) : q[0](d.result); } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map(a => a.value).join(' ')); };
  const send = (method, params = {}) => new Promise((ok, no) => { wait.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable'); await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: false }); await send('Page.navigate', { url });
  const js = async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  for (let i = 0; i < 200 && !(await js('!!window.FL')); i++) await sleep(50);
  const mouse = (type, x, y, button = 'none') => send('Input.dispatchMouseEvent', { type, x, y, button, buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
  const VK = { Space: 32, Enter: 13 }, key = (type, code, mod = 0) => send('Input.dispatchKeyEvent', { type, code, key: code.replace(/^Key|^Digit/, ''), modifiers: mod, windowsVirtualKeyCode: VK[code] || code.replace(/^Key|^Digit/, '').charCodeAt(0) });
  return { js, send, errors, mouse, down: (c, m) => key('rawKeyDown', c, m), up: c => key('keyUp', c), shot: async f => writeFileSync(f, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')), close: async () => { send('Browser.close').catch(() => {}); await sleep(500); proc.kill(); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} } };
}
