// Minimal Chrome DevTools client for screenshots and in-browser checks. No dependencies.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PATHS = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'];
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// Chrome chooses its debugging port. On rare launches it selects a port blocked
// by fetch. Retry only discovery with a new profile, never a game assertion.
export async function open(url, options = {}) {
  try { return await launch(url, options); }
  catch (error) {
    if (error.cause?.message !== 'bad port') throw error;
    return launch(url, options);
  }
}

async function launch(url, { w = 1600, h = 900, dpr = 1, waitForGame = true } = {}) {
  const bin = PATHS.find(p => p && existsSync(p));
  if (!bin) throw new Error('No Chrome or Edge found, set CHROME');
  const dir = mkdtempSync(join(tmpdir(), 'fs-'));
  const proc = spawn(bin, ['--headless=new', '--mute-audio', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=' + dpr, `--window-size=${w},${h}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const stopBrowser=()=>proc.kill();
  process.once('exit',stopBrowser);
  proc.once('exit',()=>process.removeListener('exit',stopBrowser));
  let ws, id = 0;
  const wait = new Map(), errors = [];
  function rejectPending(error) {
    for (const p of wait.values()) p.reject(error);
    wait.clear();
  }
  async function close() {
    if (ws?.readyState === WebSocket.OPEN) {
      send('Browser.close').catch(() => {});
      await sleep(400);
    }
    ws?.close();
    if (proc.exitCode === null) proc.kill();
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (ws.readyState !== WebSocket.OPEN) return reject(Error('Browser disconnected before ' + method));
      const seq = ++id;
      const timer = setTimeout(() => {
        wait.delete(seq);
        reject(Error('Browser timed out during ' + method));
      }, 90000);
      wait.set(seq, {
        resolve(data) { clearTimeout(timer); resolve(data); },
        reject(e) { clearTimeout(timer); reject(e); },
      });
      ws.send(JSON.stringify({ id: seq, method, params }));
    });
  }
  try {
    const host = await new Promise((resolve, reject) => {
      let log = '';
      const timer = setTimeout(() => reject(Error('Chrome did not report its debugging address')), 20000);
      proc.stderr.on('data', chunk => {
        log = (log + chunk).slice(-4096);
        const match = log.match(/DevTools listening on ws:\/\/(127\.0\.0\.1:\d+)\/devtools\/browser\//);
        if (match) { clearTimeout(timer); resolve(match[1]); }
      });
      proc.once('error', error => { clearTimeout(timer); reject(error); });
      proc.once('exit', code => {
        clearTimeout(timer);
        const error = Error('Chrome exited (' + code + ') ' + log.slice(-600));
        reject(error);
        rejectPending(error);
      });
    });
    const response = await fetch('http://' + host + '/json', { signal: AbortSignal.timeout(10000) });
    const page = (await response.json()).find(tab => tab.type === 'page');
    if (!page) throw Error('Missing Chrome test tab');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Chrome connection timed out')), 15000);
      ws.onopen = () => { clearTimeout(timer); resolve(); };
      ws.onclose = ws.onerror = () => {
        clearTimeout(timer);
        const error = Error('Chrome debugging connection closed');
        reject(error);
        rejectPending(error);
      };
    });
    ws.onmessage = event => {
      const d = JSON.parse(event.data);
      if (d.id) {
        const q = wait.get(d.id);
        if (!q) return;
        wait.delete(d.id);
        if (d.error) q.reject(Error(d.error.message));
        else q.resolve(d.result);
      } else if (d.method === 'Runtime.exceptionThrown') {
        errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
      } else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') {
        errors.push(d.params.args.map(a => a.value).join(' '));
      }
    };
    await send('Runtime.enable'); await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: false }); await send('Page.navigate', { url });
    const js = async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    const waitFor = async (expr, label, tries = 160) => {
      for (let i = 0; i < tries; i++) { if (await js(expr)) return; await sleep(50); }
      throw new Error('Timed out waiting for: ' + label);
    };
    if (waitForGame && url !== 'about:blank') {
      for (let i = 0; i < 200 && !(await js('!!window.FL')); i++) await sleep(50);
    }
    const mouse = (type, x, y, button = 'none') => send('Input.dispatchMouseEvent', { type, x, y, button, buttons: type === 'mousePressed' ? { left: 1, right: 2, middle: 4 }[button] || 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
    const VK = { Space: 32, Enter: 13, Escape: 27, Backquote: 192, F2: 113 }, key = (type, code, mod = 0) => send('Input.dispatchKeyEvent', { type, code, key: code.replace(/^Key|^Digit/, ''), modifiers: mod, windowsVirtualKeyCode: VK[code] || code.replace(/^Key|^Digit/, '').charCodeAt(0) });
    const press = async (code, mod = 0) => { await key('rawKeyDown', code, mod); await key('keyUp', code, mod); };
    return {
      js, send, errors, mouse, waitFor, press, close,
      down: (c, m) => key('rawKeyDown', c, m), up: c => key('keyUp', c),
      shot: async f => writeFileSync(f, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
    };
  } catch (error) {
    await close();
    throw error;
  }
}
