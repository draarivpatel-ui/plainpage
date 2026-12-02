#!/usr/bin/env node
'use strict';
/*
 * PlainPage headless browser audit.
 *
 * Drives real Chrome (--headless=new) over the DevTools protocol using only
 * Node built ins: http for an ephemeral localhost server, child_process for
 * the launch with a throwaway profile in /tmp/pp-audit-*, and the global
 * WebSocket for CDP. No dependencies, no network beyond localhost.
 *
 * Checks per viewport: zero console errors, zero page exceptions, zero
 * external requests, zero horizontal overflow, real pointer clicks and key
 * events through every tab and the lab, a pasted script payload rendered as
 * literal text, the tamper demo, the self test runner, and a full reload
 * restore from a #pp= bookmark hash.
 *
 * Usage: node scripts/browser-audit.mjs [--out <dir>]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '..');
const CHROME = process.env.CHROME_BIN
  || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const outIdx = process.argv.indexOf('--out');
const OUT_TEMP = outIdx < 0;
const OUT_DIR = OUT_TEMP ? fs.mkdtempSync(path.join(os.tmpdir(), 'pp-audit-out-'))
  : path.resolve(process.argv[outIdx + 1]);
fs.mkdirSync(OUT_DIR, { recursive: true });
process.on('exit', () => {
  if (OUT_TEMP) fs.rmSync(OUT_DIR, { recursive: true, force: true });
});

const VIEWPORTS = [
  { name: 'desktop-1440x900', width: 1440, height: 900, mobile: false, dsf: 1 },
  { name: 'mobile-390x844', width: 390, height: 844, mobile: true, dsf: 2 },
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};

const results = [];
const failures = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail: detail || '' });
  if (!cond) failures.push(name + (detail ? ' (' + detail + ')' : ''));
}

/* ------------------------------ CDP client ------------------------------ */

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    this.consoleErrors = [];
    this.pageErrors = [];
    this.externalRequests = [];
    this.failedRequests = [];
    this.open = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message));
          else p.resolve(msg.result);
        }
      } else {
        this.onEvent(msg);
      }
    });
  }
  onEvent(msg) { for (const fn of this.listeners) fn(msg); }
  send(method, params, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params: params || {} };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }
  waitFor(method, sessionId, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners = this.listeners.filter((f) => f !== fn);
        reject(new Error('timeout waiting for ' + method));
      }, timeoutMs || 15000);
      const fn = (msg) => {
        if (msg.method === method && (!sessionId || msg.sessionId === sessionId)) {
          clearTimeout(timer);
          this.listeners = this.listeners.filter((f) => f !== fn);
          resolve(msg.params);
        }
      };
      this.listeners.push(fn);
    });
  }
  close() { try { this.ws.close(); } catch (e) { /* noop */ } }
}

async function evaluate(cdp, sessionId, expression, awaitPromise) {
  const res = await cdp.send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: !!awaitPromise,
  }, sessionId);
  if (res.exceptionDetails) {
    const ex = res.exceptionDetails;
    const desc = ex.exception && ex.exception.description
      ? ex.exception.description : ex.text;
    throw new Error('evaluate failed: ' + desc);
  }
  return res.result && res.result.value;
}

/* Real pointer click at an element's center, with an elementFromPoint hit
 * test first so offscreen or covered elements fail loudly instead of
 * silently swallowing the click. */
async function realClick(cdp, sessionId, selector, tag) {
  const pt = await evaluate(cdp, sessionId, `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    return { x, y, hit: hit ? (hit === el || el.contains(hit) || hit.contains(el)) : false, tag: hit ? hit.tagName : 'none' };
  })()`);
  if (!pt) throw new Error('no element for ' + selector);
  if (!pt.hit) throw new Error('hit test failed on ' + selector + ' (hit ' + pt.tag + ')');
  const base = { x: pt.x, y: pt.y, button: 'left', clickCount: 1 };
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...base }, sessionId);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base }, sessionId);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base }, sessionId);
}

