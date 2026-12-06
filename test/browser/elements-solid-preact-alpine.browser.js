'use strict';

// Host cases of the component elements for Solid (prop: and on:), Preact (properties and on<event>) and Alpine
// (x-effect, x-prop, x-on), in real Chromium. Each stack mounts a stub element (the page-side stand-in of the native
// shim, test/browser/elements/fake-map.js), sets an array as a property, receives a DOM event with its detail, hands
// the element out through its ref, resets a property that is later removed, applies values to an element whose class
// is defined late, and unmounts with no console warning or error. Alpine removes its listener with the element; Solid and
// Preact drop the node and leave its listener on it (nothing in the page can reach it), and the remount is wired once. The apps import the package from the tarball `npm pack` makes.
// Not part of `npm test` (it needs a browser). Run:
//   npm install --ignore-scripts
//   node test/browser/elements-solid-preact-alpine.browser.js            (the cases)
//   node test/browser/elements-solid-preact-alpine.browser.js --mutants  (each mutant must fail the cases)

const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');
const { chromium } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
const WORK = path.join(__dirname, '.consumer-elements-spa');
const FIXTURES = path.join(__dirname, 'elements');
const MODULES = path.join(ROOT, 'node_modules');
const PKG = path.join(WORK, 'node_modules', 'despia-native');

// Each mutant breaks one thing; the cases must notice. `stacks` are the ones that must fail.
const MUTANTS = {
  'property write is a no-op': { stacks: ['preact', 'alpine'], file: 'adapters/elements.write.mjs', from: 'el[name] = values[name];', to: 'void values;' },
  'a removed property keeps its value': { stacks: ['preact'], file: 'adapters/elements.write.mjs', from: 'gone.forEach((name) => { if (el[name] !== undefined) el[name] = undefined; });', to: 'void gone;' },
  'late definition is not applied': { stacks: ['solid', 'alpine'], file: 'adapters/elements.write.mjs', from: 'upgradeOwnProperties(el, BY_TAG[tag]));', to: 'void el);' },
  'late write of a vnode property is skipped': { stacks: ['preact'], file: 'adapters/elements.write.mjs', from: 'upgradeOwnProperties(el, names); write();', to: 'void names;' },
  'solid prop: written as an attribute': { stacks: ['solid'], fixture: ['prop:markers={rows()}', 'attr:markers={String(rows())}'] }
};

function extract(mutant) {
  fs.rmSync(WORK, { recursive: true, force: true });
  fs.mkdirSync(PKG, { recursive: true });
  const packed = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', WORK], { cwd: ROOT, encoding: 'utf8' }));
  execFileSync('tar', ['-xzf', path.join(WORK, packed[0].filename), '-C', PKG, '--strip-components=1']);
  if (mutant && mutant.file) {
    const file = path.join(PKG, mutant.file);
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(text.includes(mutant.from), 'mutant does not apply: ' + mutant.from);
    fs.writeFileSync(file, text.split(mutant.from).join(mutant.to));
  }
}

function solidPlugin(mutant) {
  return {
    name: 'solid',
    setup(build) {
      const babel = require('@babel/core');
      build.onLoad({ filter: /elements[\\/]solid\.jsx$/ }, (args) => {
        let source = fs.readFileSync(args.path, 'utf8');
        if (mutant && mutant.fixture) {
          assert.ok(source.includes(mutant.fixture[0]), 'mutant does not apply to the fixture');
          source = source.replace(mutant.fixture[0], mutant.fixture[1]);
        }
        const out = babel.transformSync(source, { filename: args.path, babelrc: false, configFile: false, presets: [require.resolve('babel-preset-solid')] });
        return { contents: out.code, loader: 'js', resolveDir: path.dirname(args.path) };
      });
    }
  };
}

// `despia-native/<name>` resolves to the unpacked tarball, by the package's own export map, as in an app.
const tarballPlugin = {
  name: 'tarball',
  setup(build) {
    build.onResolve({ filter: /^despia-native(\/|$)/ }, (args) => {
      const map = JSON.parse(fs.readFileSync(path.join(PKG, 'package.json'), 'utf8')).exports;
      const entry = map['.' + args.path.slice('despia-native'.length)];
      return { path: path.join(PKG, (entry.default || entry.import)) };
    });
  }
};

const ENTRIES = { solid: 'solid.jsx', preact: 'preact.jsx', alpine: 'alpine.js' };

async function bundle(name, mutant) {
  const out = await esbuild.build({
    entryPoints: [path.join(FIXTURES, ENTRIES[name])], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2022',
    plugins: [tarballPlugin, solidPlugin(mutant)], nodePaths: [path.join(WORK, 'node_modules'), MODULES], jsx: 'automatic', logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"development"' }
  });
  return out.outputFiles[0].text;
}

const REMOVES_LISTENER = { solid: false, preact: false, alpine: true };
const settle = (page) => page.evaluate(() => new Promise((r) => setTimeout(r, 50)));

