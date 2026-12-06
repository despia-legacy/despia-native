'use strict';

// NC44 browser proof (`modal-drawer-browser-fallback`): despia-native/elements gives <despia-ui-drawer> its web behaviour in real
// Chromium. The drawer runs show, close and setDetent and fires open, close and detentchange; a modal drawer with <template slot>
// content and one with a same-app src show that content; a tag that already has a class (the shim's, in the app) is kept.
// The sheet is the package's own despia-native/elements.css, read from the path its export names.
// Not part of `npm test` (it needs a browser). Run:
//   NODE_PATH=<dir with playwright-core> PLAYWRIGHT_BROWSERS_PATH=<browsers> node test/browser/web-elements.browser.js

const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { chromium } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="/drawer.css">
<style>body{margin:0;font:16px sans-serif}</style></head><body>
<p id="page">page</p>
<despia-ui-drawer id="tpl" modal title="Filters">
  <template slot="header"><span id="h">Two filters on</span></template>
  <template><div class="row" id="row1">Open now</div><div class="row" id="row2">Under 20</div></template>
  <template slot="footer"><button id="f" type="button" data-despia-drawer-close>Show results</button></template>
</despia-ui-drawer>
<despia-ui-drawer id="src" modal title="Account" src="/panel.html"></despia-ui-drawer>
<despia-ui-drawer id="live"><div id="live-body">live content</div></despia-ui-drawer>
<script type="module">
  import { register, BEHAVIORS } from '/elements.web.mjs';
  window.__register = register; window.__BEHAVIORS = BEHAVIORS; window.__ready = true;
</script></body></html>`;

const SHIM_PAGE = `<!doctype html><html><body><despia-ui-drawer id="d"></despia-ui-drawer>
<script>
  // The shim's class, defined at document start, before the package is imported.
  window.ShimDrawer = class extends HTMLElement { get fromShim() { return true; } };
  customElements.define('despia-ui-drawer', window.ShimDrawer);
</script>
<script type="module">
  import { register } from '/elements.web.mjs';
  window.__result = register(window); window.__ready = true;
