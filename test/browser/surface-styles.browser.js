'use strict';

// HP9 browser proof: despia.surface.open mirrors the page's styles into the surface and keeps them in sync,
// in real Chromium (the Android System WebView engine) and real WebKit (the WKWebView engine).
// Not part of `npm test` (it needs browsers). Run:
//   NODE_PATH=<dir with playwright-core> node test/browser/surface-styles.browser.js
// Three styling stacks: plain CSS (link + style), CSS-in-JS through the CSSOM (how emotion and
// styled-components write in production), and Tailwind-style utilities with `class="dark"` and CSS variables;
// plus adoptedStyleSheets (Lit).

const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { chromium, webkit } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
// The built-in despia layer (it carries despia.surface), injected before the package as the app does.
const LAYER = '(' + fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'despia-builtin-shim.js'), 'utf8') +
  ")(window, { platform: 'android', send: function () { return Promise.reject(new Error('no native')); } });";

const PAGE = `<!doctype html><html lang="en" data-theme="light"><head>
<link rel="stylesheet" href="/plain.css">
<style id="inline">.inline { color: rgb(0, 0, 255); }</style>
<style id="cssinjs"></style>
<link rel="stylesheet" href="/tailwind.css">
<script src="/layer.js"></script>
<script src="/index.js"></script>
</head><body><p>page</p>
<script>
  // A fake Android surface channel: every action is answered ok.
  window.__despiaSurfaceNative = {
    postMessage(json) {
      const m = JSON.parse(json);
      if (m.action === 'surface.watch') return; // stays pending: the host never closes it on its own
      setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify({ call: m.call, ok: true }) }), 0);
    }
  };
</script></body></html>`;

