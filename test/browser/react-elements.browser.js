'use strict';

// Host cases of the component elements for React 18 and React 19 (despia-native/react), in real Chromium.
// A component element is mounted, an array is set as a property, a DOM event reaches onMapTap, the ref carries
// the element, useNative is false in a browser, and an element defined after the first render still gets its
// properties. Not part of `npm test` (it needs a browser). Run:
//   npm install --ignore-scripts && npm install --ignore-scripts --prefix test/browser/react18
//   node test/browser/react-elements.browser.js

const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');
const { chromium } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
const WORK = path.join(__dirname, '.consumer-elements');
const MODULES = path.join(ROOT, 'node_modules');
const react18 = path.join(__dirname, 'react18', 'node_modules');
const STACKS = {
  react19: { version: /^19\./ },
  react18: { version: /^18\./, alias: { react: path.join(react18, 'react'), 'react-dom': path.join(react18, 'react-dom') } }
};

function extract() {
  fs.rmSync(WORK, { recursive: true, force: true });
  const target = path.join(WORK, 'node_modules', 'despia-native');
  fs.mkdirSync(target, { recursive: true });
  const packed = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', WORK], { cwd: ROOT, encoding: 'utf8' }));
  execFileSync('tar', ['-xzf', path.join(WORK, packed[0].filename), '-C', target, '--strip-components=1']);
}

async function bundle(stack) {
  const out = await esbuild.build({
    entryPoints: [path.join(__dirname, 'elements', 'react.jsx')], bundle: true, write: false, format: 'iife', platform: 'browser',
    target: 'es2022', alias: stack.alias || {}, nodePaths: [path.join(WORK, 'node_modules'), MODULES], jsx: 'automatic',
    logLevel: 'error', define: { 'process.env.NODE_ENV': '"development"' }
  });
  return out.outputFiles[0].text;
}

const settle = (page) => page.evaluate(() => new Promise((r) => setTimeout(r, 50)));

async function run(name, browser, base) {
  const errors = [];
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  };

  // 1. The element class exists before the first render.
  let page = await (await browser.newContext()).newPage();
  watch(page);
  await page.goto(base + name + '.html');
  await settle(page);
  assert.equal(await page.textContent('#native'), 'false', name + ': useNative is false in a browser');
  const first = await page.evaluate(() => {
    const el = document.getElementById('m');
    return { tag: el.tagName, cls: el.getAttribute('class'), aria: el.getAttribute('aria-label'), type: el.mapType, markers: el.markers,
      same: el.markers === window.__page.rows(), refIsEl: window.__page.ref.current === el, camera: document.getElementById('cam').tagName };
  });
  assert.equal(first.tag, 'DESPIA-MAPS-VIEW');
  assert.equal(first.cls, 'h-64 w-1/2', name + ': className becomes the class attribute');
  assert.equal(first.aria, 'Stops');
  assert.equal(first.type, 'satellite');
  assert.equal(first.same, true, name + ': the array itself is the property, not a copy or text');
  assert.equal(first.refIsEl, true, name + ': the ref is the element');
  assert.equal(first.camera, 'DESPIA-CAMERA-VIEW');
  // Writes happen once per change, not once per render.
  await page.evaluate(() => { window.__before = document.getElementById('m')._writes; window.__page.setTick(1); });
  await settle(page);
  assert.equal(await page.textContent('#tick'), '1', name + ': the component rendered again');
  assert.equal(await page.evaluate(() => document.getElementById('m')._writes - window.__before), 0, name + ': an unchanged value is not written again');
  await page.evaluate(() => window.__page.setRows([{ id: 'b', lat: 3, lng: 4 }]));
  await settle(page);
  assert.equal(await page.evaluate(() => document.getElementById('m').markers[0].id), 'b', name + ': a new array is written');
  // A callback ref receives the element.
  assert.equal(await page.evaluate(() => window.__cbEl === document.getElementById('cb')), true, name + ': a callback ref gets the element');
  // A property that goes back to undefined is reset on the element.
  await page.evaluate(() => window.__page.setUseRows(false));
  await settle(page);
  assert.equal(await page.evaluate(() => document.getElementById('m').markers), undefined, name + ': an undefined prop is reset');
  await page.evaluate(() => window.__page.setUseRows(true));
  await settle(page);
  // React 19 may use the tag itself.
  if (name === 'react19') {
    assert.equal(await page.evaluate(() => document.getElementById('bare').markers === window.__page.rows()), true, 'react19: the bare tag gets the array as a property');
    await page.evaluate(() => document.getElementById('bare').tap(1, 1));
    assert.equal(await page.evaluate(() => window.__log.includes('bare 1')), true, 'react19: the bare tag event');
  }
  // The event reaches the handler, with detail, once per tap even under StrictMode.
  await page.evaluate(() => document.getElementById('m').tap(5, 6));
  await settle(page);
  assert.deepEqual(await page.evaluate(() => window.__log.filter((l) => l.startsWith('tap'))), ['tap 5,6 b'], name + ': the handler is the one of the latest render');
  assert.equal(await page.textContent('#taps'), '1');
  // Unmount removes the listener; a second element after remount is wired again.
  await page.evaluate(() => { window.__old = document.getElementById('m'); window.__page.setShow(false); });
  await settle(page);
  await page.evaluate(() => window.__old.tap(7, 8));
  assert.equal(await page.textContent('#taps'), '1', name + ': an unmounted element no longer calls the handler');
  await page.evaluate(() => window.__page.setShow(true));
  await settle(page);
  await page.evaluate(() => document.getElementById('m').tap(9, 9));
  await settle(page);
  assert.equal(await page.textContent('#taps'), '2');
  await page.context().close();

  // 2. The class is defined after the first render: values set before it are applied through the accessor.
  page = await (await browser.newContext()).newPage();
  watch(page);
  await page.goto(base + name + '.html?late');
  await settle(page);
  await page.evaluate(() => window.__defineLate());
  await settle(page);
  const late = await page.evaluate(() => {
    const el = document.getElementById('m');
    return { own: Object.prototype.hasOwnProperty.call(el, 'markers'), id: el.markers && el.markers[0].id, type: el.mapType };
  });
  assert.deepEqual(late, { own: false, id: 'a', type: 'satellite' }, name + ': late definition');
  await page.context().close();

  assert.deepEqual(errors.filter((e) => !/Download the React DevTools/.test(e)), [], name + ': no console errors or warnings');
  console.log('chromium ' + name + ': PASS');
}

function serve(scripts) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const [, name, ext] = /^\/(\w+)\.(html|js)/.exec(req.url) || [];
      if (!scripts[name]) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': ext === 'js' ? 'text/javascript' : 'text/html' });
      if (ext === 'js') { res.end(scripts[name]); return; }
      res.end('<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"></head><body><div id="root"></div><script src="/' + name + '.js"></script></body></html>');
    }).listen(0, '127.0.0.1', () => resolve(server));
  });
}

(async () => {
  extract();
  const scripts = {};
  for (const name of Object.keys(STACKS)) scripts[name] = await bundle(STACKS[name]);
  const server = await serve(scripts);
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  let failed = 0;
  try {
    for (const name of Object.keys(STACKS)) {
      try { await run(name, browser, base); } catch (e) { failed++; console.log('chromium ' + name + ': FAIL ' + (e && e.stack || e)); }
    }
  } finally { await browser.close(); server.close(); fs.rmSync(WORK, { recursive: true, force: true }); }
  process.exit(failed ? 1 : 0);
})();