async function pressKey(cdp, sessionId, key, code, keyCode) {
  await cdp.send('Input.dispatchKeyEvent',
    { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode }, sessionId);
  await cdp.send('Input.dispatchKeyEvent',
    { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode }, sessionId);
}

function staticFileFor(requestUrl) {
  let urlPath;
  try {
    urlPath = decodeURIComponent((requestUrl || '/').split('?')[0].split('#')[0]);
  } catch (err) {
    return null;
  }
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const rootReal = fs.realpathSync(REPO);
  const rootPrefix = rootReal.endsWith(path.sep) ? rootReal : rootReal + path.sep;
  const candidate = path.resolve(rootReal, rel);
  if (candidate !== rootReal && !candidate.startsWith(rootPrefix)) return null;
  try {
    const real = fs.realpathSync(candidate);
    if (real !== rootReal && !real.startsWith(rootPrefix)) return null;
    return real;
  } catch (err) {
    return null;
  }
}

function serveStatic() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const file = staticFileFor(req.url);
      if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(fs.readFileSync(file));
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function probeStatus(port, requestPath) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (status) => {
      if (!done) { done = true; resolve(status); }
    };
    const req = http.get({ host: '127.0.0.1', port, path: requestPath }, (res) => {
      res.resume();
      res.on('end', () => finish(res.statusCode));
    });
    req.on('error', () => finish(0));
    req.setTimeout(3000, () => { req.destroy(); finish(0); });
  });
}

/* ------------------------------ audit ------------------------------ */