const FILES = {
  '/': ['text/html', PAGE],
  '/layer.js': ['text/javascript', LAYER],
  '/index.js': ['text/javascript', fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8')],
  '/plain.css': ['text/css', '.plain { color: rgb(255, 0, 0); } .own { color: rgb(1, 1, 1); }'],
  '/tailwind.css': ['text/css',
    ':root { --brand: rgb(10, 20, 30); } .dark { --brand: rgb(200, 210, 220); }' +
    ' .text-brand { color: var(--brand); } .dark .dark\\:bg-black { background-color: rgb(0, 0, 0); }' +
    ' [data-theme="contrast"] .themed { color: rgb(7, 7, 7); }'],
  '/late.css': ['text/css', '.late { color: rgb(0, 128, 0); }'],
  '/off.css': ['text/css', '.off { color: rgb(33, 33, 33); }'],
  '/alt.css': ['text/css', '.alt { color: rgb(55, 55, 55); }'],
  '/loff.css': ['text/css', '.loff { color: rgb(88, 88, 88); }']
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

// Runs in the page. Returns the computed colors of probe elements in the surface after each step.
async function scenario() {
  const out = {};
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const s = await window.despia.surface.open({ host: 'sheet' });
  const d = s.document;
  const probe = (cls) => {
    let el = d.querySelector('.' + cls.replace(/:/g, '\\:'));
    if (!el) { el = d.createElement('div'); el.className = cls; d.body.appendChild(el); }
    return el;
  };
  const color = (cls) => s.window.getComputedStyle(probe(cls)).color;
  const bg = (cls) => s.window.getComputedStyle(probe(cls)).backgroundColor;
  // Wait for the mirrored <link>s to load in the surface.
  for (let i = 0; i < 100 && d.querySelectorAll('link[data-despia-mirror]').length < 2; i++) await frame();
  for (let i = 0; i < 100 && color('plain') !== 'rgb(255, 0, 0)'; i++) await frame();
  for (let i = 0; i < 100 && color('text-brand') !== 'rgb(10, 20, 30)'; i++) await frame();

  out.marker = d.documentElement.dataset.despiaSurface ? 'kept' : 'lost';
  out.plain = color('plain');
  out.inline = color('inline');
  out.brandLight = color('text-brand');
  out.lang = d.documentElement.getAttribute('lang');

  // A surface's own style comes after the mirrored ones, so it wins at equal specificity.
  const own = d.createElement('style'); own.textContent = '.own { color: rgb(2, 2, 2); }'; d.head.appendChild(own);
  out.ownWins = color('own');

  // CSS-in-JS: rules inserted through the CSSOM after the surface opened (no DOM change at all).
  const sheet = document.getElementById('cssinjs').sheet;
  sheet.insertRule('.css-1x2y { color: rgb(255, 165, 0); }', 0);
  out.cssomSameFrame = color('css-1x2y'); // read before any frame passes
  sheet.insertRule('.css-1x2y { color: rgb(128, 0, 128); }', 1);
  await Promise.resolve(); await Promise.resolve();
  out.cssomUpdated = color('css-1x2y');
  sheet.deleteRule(1);
  await Promise.resolve(); await Promise.resolve();
  out.cssomDeleted = color('css-1x2y');

  // CSS-in-JS in development mode: a <style> tag added with text later.
  const added = document.createElement('style');
  added.textContent = '.sc-abc { color: rgb(0, 255, 255); }';
  document.head.appendChild(added);
  await Promise.resolve(); await Promise.resolve();
  out.addedTag = color('sc-abc');
  added.textContent = '.sc-abc { color: rgb(255, 0, 255); }';
  await Promise.resolve(); await Promise.resolve();
  out.editedTag = color('sc-abc');
  added.remove();
  await Promise.resolve(); await Promise.resolve();
  out.removedTag = color('sc-abc');

  // Tailwind dark mode and themes: attributes on <html>.
  document.documentElement.classList.add('dark');
  document.documentElement.setAttribute('data-theme', 'contrast');
  await Promise.resolve(); await Promise.resolve();
  out.brandDark = color('text-brand');
  out.darkBg = bg('dark:bg-black');
  out.themed = color('themed');
  out.markerAfterHtmlSync = d.documentElement.dataset.despiaSurface ? 'kept' : 'lost';

  // A stylesheet link added later.
  const late = document.createElement('link'); late.rel = 'stylesheet'; late.href = '/late.css';
  document.head.appendChild(late);
  for (let i = 0; i < 100 && color('late') !== 'rgb(0, 128, 0)'; i++) await frame();
  out.lateLink = color('late');

  // adoptedStyleSheets (Lit and constructable sheets).
  if ('adoptedStyleSheets' in document) {
    const lit = new CSSStyleSheet(); lit.replaceSync('.lit { color: rgb(9, 9, 9); }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, lit];
    await Promise.resolve(); await Promise.resolve();
    out.adopted = color('lit');
    lit.replaceSync('.lit { color: rgb(8, 8, 8); }');
    await Promise.resolve(); await Promise.resolve();
    out.adoptedReplaced = color('lit');
  }

  // Order: mirrored nodes first in the surface head, in page order.
  out.order = Array.from(d.head.children).map((n) => n.hasAttribute('data-despia-mirror') ? 'm' : 'own').join('');

  // Close stops the mirror and restores the page's CSSOM methods.
  const before = CSSStyleSheet.prototype.insertRule;
  s.close();
  out.cssomRestored = CSSStyleSheet.prototype.insertRule !== before &&
    String(CSSStyleSheet.prototype.insertRule).includes('[native code]');

  // styles: false opens an unstyled surface.
  const bare = await window.despia.surface.open({ host: 'sheet', styles: false });
  out.bareStyles = bare.document.querySelectorAll('[data-despia-mirror]').length;
  bare.close();
  try { await window.despia.surface.open({ host: 'sheet', styles: 'yes' }); out.badStyles = 'opened'; }
  catch (e) { out.badStyles = e.code; }
  return out;
}

// The review findings on #9, each as a check: dropped adopted sheets leave the surface; a sheet adopted on its
// own (no CSSOM edit in the same task) and a push are both mirrored; a page wrapper on insertRule survives the
// last close; disabled and alternate stylesheets and a non-CSS <style type> stay off; the surface's own <html>
// attributes are kept.
async function regressions() {
  const out = {};
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const tick = async () => { await Promise.resolve(); await Promise.resolve(); };
  document.adoptedStyleSheets = [];
  const s = await window.despia.surface.open({ host: 'sheet' });
  const d = s.document;
  const probe = (cls) => {
    let el = d.querySelector('.' + cls);
    if (!el) { el = d.createElement('div'); el.className = cls; d.body.appendChild(el); }
    return s.window.getComputedStyle(el).color;
  };

  // Adopt a prebuilt sheet on its own: the setter alone must trigger a sync.
  const themeA = new CSSStyleSheet(); themeA.replaceSync('.theme { color: rgb(11, 11, 11); }');
  const themeB = new CSSStyleSheet(); themeB.replaceSync('.theme { color: rgb(22, 22, 22); }');
  await tick();
  document.adoptedStyleSheets = [themeA];
  await tick();
  out.adoptAlone = probe('theme');
  document.adoptedStyleSheets = [themeB];
  await tick();
  out.switchTheme = probe('theme');
  // Drop it: the surface copy must go too.
  document.adoptedStyleSheets = [];
  await tick();
  out.dropped = probe('theme');
  out.adoptedCount = d.adoptedStyleSheets.length;
  // Push in place (no setter): picked up within a frame or two.
  document.adoptedStyleSheets.push(themeA);
  await frame(); await frame(); await tick();
  out.pushed = probe('theme');
  document.adoptedStyleSheets = [];
  await tick();
  // Adopt and edit in the same task (the path older code handled), then drop: the copy must leave the surface.
  const edited = new CSSStyleSheet();
  document.adoptedStyleSheets = [edited];
  edited.replaceSync('.edited { color: rgb(66, 66, 66); }');
  await tick();
  out.editedIn = probe('edited');
  document.adoptedStyleSheets = [];
  await tick();
  out.editedDropped = probe('edited');

  // Disabled link, alternate stylesheet, non-CSS <style type>.
  const dis = document.createElement('link'); dis.rel = 'stylesheet'; dis.href = '/off.css'; dis.disabled = true;
  const alt = document.createElement('link'); alt.rel = 'alternate stylesheet'; alt.title = 'Alt'; alt.href = '/alt.css';
  const tpl = document.createElement('style'); tpl.type = 'text/x-template'; tpl.textContent = '.tpl { color: rgb(44, 44, 44); }';
  document.head.append(dis, alt, tpl);
  for (let i = 0; i < 30; i++) await frame();
  out.disabledLink = probe('off');
  out.alternateLink = probe('alt');
  out.templateStyle = probe('tpl');
  out.altRel = (d.querySelector('link[title="Alt"]') || {}).rel || 'missing';
  dis.disabled = false;
  for (let i = 0; i < 60 && probe('off') !== 'rgb(33, 33, 33)'; i++) await frame();
  out.reenabled = probe('off');
  dis.remove(); alt.remove(); tpl.remove();

  // A sheet switched off from script: a <style> already off at open time would need a new surface, so this
  // checks a live toggle on a <style> and on a loaded <link>.
  const sty = document.createElement('style'); sty.textContent = '.soff { color: rgb(77, 77, 77); }';
  const lnk = document.createElement('link'); lnk.rel = 'stylesheet'; lnk.href = '/loff.css';
  document.head.append(sty, lnk);
  for (let i = 0; i < 60 && probe('loff') !== 'rgb(88, 88, 88)'; i++) await frame();
  out.styleOn = probe('soff');
  sty.sheet.disabled = true;
  lnk.sheet.disabled = true;
  await tick();
  out.styleSheetOff = probe('soff');
  out.linkSheetOff = probe('loff');
  sty.sheet.disabled = false;
  await tick();
  out.styleSheetBack = probe('soff');
  sty.remove(); lnk.remove();
  await tick();
  // Already off when the surface opens.
  const pre = document.createElement('style'); pre.textContent = '.pre { color: rgb(99, 99, 99); }';
  document.head.append(pre);
  pre.sheet.disabled = true;
  const s2 = await window.despia.surface.open({ host: 'sheet' });
  const el2 = s2.document.createElement('div'); el2.className = 'pre'; s2.document.body.appendChild(el2);
  out.preOff = s2.window.getComputedStyle(el2).color;
  s2.close();
  pre.remove();

  // The surface's own <html> attribute stays; a page attribute the surface already had is not forced on it.
  d.documentElement.setAttribute('data-surface-own', 'x');
  d.documentElement.setAttribute('dir', 'rtl');
  document.documentElement.setAttribute('dir', 'ltr');
  document.documentElement.classList.toggle('flip');
  await tick();
  out.ownAttr = d.documentElement.getAttribute('data-surface-own');
  out.ownDir = d.documentElement.getAttribute('dir');
  document.documentElement.removeAttribute('dir');
  document.documentElement.classList.toggle('flip');

  // A page wrapper installed after the surface opened survives the last close.
  let calls = 0;
  const pageWrapped = CSSStyleSheet.prototype.insertRule;
  CSSStyleSheet.prototype.insertRule = function () { calls++; return pageWrapped.apply(this, arguments); };
  s.close();
  const extra = new CSSStyleSheet();
  extra.insertRule('.z { color: red; }', 0);
  out.pageWrapperKept = calls === 1;
  return out;
}

const EXPECT_REGRESSIONS = {
  adoptAlone: 'rgb(11, 11, 11)',
  switchTheme: 'rgb(22, 22, 22)',
  dropped: 'rgb(0, 0, 0)',
  adoptedCount: 0,
  pushed: 'rgb(11, 11, 11)',
  editedIn: 'rgb(66, 66, 66)',
  editedDropped: 'rgb(0, 0, 0)',
  disabledLink: 'rgb(0, 0, 0)',
  alternateLink: 'rgb(0, 0, 0)',
  templateStyle: 'rgb(0, 0, 0)',
  altRel: 'alternate stylesheet',
  reenabled: 'rgb(33, 33, 33)',
  styleOn: 'rgb(77, 77, 77)',
  styleSheetOff: 'rgb(0, 0, 0)',
  linkSheetOff: 'rgb(0, 0, 0)',
  styleSheetBack: 'rgb(77, 77, 77)',
  preOff: 'rgb(0, 0, 0)',
  ownAttr: 'x',
  ownDir: 'rtl',
  pageWrapperKept: true
};

const EXPECT = {
  marker: 'kept',
  plain: 'rgb(255, 0, 0)',
  inline: 'rgb(0, 0, 255)',
  brandLight: 'rgb(10, 20, 30)',
  lang: 'en',
  ownWins: 'rgb(2, 2, 2)',
  cssomUpdated: 'rgb(128, 0, 128)',
  cssomDeleted: 'rgb(255, 165, 0)',
  addedTag: 'rgb(0, 255, 255)',
  editedTag: 'rgb(255, 0, 255)',
  removedTag: 'rgb(0, 0, 0)',
  brandDark: 'rgb(200, 210, 220)',
  darkBg: 'rgb(0, 0, 0)',
  themed: 'rgb(7, 7, 7)',
  markerAfterHtmlSync: 'kept',
  lateLink: 'rgb(0, 128, 0)',
  adopted: 'rgb(9, 9, 9)',
  adoptedReplaced: 'rgb(8, 8, 8)',
  cssomRestored: true,
  bareStyles: 0,
  badStyles: 'bad_options'
};

(async () => {
  const server = await serve();
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  let failed = 0;
  for (const [name, type] of [['chromium', chromium], ['webkit', webkit]]) {
    const browser = await type.launch();
    try {
      const page = await browser.newPage();
      page.on('pageerror', (e) => console.log(name, 'pageerror', e.message));
      await page.goto(url);
      const got = await page.evaluate(scenario);
      const page2 = await browser.newPage();
      page2.on('pageerror', (e) => console.log(name, 'pageerror', e.message));
      await page2.goto(url);
      const got2 = await page2.evaluate(regressions);
      const version = browser.version();
      const results = [];
      for (const [want, have] of [[EXPECT, got], [EXPECT_REGRESSIONS, got2]]) {
        Object.keys(want).forEach((k) => {
          let ok = true;
          try { assert.deepStrictEqual(have[k], want[k]); } catch (e) { ok = false; }
          results.push({ k, ok, have: have[k], want: want[k] });
        });
      }
      const misses = results.filter((r) => !r.ok);
      // The first CSSOM read happens before any microtask: mirroring is batched per microtask, so the
      // rule shows after one microtask, still well before the next frame. Reported, not asserted.
      console.log(`${name} ${version}: ${results.length - misses.length}/${results.length} pass` +
        `; same-task CSSOM read: ${got.cssomSameFrame}; head order: ${got.order}`);
      misses.forEach((r) => console.log(`  FAIL ${r.k}: got ${JSON.stringify(r.have)}, want ${JSON.stringify(r.want)}`));
      failed += misses.length;
    } finally {
      await browser.close();
    }
  }
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
