'use strict';

/* Minimal Chrome DevTools Protocol helper using only Node built-ins (global WebSocket/fetch). */

const { spawn } = require('child_process');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const net = require('net');
const { findBrowser } = require('../../lib/compile.js');

function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

function getFreePort() {
  return new Promise(function (resolve, reject) {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', function () {
      const port = srv.address().port;
      srv.close(function () { resolve(port); });
    });
  });
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(String(ev.data)); } catch (_) { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      } else if (msg.method) {
        const fns = this.listeners.get(msg.method);
        if (fns) for (const fn of fns.slice()) fn(msg.params || {});
      }
    });
    ws.addEventListener('close', () => {
      this.closed = true;
      for (const p of this.pending.values()) p.reject(new Error('CDP connection closed'));
      this.pending.clear();
    });
    ws.addEventListener('error', () => { /* close handler rejects pending */ });
  }

  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise(function (resolve, reject) {
      const timer = setTimeout(function () { reject(new Error('Timed out opening CDP WebSocket')); }, 10000);
      ws.addEventListener('open', function () { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener('error', function () { clearTimeout(timer); reject(new Error('CDP WebSocket failed to open')); }, { once: true });
    });
    return new Cdp(ws);
  }

  send(method, params) {
    if (this.closed) return Promise.reject(new Error('CDP connection is closed'));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve, reject: reject });
      this.ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
    return () => {
      const arr = this.listeners.get(method) || [];
      const i = arr.indexOf(fn);
      if (i !== -1) arr.splice(i, 1);
    };
  }

  once(method, timeoutMs) {
    return new Promise((resolve, reject) => {
      const off = this.on(method, function (params) { clearTimeout(timer); off(); resolve(params); });
      const timer = setTimeout(function () { off(); reject(new Error('Timed out waiting for CDP event ' + method)); }, timeoutMs || 15000);
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', { expression: expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      const d = res.exceptionDetails.exception && (res.exceptionDetails.exception.description || res.exceptionDetails.exception.value);
      throw new Error('Page evaluation failed: ' + (d || res.exceptionDetails.text || 'unknown error'));
    }
    return res.result ? res.result.value : undefined;
  }

  async navigate(url) {
    const loaded = this.once('Page.loadEventFired', 15000);
    const res = await this.send('Page.navigate', { url: url });
    if (res.errorText) throw new Error('Navigation failed: ' + res.errorText);
    await loaded;
  }

  async waitFor(expression, timeoutMs, label) {
    const started = Date.now();
    let last;
    while (Date.now() - started < (timeoutMs || 5000)) {
      try {
        last = await this.evaluate(expression);
        if (last) return last;
      } catch (_) { /* page may be mid-navigation */ }
      await sleep(75);
    }
    throw new Error('Timed out waiting for ' + (label || expression) + ' (last=' + JSON.stringify(last) + ')');
  }

  close() {
    try { this.ws.close(); } catch (_) { /* ignore */ }
  }
}

async function launchBrowser(options) {
  const opts = options || {};
  const browser = findBrowser();
  if (!browser) throw new Error('No Chrome/Edge/Chromium browser found for CDP tests.');
  const port = await getFreePort();
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jobpilot-cdp-'));
  const args = [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--disable-default-apps', '--disable-extensions', '--mute-audio', '--hide-scrollbars',
    '--disable-dev-shm-usage', '--window-size=1280,900',
    '--remote-debugging-port=' + port, '--user-data-dir=' + userDir, 'about:blank'
  ];
  const proc = spawn(browser.path, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let stderr = '';
  proc.stderr.on('data', function (d) { if (stderr.length < 8000) stderr += d.toString(); });

  const base = 'http://127.0.0.1:' + port;
  const deadline = Date.now() + 20000;
  let version = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(base + '/json/version');
      if (res.ok) { version = await res.json(); break; }
    } catch (_) { /* not up yet */ }
    if (proc.exitCode !== null) break;
    await sleep(120);
  }
  if (!version) {
    try { proc.kill(); } catch (_) { /* ignore */ }
    await fsp.rm(userDir, {recursive:true, force:true, maxRetries:3}).catch(() => {});
    throw new Error('Browser did not expose CDP within 20s. stderr: ' + stderr.slice(-1500));
  }
  const browserCdp = await Cdp.connect(version.webSocketDebuggerUrl);

  async function newPage() {
    const target = await browserCdp.send('Target.createTarget', { url: 'about:blank' });
    const attached = await browserCdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
    // Create a direct page WebSocket via /json/list so each page gets its own connection.
    let pageInfo = null;
    for (let i = 0; i < 40 && !pageInfo; i++) {
      const list = await (await fetch(base + '/json/list')).json();
      pageInfo = list.find(function (t) { return t.id === target.targetId; });
      if (!pageInfo) await sleep(50);
    }
    if (!pageInfo) throw new Error('Could not find page target in /json/list');
    // Detach the browser-level flattened session; the direct socket is simpler for events.
    await browserCdp.send('Target.detachFromTarget', { sessionId: attached.sessionId }).catch(function () {});
    const page = await Cdp.connect(pageInfo.webSocketDebuggerUrl);
    page.targetId = target.targetId;
    page.baseUrl = base;
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    return page;
  }

  async function close() {
    try { browserCdp.close(); } catch (_) { /* ignore */ }
    try { proc.kill(); } catch (_) { /* ignore */ }
    await sleep(250);
    try { proc.kill(); } catch (_) { /* ignore */ }
    for (let i = 0; i < 4; i++) {
      try { fs.rmSync(userDir, { recursive: true, force: true, maxRetries: 2, retryDelay: 150 }); break; } catch (_) { await sleep(200); }
    }
  }

  return { proc: proc, browser: browser, browserCdp: browserCdp, baseUrl: base, newPage: newPage, close: close };
}

module.exports = { Cdp: Cdp, launchBrowser: launchBrowser, sleep: sleep };