async function run(name, browser, base) {
  const errors = [];
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  };

  // 1. The class is defined before the first render.
  let page = await (await browser.newContext()).newPage();
  watch(page);
  await page.goto(base + name + '.html');
  await settle(page);
  const first = await page.evaluate(() => {
    const el = document.getElementById('m');
    const cam = document.getElementById('cam');
    return { tag: el.tagName, cls: el.getAttribute('class'), aria: el.getAttribute('aria-label'), type: el.mapType, markers: el.markers,
      isArray: Array.isArray(el.markers), attr: el.getAttribute('markers'), refIsEl: window.__page.ref() === el, facing: cam.facing,
      camAttr: cam.getAttribute('facing') };
  });
  assert.equal(first.tag, 'DESPIA-MAPS-VIEW');
  assert.equal(first.cls, 'h-64 w-1/2', name + ': class');
  assert.equal(first.aria, 'Stops');
  assert.equal(first.type, 'satellite', name + ': a string property');
  assert.equal(first.isArray, true, name + ': the array is the property, not text');
  assert.equal(first.markers[0].id, 'a');
  assert.equal(first.attr, null, name + ': no attribute text for the array');
  assert.equal(first.refIsEl, true, name + ': the ref is the element');
  assert.equal(first.facing, 'front', name + ': a second component');
  assert.equal(first.camAttr, null);
  // An unchanged value is not written again; a new array is written.
  await page.evaluate(() => { window.__before = document.getElementById('m')._writes; window.__page.setRows(window.__page.rows()); });
  await settle(page);
  assert.equal(await page.evaluate(() => document.getElementById('m')._writes - window.__before), 0, name + ': an unchanged value is not written again');
  await page.evaluate(() => window.__page.setRows([{ id: 'b', lat: 3, lng: 4 }]));
  await settle(page);
  assert.equal(await page.evaluate(() => document.getElementById('m').markers[0].id), 'b', name + ': a new array is written');
  // A property that is removed is reset, so the native side drops the old value; set again, it is written again.
  await page.evaluate(() => window.__page.setRows(undefined));
  await settle(page);
  assert.equal(await page.evaluate(() => document.getElementById('m').markers), undefined, name + ': a removed property is reset');
  await page.evaluate(() => window.__page.setRows([{ id: 'b', lat: 3, lng: 4 }]));
  await settle(page);
  assert.equal(await page.evaluate(() => document.getElementById('m').markers[0].id), 'b', name + ': and written again');
  // The event reaches the handler with its detail, once per tap.
  await page.evaluate(() => document.getElementById('m').tap(5, 6));
  await settle(page);
  assert.deepEqual(await page.evaluate(() => window.__log), ['tap 5,6']);
  assert.equal(await page.textContent('#taps'), '1');
  // Unmount removes the listener; the element mounted again is wired again.
  await page.evaluate(() => { window.__old = document.getElementById('m'); window.__page.setShow(false); });
  await settle(page);
  assert.equal(await page.evaluate(() => document.getElementById('m')), null, name + ': the element is gone');
  assert.equal(await page.evaluate(() => window.__old.isConnected), false, name + ': the old element is detached');
  // Alpine removes its listeners with the element. Solid and Preact drop the detached node and leave its listener on
  // it, so nothing in the page can reach the handler any more; a tap on the node itself is not asserted for them.
  if (REMOVES_LISTENER[name]) {
    await page.evaluate(() => window.__old.tap(7, 8));
    assert.equal(await page.textContent('#taps'), '1', name + ': an unmounted element no longer calls the handler');
  }
  await page.evaluate(() => window.__page.setShow(true));
  await settle(page);
  await page.evaluate(() => document.getElementById('m').tap(9, 9));
  await settle(page);
  assert.equal(await page.textContent('#taps'), '2', name + ': the remounted element is wired once');
  await page.context().close();

  // 2. The class is defined after the first render: values written before it are applied through the accessors.
  page = await (await browser.newContext()).newPage();
  watch(page);
  await page.goto(base + name + '.html?late');
  await settle(page);
  assert.equal(await page.evaluate(() => document.getElementById('m').getAttribute('markers')), null, name + ': no attribute text before the definition');
  await page.evaluate(() => window.__defineLate());
  await settle(page);
  const late = await page.evaluate(() => {
    const el = document.getElementById('m');
    return { own: Object.prototype.hasOwnProperty.call(el, 'markers'), id: el.markers && el.markers[0].id, type: el.mapType,
      facing: document.getElementById('cam').facing };
  });
  assert.deepEqual(late, { own: false, id: 'a', type: 'satellite', facing: 'front' }, name + ': late definition');
  await page.evaluate(() => document.getElementById('m').tap(1, 1));
  await settle(page);
  assert.equal(await page.textContent('#taps'), '1', name + ': the event is wired after a late definition');
  await page.context().close();

  assert.deepEqual(errors, [], name + ': no console errors or warnings');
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

// Runs the stacks and returns the names that failed.
async function runAll(browser, names, mutant) {
  extract(mutant);
  const scripts = {};
  for (const name of names) scripts[name] = await bundle(name, mutant);
  const server = await serve(scripts);
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const failed = [];
  try {
    for (const name of names) {
      try { await run(name, browser, base); } catch (e) { failed.push(name); console.log('chromium ' + name + ': FAIL ' + String(e && e.message || e).split('\n')[0]); }
    }
  } finally { server.close(); }
  return failed;
}

(async () => {
  const browser = await chromium.launch();
  let bad = 0;
  try {
    if (process.argv.includes('--mutants')) {
      for (const [label, mutant] of Object.entries(MUTANTS)) {
        const failed = await runAll(browser, mutant.stacks, mutant);
        const killed = failed.length === mutant.stacks.length;
        console.log('mutant "' + label + '": ' + (killed ? 'killed in ' + failed.join(', ') : 'SURVIVED in ' + mutant.stacks.filter((s) => !failed.includes(s)).join(', ')));
        if (!killed) bad++;
      }
    } else {
      bad = (await runAll(browser, Object.keys(ENTRIES))).length;
    }
  } finally { await browser.close(); fs.rmSync(WORK, { recursive: true, force: true }); }
  process.exit(bad ? 1 : 0);
})();