</script></body></html>`;

const FILES = {
  '/': ['text/html', PAGE],
  '/shim': ['text/html', SHIM_PAGE],
  '/panel.html': ['text/html', '<!doctype html><html><body><h1 id="panel">Account panel</h1></body></html>'],
  '/drawer.css': ['text/css', read(require('../../package.json').exports['./elements.css'].default.slice(2))],
  '/elements.web.mjs': ['text/javascript', read('adapters/elements.web.mjs')],
  '/elements.drawer.mjs': ['text/javascript', read('adapters/elements.drawer.mjs')]
};

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const file = FILES[req.url.split('?')[0]];
      if (!file) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': file[0] });
      res.end(file[1]);
    }).listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function main() {
  const server = await serve();
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const problems = [];
  const log = [];
  const check = (name, fn) => fn().then(() => log.push('PASS ' + name), (e) => { problems.push(name); log.push('FAIL ' + name + ': ' + e.message); });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
    await page.goto(base + '/');
    await page.waitForFunction('window.__ready === true');

    await check('the drawer tag is defined by the package', async () => {
      assert.equal(await page.evaluate(() => typeof customElements.get('despia-ui-drawer')), 'function');
      assert.equal(await page.evaluate(() => Object.keys(window.__BEHAVIORS).join()), 'drawer');
    });

    await check('show, setDetent and close run and fire open, detentchange and close', async () => {
      const out = await page.evaluate(async () => {
        const el = document.getElementById('live');
        const seen = [];
        ['open', 'close', 'detentchange'].forEach((n) => el.addEventListener(n, (e) => seen.push([n, e.detail])));
        const closedFirst = getComputedStyle(el).display;
        const shown = await el.show('half');
        const open = [el.open, el.hasAttribute('open'), getComputedStyle(el).position, el.offsetHeight];
        const set = await el.setDetent('full');
        const full = [el.detent, el.getAttribute('detent'), el.offsetHeight];
        const closed = await el.close();
        return { seen, closedFirst, shown, open, set, full, closed, after: [el.open, el.hasAttribute('open'), getComputedStyle(el).display] };
      });
      assert.equal(out.closedFirst, 'none');
      assert.deepEqual(out.shown, { detent: 'half' });
      assert.equal(out.open[0], true); assert.equal(out.open[1], true); assert.equal(out.open[2], 'fixed'); assert.ok(out.open[3] > 300);
      assert.deepEqual(out.set, { detent: 'full' });
      assert.equal(out.full[0], 'full'); assert.equal(out.full[1], 'full'); assert.ok(out.full[2] > out.open[3], 'full is taller than half');
      assert.deepEqual(out.closed, { reason: 'method' });
      assert.deepEqual(out.after, [false, false, 'none']);
      assert.deepEqual(out.seen.map((s) => s[0]), ['open', 'detentchange', 'close']);
      assert.deepEqual(out.seen[0][1], { detent: 'half' });
      assert.deepEqual(out.seen[1][1], { detent: 'full', from: 'half' });
      assert.deepEqual(out.seen[2][1], { reason: 'method' });
    });

    await check('the open attribute alone opens and closes it (two-way state)', async () => {
      const out = await page.evaluate(async () => {
        const el = document.getElementById('live');
        const seen = [];
        ['open', 'close'].forEach((n) => el.addEventListener(n, () => seen.push(n)));
        el.setAttribute('open', '');
        await new Promise((r) => setTimeout(r, 50));
        const a = getComputedStyle(el).display;
        el.removeAttribute('open');
        await new Promise((r) => setTimeout(r, 50));
        return { seen, a, b: getComputedStyle(el).display };
      });
      assert.deepEqual(out.seen, ['open', 'close']); assert.notEqual(out.a, 'none'); assert.equal(out.b, 'none');
    });

    await check('a modal drawer with <template slot> content shows it, and removes it on close', async () => {
      await page.evaluate(() => document.getElementById('tpl').show());
      const shown = await page.evaluate(() => {
        const el = document.getElementById('tpl');
        const box = (id) => { const n = el.querySelector('#' + id); if (!n) return null; const r = n.getBoundingClientRect(); return { w: r.width, h: r.height, inside: el.contains(n), text: n.textContent }; };
        const at = (id) => { const r = el.querySelector('#' + id).getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!top && el.contains(top); };
        return { h: box('h'), r1: box('row1'), r2: box('row2'), f: box('f'), on: [at('h'), at('row1'), at('f')], scrim: !!document.querySelector('[data-despia-chrome="scrim"]'), templatesKept: el.querySelectorAll('template').length };
      });
      assert.equal(shown.h.text, 'Two filters on'); assert.ok(shown.h.w > 0 && shown.h.h > 0);
      assert.equal(shown.r1.text, 'Open now'); assert.ok(shown.r1.h > 0); assert.equal(shown.r2.text, 'Under 20');
      assert.equal(shown.f.text, 'Show results'); assert.ok(shown.f.h > 0);
      assert.deepEqual(shown.on, [true, true, true], 'the content is on top, not hidden behind the page');
      assert.equal(shown.scrim, true); assert.equal(shown.templatesKept, 3, 'the templates stay, the content is copied');
      // The footer button closes it from inside the copied content.
      await page.click('#tpl #f');
      await page.waitForFunction(() => !document.getElementById('tpl').open);
      const gone = await page.evaluate(() => { const el = document.getElementById('tpl'); return [el.querySelector('#row1'), el.querySelector('#h'), document.querySelector('[data-despia-chrome="scrim"]')].map((n) => n === null); });
      assert.deepEqual(gone, [true, true, true]);
      // And it can open again with the same content.
      await page.evaluate(() => document.getElementById('tpl').show());
      assert.equal(await page.evaluate(() => document.querySelectorAll('#tpl #row1').length), 1);
      await page.evaluate(() => document.getElementById('tpl').close());
    });

    await check('a modal drawer with a same-app src shows that page, and a foreign src is refused', async () => {
      await page.evaluate(() => document.getElementById('src').show());
      await page.waitForSelector('#src iframe');
      let frame = null;
      for (let i = 0; i < 50 && !frame; i++) { frame = page.frames().find((f) => f.url().endsWith('/panel.html')); if (!frame) await page.waitForTimeout(100); }
      assert.ok(frame, 'the iframe loaded the page');
      await frame.waitForSelector('#panel');
      assert.equal(await frame.textContent('#panel'), 'Account panel');
      const w = await page.evaluate(() => { const r = document.querySelector('#src iframe').getBoundingClientRect(); return [r.width, r.height]; });
      assert.ok(w[0] > 100 && w[1] > 100, 'the iframe is drawn: ' + w);
      await page.evaluate(() => document.getElementById('src').close());
      const refused = await page.evaluate(async () => {
        const el = document.getElementById('src');
        el.setAttribute('src', 'https://example.com/x');
        const seen = [];
        el.addEventListener('error', (e) => seen.push(e.detail.code));
        const rejected = await el.show().then(() => null, (e) => e.code);
        return { rejected, seen, open: el.open, frames: el.querySelectorAll('iframe').length };
      });
      assert.deepEqual(refused, { rejected: 'bad_attribute', seen: ['bad_attribute'], open: false, frames: 0 });
    });

    await check('a tag that already has a class (the shim\'s) wins and is not redefined', async () => {
      const shim = await browser.newPage();
      await shim.goto(base + '/shim');
      await shim.waitForFunction('window.__ready === true');
      const out = await shim.evaluate(() => ({ result: window.__result, same: customElements.get('despia-ui-drawer') === window.ShimDrawer,
        upgraded: document.getElementById('d').fromShim === true, noShow: typeof document.getElementById('d').show }));
      assert.deepEqual(out.result, { registered: [], skipped: ['despia-ui-drawer'] });
      assert.equal(out.same, true); assert.equal(out.upgraded, true); assert.equal(out.noShow, 'undefined');
      await shim.close();
    });

    await check('nothing was logged as an error or a warning', async () => { assert.deepEqual(errors, []); });
  } finally {
    await browser.close();
    server.close();
  }
  console.log(log.join('\n'));
  if (problems.length) { console.error('FAILED: ' + problems.join(', ')); process.exit(1); }
  console.log('chromium web-elements: PASS (' + log.length + ' checks)');
}

main().catch((e) => { console.error(e); process.exit(1); });