async function auditViewport(server, port, vp) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-audit-'));
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profile,
    '--no-first-run',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-default-apps',
    '--no-default-browser-check',
    '--mute-audio',
    '--hide-scrollbars',
    '--force-device-scale-factor=' + vp.dsf,
    'about:blank',
  ];
  const proc = spawn(CHROME, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let procDone = false;
  proc.on('exit', () => { procDone = true; });
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const onData = (chunk) => {
        buf += chunk;
        const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) resolve(m[1]);
      };
      proc.stderr.on('data', onData);
      proc.stdout.on('data', onData);
      proc.on('exit', () => reject(new Error('chrome exited before DevTools URL')));
      setTimeout(() => reject(new Error('no DevTools URL within 20s')), 20000);
    });

    const cdp = new CDP(wsUrl);
    await cdp.open;
    const tag = '[' + vp.name + ']';
    try {
      const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

      const allowed = 'http://127.0.0.1:' + port + '/';
      cdp.listeners.push((msg) => {
        if (msg.sessionId !== sessionId) return;
        if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
          cdp.consoleErrors.push(msg.params.args.map(
            (a) => a.value !== undefined ? String(a.value) : a.description || '?').join(' '));
        }
        if (msg.method === 'Runtime.exceptionThrown') {
          const ex = msg.params.exceptionDetails;
          cdp.pageErrors.push(
            (ex.exception && (ex.exception.description || ex.exception.value)) || ex.text);
        }
        if (msg.method === 'Network.requestWillBeSent') {
          const url = msg.params.request.url;
          if (!url.startsWith(allowed) && !url.startsWith('data:')
              && !url.startsWith('devtools://') && !url.startsWith('blob:')) {
            cdp.externalRequests.push(url);
          }
        }
        if (msg.method === 'Network.loadingFailed' && !msg.params.canceled) {
          cdp.failedRequests.push(msg.params.errorText || 'loading failed');
        }
      });
      await cdp.send('Page.enable', {}, sessionId);
      await cdp.send('Runtime.enable', {}, sessionId);
      await cdp.send('Network.enable', {}, sessionId);
      await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width, height: vp.height, deviceScaleFactor: vp.dsf, mobile: vp.mobile,
      }, sessionId);

      const base = 'http://127.0.0.1:' + port + '/index.html';
      const loaded = cdp.waitFor('Page.loadEventFired', sessionId, 15000);
      await cdp.send('Page.navigate', { url: base }, sessionId);
      await loaded;
      await new Promise((r) => setTimeout(r, 500));

      const snap = async (name) => {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        const p = path.join(OUT_DIR, 'plainpage-' + vp.name + '-' + name + '.png');
        fs.writeFileSync(p, Buffer.from(shot.data, 'base64'));
        return p;
      };

      /* ---- boot ---- */
      const boot = await evaluate(cdp, sessionId, `(() => ({
        pp: !!window.PlainPage,
        lab: !!(window.PlainPage && window.PlainPage.lab),
        sha: !!(window.PlainPage && window.PlainPage.sha256),
        tabs: document.querySelectorAll('.tab').length,
        labTabHidden: document.getElementById('tab-lab').hidden,
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
      }))()`);
      check(tag + ' engine, lab and sha256 namespaces booted', boot.pp && boot.lab && boot.sha);
      check(tag + ' five tabs present, lab tab visible', boot.tabs === 5 && !boot.labTabHidden);
      check(tag + ' no horizontal overflow on load', boot.scrollW <= boot.innerW,
        boot.scrollW + ' vs ' + boot.innerW);

      /* ---- lab populated selects ---- */
      const opts = await evaluate(cdp, sessionId, `(() => ({
        docs: document.getElementById('lab-doc').options.length,
        bands: document.getElementById('lab-band').options.length,
        rows: document.querySelectorAll('#lab-compare tbody tr').length,
        digest: document.getElementById('lab-digest').textContent,
      }))()`);
      check(tag + ' lab selects populated and six comparator rows rendered',
        opts.docs === 6 && opts.bands === 5 && opts.rows === 6,
        'docs=' + opts.docs + ' bands=' + opts.bands + ' rows=' + opts.rows);
      check(tag + ' on page digest is a 64 char hex',
        /^sha256 [0-9a-f]{64}$/.test(opts.digest), opts.digest.slice(0, 40));

      /* ---- real click: open the lab tab ---- */
      await realClick(cdp, sessionId, '#tab-lab', tag);
      await new Promise((r) => setTimeout(r, 300));
      const labOpen = await evaluate(cdp, sessionId, `(() => ({
        selected: document.getElementById('tab-lab').getAttribute('aria-selected'),
        panelShown: !document.getElementById('panel-lab').hidden,
        stripBars: document.querySelectorAll('#lab-strip rect').length,
        levers: document.querySelectorAll('#lab-levers li').length,
        focus: document.querySelector('#lab-compare tr.focus-row td .doc-name') ?
          document.querySelector('#lab-compare tr.focus-row td .doc-name').textContent : '',
      }))()`);
      check(tag + ' real click selects lab tab and unhides panel',
        labOpen.selected === 'true' && labOpen.panelShown);
      check(tag + ' sentence strip bars rendered', labOpen.stripBars >= 1,
        'bars=' + labOpen.stripBars);
      check(tag + ' levers list rendered', labOpen.levers >= 1, 'levers=' + labOpen.levers);
      await snap('lab');

      /* ---- ARIA arrow key traversal across all five tabs ---- */
      const arrowOrder = [];
      for (let i = 0; i < 6; i++) {
        await pressKey(cdp, sessionId, 'ArrowLeft', 'ArrowLeft', 37);
        await new Promise((r) => setTimeout(r, 60));
        arrowOrder.push(await evaluate(cdp, sessionId,
          `document.querySelector('.tab[aria-selected="true"]').id`));
      }
      check(tag + ' ArrowLeft walks backward through all five tabs',
        arrowOrder.join(',') === 'tab-dial,tab-bench,tab-jargon,tab-report,tab-lab,tab-dial',
        arrowOrder.join(','));
      await pressKey(cdp, sessionId, 'ArrowRight', 'ArrowRight', 39);
      await pressKey(cdp, sessionId, 'End', 'End', 35);
      await new Promise((r) => setTimeout(r, 60));
      const endTab = await evaluate(cdp, sessionId,
        `document.querySelector('.tab[aria-selected="true"]').id`);
      check(tag + ' End key lands on the lab tab', endTab === 'tab-lab', endTab);
      await pressKey(cdp, sessionId, 'Home', 'Home', 36);
      await new Promise((r) => setTimeout(r, 60));
      const homeTab = await evaluate(cdp, sessionId,
        `document.querySelector('.tab[aria-selected="true"]').id`);
      check(tag + ' Home key returns to the report tab', homeTab === 'tab-report', homeTab);

      /* ---- load a sample document with a real click ---- */
      await realClick(cdp, sessionId, '#tab-lab', tag);
      await new Promise((r) => setTimeout(r, 200));
      await evaluate(cdp, sessionId, `(() => {
        const s = document.getElementById('lab-doc'); s.value = '2';
        s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      await new Promise((r) => setTimeout(r, 250));
      await realClick(cdp, sessionId, '#lab-load', tag);
      await new Promise((r) => setTimeout(r, 400));
      const loaded_doc = await evaluate(cdp, sessionId, `(() => ({
        tab: document.querySelector('.tab[aria-selected="true"]').id,
        words: document.getElementById('input-text').value.split(/\\s+/).length,
        fk: document.getElementById('report-fkgl').textContent,
      }))()`);
      check(tag + ' Load into Editor loads the clinic summary and jumps to the report',
        loaded_doc.tab === 'tab-report' && loaded_doc.words > 40,
        'tab=' + loaded_doc.tab + ' words=' + loaded_doc.words);

      /* ---- XSS probe: pasted markup stays literal ---- */
      await evaluate(cdp, sessionId, `(() => {
        window.__xssFired = false;
        const t = document.getElementById('input-text');
        t.value = 'The cat sat. <img src=x onerror="window.__xssFired=true"> <script>window.__xssFired=true<' + '/script> The dog ran.';
        t.dispatchEvent(new Event('input', { bubbles: true }));
        const s = document.getElementById('lab-doc');
        s.value = '5';
        s.dispatchEvent(new Event('change', { bubbles: true }));
        return true; })()`);
      await new Promise((r) => setTimeout(r, 450));
      await realClick(cdp, sessionId, '#tab-lab', tag);
      await new Promise((r) => setTimeout(r, 450));
      const xss = await evaluate(cdp, sessionId, `(() => ({
        fired: window.__xssFired,
        stripText: document.getElementById('lab-strip').textContent,
        scripts: document.querySelectorAll('#lab-strip script, #lab-compare script, #lab-levers script').length,
        imgs: document.querySelectorAll('#lab-strip img, #lab-compare img, #lab-levers img').length,
      }))()`);
      check(tag + ' pasted markup never executes and never becomes an element',
        xss.fired === false && xss.scripts === 0 && xss.imgs === 0,
        'fired=' + xss.fired + ' scripts=' + xss.scripts + ' imgs=' + xss.imgs);
      check(tag + ' the pasted payload renders as literal text',
        xss.stripText.indexOf('onerror') !== -1 || xss.stripText.indexOf('<img') !== -1 ||
        xss.stripText.indexOf('img') !== -1, xss.stripText.slice(0, 80));

      /* ---- keyboard focusable strip bar + readout ---- */
      const strip = await evaluate(cdp, sessionId, `(() => {
        const bar = document.querySelector('#lab-strip rect[tabindex="0"]');
        if (!bar) return { bar: false };
        bar.focus();
        return { bar: true, readout: document.getElementById('lab-strip-readout').textContent };
      })()`);
      check(tag + ' strip bar takes keyboard focus and drives the readout',
        strip.bar && /Sentence \d+, grade/.test(strip.readout), (strip.readout || '').slice(0, 70));

      /* ---- digest parity inside the live page ---- */
      const digests = await evaluate(cdp, sessionId, `(() => {
        const d = document.getElementById('lab-digest').textContent.replace('sha256 ', '').trim();
        const p = window.PlainPage.lab.payloadFor(window.PlainPage.lab.normalizeState({
          d: 5, b: 1, s: 1, w: 1, t: 4, text: document.getElementById('input-text').value }));
        return { page: d, json: JSON.parse(p.json).digest,
          csv: (p.csv.match(/# sha256: ([0-9a-f]{64})/) || [])[1],
          md: (p.md.match(/sha256: ([0-9a-f]{64})/) || [])[1] };
      })()`);
      check(tag + ' one digest across page, JSON, CSV header and Markdown footer',
        digests.page === digests.json && digests.json === digests.csv && digests.csv === digests.md,
        JSON.stringify(digests).slice(0, 200));

      /* ---- export + verify + tamper demo with real clicks ---- */
      await realClick(cdp, sessionId, '#lab-export-json', tag);
      await new Promise((r) => setTimeout(r, 300));
      const expState = await evaluate(cdp, sessionId, `(() => ({
        box: document.getElementById('lab-verify-text').value.length,
        status: document.getElementById('lab-verify-out').textContent,
      }))()`);
      check(tag + ' export loads the brief into the verify box', expState.box > 500, 'len=' + expState.box);
      await realClick(cdp, sessionId, '#lab-verify-btn', tag);
      await new Promise((r) => setTimeout(r, 300));
      const ver = await evaluate(cdp, sessionId,
        `document.getElementById('lab-verify-out').textContent`);
      check(tag + ' fresh export verifies', /^Verified\./.test(ver), ver.slice(0, 80));
      await realClick(cdp, sessionId, '#lab-tamper-btn', tag);
      await new Promise((r) => setTimeout(r, 300));
      const tampered = await evaluate(cdp, sessionId,
        `document.getElementById('lab-verify-out').textContent`);
      check(tag + ' tamper demo is caught', /Tamper demo/.test(tampered) && /Failed\./.test(tampered),
        tampered.slice(0, 100));

      /* ---- bookmark link with a real click ---- */
      await realClick(cdp, sessionId, '#lab-copy-link', tag);
      await new Promise((r) => setTimeout(r, 300));
      const hashOut = await evaluate(cdp, sessionId, `(() => ({
        shown: !document.getElementById('lab-hash-out').hidden,
        text: document.getElementById('lab-hash-out').textContent,
        hash: location.hash,
      }))()`);
      check(tag + ' bookmark link stamped and shown', hashOut.shown && /#pp=v1\./.test(hashOut.hash),
        hashOut.hash.slice(0, 60));

      /* ---- in page self test runner with a real click ---- */
      await realClick(cdp, sessionId, '#lab-selftest-btn', tag);
      await new Promise((r) => setTimeout(r, 500));
      const selftest = await evaluate(cdp, sessionId, `(() => ({
        summary: document.getElementById('lab-selftest-summary').textContent,
        items: document.querySelectorAll('#lab-selftest-out li').length,
        failed: document.querySelectorAll('#lab-selftest-out .st-fail').length,
      }))()`);
      check(tag + ' in page self tests all pass', /^\d+ of \d+ self tests pass\./.test(selftest.summary)
        && selftest.failed === 0 && selftest.items >= 14,
        selftest.summary + ' items=' + selftest.items + ' failed=' + selftest.failed);
      await snap('selftest');

      /* ---- overflow after the full lab render ---- */
      const post = await evaluate(cdp, sessionId, `(() => ({
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth }))()`);
      check(tag + ' no horizontal overflow after lab render', post.scrollW <= post.innerW,
        post.scrollW + ' vs ' + post.innerW);

      /* ---- full reload restore from a #pp= hash ---- */
      const book = await evaluate(cdp, sessionId, `(() => {
        const L = window.PlainPage.lab;
        return L.encodeBookmark({ d: 3, b: 2, s: 0, w: 1, t: 4, text: '' });
      })()`);
      const loaded2 = cdp.waitFor('Page.loadEventFired', sessionId, 15000);
      await cdp.send('Page.navigate', { url: base + '?restore=1' + book }, sessionId);
      await loaded2;
      await new Promise((r) => setTimeout(r, 600));
      const restored = await evaluate(cdp, sessionId, `(() => ({
        doc: document.getElementById('lab-doc').value,
        band: document.getElementById('lab-band').value,
        split: document.getElementById('opt-split').checked,
        words: document.getElementById('opt-words').checked,
        tab: document.querySelector('.tab[aria-selected="true"]').id,
        focused: document.querySelector('#lab-compare tr.focus-row .doc-name') ?
          document.querySelector('#lab-compare tr.focus-row .doc-name').textContent : '',
      }))()`);
      check(tag + ' #pp= reload restores document, band, toggles and tab',
        restored.doc === '3' && restored.band === '2' && restored.split === false
        && restored.words === true && restored.tab === 'tab-lab',
        JSON.stringify(restored));
      check(tag + ' #pp= restore focuses the transit advisory row',
        restored.focused === 'Transit Service Advisory', restored.focused);

      /* ---- malformed hash falls back to defaults ---- */
      const loaded3 = cdp.waitFor('Page.loadEventFired', sessionId, 15000);
      await cdp.send('Page.navigate', { url: base + '?bad=1#pp=v9.d99.b99.s9.w9.t9.bogus' }, sessionId);
      await loaded3;
      await new Promise((r) => setTimeout(r, 500));
      const fell = await evaluate(cdp, sessionId, `(() => ({
        doc: document.getElementById('lab-doc').value,
        band: document.getElementById('lab-band').value,
        tab: document.querySelector('.tab[aria-selected="true"]').id,
        overflow: document.documentElement.scrollWidth <= window.innerWidth,
      }))()`);
      check(tag + ' malformed hash keeps the page on sane defaults',
        fell.doc === '0' && fell.band === '1' && fell.tab === 'tab-report' && fell.overflow,
        JSON.stringify(fell));

      /* ---- final telemetry ---- */
      check(tag + ' zero console errors', cdp.consoleErrors.length === 0,
        cdp.consoleErrors.slice(0, 3).join(' | '));
      check(tag + ' zero page exceptions', cdp.pageErrors.length === 0,
        cdp.pageErrors.slice(0, 3).join(' | '));
      check(tag + ' zero external network requests', cdp.externalRequests.length === 0,
        cdp.externalRequests.slice(0, 3).join(' | '));
      check(tag + ' zero failed requests', cdp.failedRequests.length === 0,
        cdp.failedRequests.slice(0, 3).join(' | '));
    } finally {
      cdp.close();
    }
  } finally {
    if (!procDone) {
      try { proc.kill('SIGKILL'); } catch (e) { /* noop */ }
      await new Promise((r) => setTimeout(r, 300));
    }
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* noop */ }
  }
}

async function main() {
  const server = await serveStatic();
  const port = server.address().port;
  try {
    check('static server refuses encoded path traversal',
      (await probeStatus(port, '/%2e%2e/%2e%2e/etc/passwd')) === 404);
    check('static server refuses malformed percent encoding',
      (await probeStatus(port, '/%ZZ')) === 404);
    for (const vp of VIEWPORTS) await auditViewport(server, port, vp);
  } finally {
    await new Promise((r) => server.close(r));
  }
  const pass = results.filter((r) => r.ok).length;
  console.log('\n=== PlainPage browser audit ===');
  for (const r of results) console.log((r.ok ? 'ok   ' : 'FAIL ') + r.name + (r.detail ? '  (' + r.detail + ')' : ''));
  console.log('\n' + pass + ' of ' + results.length + ' checks passed.');
  if (failures.length) {
    console.log('failures:');
    for (const f of failures) console.log('  - ' + f);
    process.exitCode = 1;
  }
  if (OUT_TEMP) fs.rmSync(OUT_DIR, { recursive: true, force: true });
}

main().catch((e) => { console.error('audit crashed:', e); process.exitCode = 2; });
