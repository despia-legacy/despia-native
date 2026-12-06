'use strict';

// Host cases of the component elements for Vue 3 and Svelte 5 (despia-native/vue, /svelte), in real Chromium.
// A component element is mounted, an array is set as a property, a DOM event reaches the handler with its detail,
// the ref carries the element, an element class defined after the mount still gets its properties, an unmount
// removes the listener, and nothing is logged as an error or warning. Not part of `npm test` (it needs a browser). Run:
//   npm install --ignore-scripts
//   node test/browser/elements-vue-svelte.browser.js

const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');
const { chromium } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
const APPS = path.join(__dirname, 'elements', 'vue-svelte');
const WORK = path.join(__dirname, '.consumer-elements-vs');
const SRC = path.join(WORK, 'src');
const MODULES = path.join(ROOT, 'node_modules');

function extract() {
  fs.rmSync(WORK, { recursive: true, force: true });
  const target = path.join(WORK, 'node_modules', 'despia-native');
  fs.mkdirSync(target, { recursive: true });
  fs.cpSync(APPS, SRC, { recursive: true });
  const packed = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', WORK], { cwd: ROOT, encoding: 'utf8' }));
  execFileSync('tar', ['-xzf', path.join(WORK, packed[0].filename), '-C', target, '--strip-components=1']);
}

// The Vue compiler is told what a custom element is by the package's own isDespiaElement.
const vuePlugin = {
  name: 'vue',
  setup(build) {
    const sfc = require('vue/compiler-sfc');
    build.onLoad({ filter: /\.vue$/ }, async (args) => {
      const { isDespiaElement } = await import(path.join(WORK, 'node_modules', 'despia-native', 'adapters', 'vue.mjs'));
      const { descriptor } = sfc.parse(fs.readFileSync(args.path, 'utf8'),
        { filename: args.path, templateParseOptions: { isCustomElement: isDespiaElement } });
      const script = sfc.compileScript(descriptor, {
        id: path.basename(args.path), inlineTemplate: true, templateOptions: { compilerOptions: { isCustomElement: isDespiaElement } }
      });
      return { contents: script.content, loader: 'js', resolveDir: path.dirname(args.path) };
    });
  }
};

const sveltePlugin = {
  name: 'svelte',
  setup(build) {
    build.onLoad({ filter: /\.svelte$/ }, async (args) => {
      const { compile } = await import('svelte/compiler');
      const out = compile(fs.readFileSync(args.path, 'utf8'), { filename: args.path, css: 'injected' });
      return { contents: out.js.code, loader: 'js', resolveDir: path.dirname(args.path) };
    });
  }
};

const STACKS = {
  // removesListener: what the framework does with the element's listener when the app unmounts. Neither removes it
  // by hand: the element is dropped from the page with its listener, and nothing else holds it.
  vue: { plugins: [vuePlugin], removesListener: false },
  svelte: { plugins: [sveltePlugin], conditions: ['svelte'], removesListener: false }
};

async function bundle(name) {
  const stack = STACKS[name];
  const out = await esbuild.build({
    entryPoints: [path.join(SRC, name + '.js')], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2022',
    plugins: stack.plugins, conditions: stack.conditions || [], nodePaths: [path.join(WORK, 'node_modules'), MODULES], logLevel: 'error',
    define: {
      'process.env.NODE_ENV': '"development"', __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false'
    }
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
  const first = await page.evaluate(() => {
    const el = document.getElementById('m');
    return { tag: el.tagName, cls: el.getAttribute('class'), aria: el.getAttribute('aria-label'), type: el.mapType, markers: el.markers,
      same: el.markers === window.__page.rows(), refIsEl: window.__page.ref() === el, attr: el.getAttribute('markers') };
  });
  assert.equal(first.tag, 'DESPIA-MAPS-VIEW');
  assert.equal(first.cls, 'h-64 w-1/2');
  assert.equal(first.aria, 'Stops');
  assert.equal(first.type, 'satellite', name + ': a string is set as the property');
  assert.equal(first.same, true, name + ': the array itself is the property, not a copy or text');
  assert.equal(first.attr, null, name + ': the array is not written as attribute text');
  assert.equal(first.refIsEl, true, name + ': the ref is the element');
  await page.evaluate(() => window.__page.setRows([{ id: 'b', lat: 3, lng: 4 }]));
  await settle(page);
  assert.equal(await page.evaluate(() => document.getElementById('m').markers[0].id), 'b', name + ': a new array is written');
  // The event reaches the handler with its detail, once per tap.
  await page.evaluate(() => document.getElementById('m').tap(5, 6));
  await settle(page);
  assert.deepEqual(await page.evaluate(() => window.__log), ['tap 5,6']);
  assert.equal(await page.textContent('#taps'), '1');
  // An element that leaves the page is detached; the one that replaces it is wired once, not twice.
  await page.evaluate(() => { window.__old = document.getElementById('m'); window.__page.setShow(false); });
  await settle(page);
  assert.equal(await page.evaluate(() => window.__old.isConnected), false, name + ': the element is removed from the page');
  assert.equal(await page.evaluate(() => document.getElementById('m')), null);
  await page.evaluate(() => window.__page.setShow(true));
  await settle(page);
  await page.evaluate(() => document.getElementById('m').tap(9, 9));
  await settle(page);
  assert.equal(await page.textContent('#taps'), '2', name + ': a remounted element calls the handler once per event');
  // Unmounting the whole app leaves no element on the page. Whether the framework calls removeEventListener for
  // the element's handler is recorded as it is: this is what each does (see STACKS.removesListener).
  await page.evaluate(() => {
    const el = document.getElementById('m');
    window.__removed = [];
    const remove = el.removeEventListener;
    el.removeEventListener = function (type) { window.__removed.push(type); return remove.apply(this, arguments); };
    window.__unmount();
  });
  await settle(page);
  assert.equal((await page.evaluate(() => window.__removed)).includes('maptap'), STACKS[name].removesListener,
    name + ': removeEventListener on unmount is ' + STACKS[name].removesListener);
  assert.equal(await page.evaluate(() => document.querySelectorAll('despia-maps-view').length), 0, name + ': nothing is left after the app unmounts');
  await page.context().close();

  // 2. The class is defined after the mount: the array written before it is applied through the accessor.
  page = await (await browser.newContext()).newPage();
  watch(page);
  await page.goto(base + name + '.html?late');
  await settle(page);
  await page.evaluate(() => window.__defineLate());
  await settle(page);
  const late = await page.evaluate(() => {
    const el = document.getElementById('m');
    return { own: Object.prototype.hasOwnProperty.call(el, 'markers'), id: el.markers && el.markers[0].id, writes: el._writes };
  });
  assert.deepEqual(late, { own: false, id: 'a', writes: 1 }, name + ': late definition');
  await page.evaluate(() => window.__page.setRows([{ id: 'c', lat: 0, lng: 0 }]));
  await settle(page);
  assert.equal(await page.evaluate(() => document.getElementById('m').markers[0].id), 'c', name + ': later changes use the accessor');
  await page.evaluate(() => document.getElementById('m').tap(2, 3));
  await settle(page);
  assert.equal(await page.textContent('#taps'), '1', name + ': the event of a late element reaches the handler');
  await page.context().close();

  if (errors.length) console.log(errors);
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

(async () => {
  extract();
  const scripts = {};
  for (const name of Object.keys(STACKS)) scripts[name] = await bundle(name);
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
