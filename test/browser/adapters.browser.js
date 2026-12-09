'use strict';

// Browser proof for the framework adapters (despia-native/react, /vue and so on), in real Chromium and real
// WebKit. In every stack one store drives both the page and the surface, input events inside the surface reach
// the framework, and the surface follows the app's open state, a close by the host and an unmount.
// Not part of `npm test` (it needs browsers). Run:
//   npm install --ignore-scripts && npm install --ignore-scripts --prefix test/browser/react18
//   npm run test:browser            (all stacks; `node test/browser/adapters.browser.js vue lit` for some)
// The apps import the package as an app does: from the tarball `npm pack` makes.

const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');
const { chromium, webkit } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
// The built-in despia layer (it carries despia.surface), injected before the package as the app does.
const LAYER = '(' + fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'despia-builtin-shim.js'), 'utf8') +
  ")(window, { platform: 'android', send: function () { return Promise.reject(new Error('no native')); } });";
const APPS = path.join(__dirname, 'adapters');
const WORK = path.join(__dirname, '.consumer');
const SRC = path.join(WORK, 'src');
const MODULES = path.join(ROOT, 'node_modules');

// A fake Android surface channel: every action is answered ok. surface.watch stays pending until
// window.__hostClose() plays the host closing the newest surface.
const CHANNEL = `
  window.__sent = [];
  window.__windows = [];
  const opened = window.open;
  window.open = function () { const w = opened.apply(this, arguments); window.__windows.push(w); return w; };
  window.__despiaSurfaceNative = {
    watches: [],
    reply(call) { setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify({ call: call, ok: true }) }), 0); },
    postMessage(json) {
      const m = JSON.parse(json);
      window.__sent.push(m);
      if (m.action === 'surface.watch') { this.watches.push(m.call); return; }
      this.reply(m.call);
    }
  };
  window.__hostClose = () => window.__despiaSurfaceNative.reply(window.__despiaSurfaceNative.watches.pop());
`;

function extract() {
  fs.rmSync(WORK, { recursive: true, force: true });
  const target = path.join(WORK, 'node_modules', 'despia-native');
  fs.mkdirSync(target, { recursive: true });
  fs.cpSync(APPS, SRC, { recursive: true });
  const packed = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', WORK],
    { cwd: ROOT, encoding: 'utf8' }));
  execFileSync('tar', ['-xzf', path.join(WORK, packed[0].filename), '-C', target, '--strip-components=1']);
}

// ---- compilers, one per framework that needs one -----------------------------

const vuePlugin = {
  name: 'vue',
  setup(build) {
    const sfc = require('vue/compiler-sfc');
    build.onLoad({ filter: /\.vue$/ }, (args) => {
      const { descriptor } = sfc.parse(fs.readFileSync(args.path, 'utf8'), { filename: args.path });
      const script = sfc.compileScript(descriptor, { id: path.basename(args.path), inlineTemplate: true });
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

const solidPlugin = {
  name: 'solid',
  setup(build) {
    const babel = require('@babel/core');
    build.onLoad({ filter: /solid\.jsx$/ }, (args) => {
      const out = babel.transformSync(fs.readFileSync(args.path, 'utf8'),
        { filename: args.path, babelrc: false, configFile: false, presets: [require.resolve('babel-preset-solid')] });
      return { contents: out.code, loader: 'js', resolveDir: path.dirname(args.path) };
    });
  }
};

const qwikPlugin = {
  name: 'qwik',
  setup(build) {
    // The app and the adapter both go through the Qwik optimizer, as the Qwik Vite plugin does.
    build.onLoad({ filter: /(qwik\.tsx|\.qwik\.mjs)$/ }, async (args) => {
      const { createOptimizer } = await import('@builder.io/qwik/optimizer');
      const optimizer = await createOptimizer();
      const name = path.basename(args.path);
      const out = await optimizer.transformModules({
        srcDir: path.dirname(args.path),
        input: [{ path: name, code: fs.readFileSync(args.path, 'utf8') }],
        entryStrategy: { type: 'inline' }, minify: 'none', transpileTs: true, transpileJsx: true, mode: 'dev'
      });
      const errors = out.diagnostics.filter((d) => d.category === 'error');
      if (errors.length) throw new Error(errors.map((d) => d.message).join('\n'));
      return { contents: out.modules[0].code, loader: 'js', resolveDir: path.dirname(args.path) };
    });
  }
};

// Angular is compiled ahead of time with strict templates, which also checks the adapter's types in an app.
async function compileAngular() {
  const ng = await import('@angular/compiler-cli');
  const ts = require('typescript');
  const outDir = path.join(WORK, 'angular');
  const result = ng.performCompilation({
    rootNames: [path.join(SRC, 'angular.ts')],
    options: {
      outDir, rootDir: SRC, strict: true, strictTemplates: true, skipLibCheck: true, types: [],
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler, experimentalDecorators: true
    }
  });
  if (result.diagnostics.length) {
    throw new Error(result.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
  }
  return path.join(outDir, 'angular.js');
}

const react18 = path.join(__dirname, 'react18', 'node_modules');
const STACKS = {
  vanilla: { entry: 'vanilla.js' },
  react19: { entry: 'react.jsx', version: /^19\./ },
  react18: {
    entry: 'react.jsx', version: /^18\./,
    alias: { react: path.join(react18, 'react'), 'react-dom': path.join(react18, 'react-dom') }
  },
  preact: { entry: 'preact.jsx' },
  vue: { entry: 'vue.js', plugins: [vuePlugin] },
  svelte: { entry: 'svelte.js', plugins: [sveltePlugin], conditions: ['svelte'] },
  solid: { entry: 'solid.jsx', plugins: [solidPlugin] },
  alpine: { entry: 'alpine.js', surfaceName: true },
  angular: { entry: compileAngular },
  lit: { entry: 'lit.js' },
  qwik: {
    entry: 'qwik.tsx', plugins: [qwikPlugin],
    head: () => fs.readFileSync(path.join(MODULES, '@builder.io', 'qwik', 'dist', 'qwikloader.js'), 'utf8')
  }
};

async function bundle(name) {
  const stack = STACKS[name];
  const entry = typeof stack.entry === 'function' ? await stack.entry() : path.join(SRC, stack.entry);
  const out = await esbuild.build({
    entryPoints: [entry], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2022',
    plugins: stack.plugins || [], alias: stack.alias || {}, conditions: stack.conditions || [],
    nodePaths: [MODULES], jsx: 'automatic', logLevel: 'error',
    define: {
      'process.env.NODE_ENV': '"development"', __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false'
    }
  });
  return out.outputFiles[0].text;
}

function serve(scripts) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const [, name, ext] = /^\/(\w+)\.(html|js)$/.exec(req.url) || [];
      if (!scripts[name]) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': ext === 'js' ? 'text/javascript' : 'text/html' });
      if (ext === 'js') { res.end(scripts[name]); return; }
      const head = STACKS[name].head ? '<script>' + STACKS[name].head() + '</script>' : '';
      res.end('<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,">' +
        '<script>' + LAYER + '</script><script>' + CHANNEL + '</script>' + head + '</head><body><div id="root"></div>' +
        '<script src="/' + name + '.js"></script></body></html>');
    }).listen(0, '127.0.0.1', () => resolve(server));
  });
}

// ---- the one scenario every stack passes --------------------------------------

async function until(what, read, want) {
  let have;
  for (let i = 0; i < 200; i++) {
    try { have = await read(); } catch (e) { have = e.message; }
    if (have === want) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.fail(`${what}: got ${JSON.stringify(have)}, want ${JSON.stringify(want)}`);
}

const text = (target, selector) => () => target.evaluate(
  (s) => (document.querySelector(s) || {}).textContent ?? null, selector).then((v) => v && v.trim());
const items = (target) => () => target.evaluate(() => document.querySelectorAll('li').length);
const expects = (page) => page.evaluate(() => window.__sent.filter((m) => m.action === 'surface.expect'));

async function open(page) {
  const [popup] = await Promise.all([page.waitForEvent('popup', { timeout: 5000 }), page.click('#toggle')]);
  await until('page knows the surface', text(page, '#state'), 'open');
  return popup;
}

const closed = (popup) => until('surface window closed', async () => popup.isClosed(), true);

async function both(page, popup, count) {
  await until('page count', text(page, '#count'), String(count));
  await until('surface count', text(popup, '.count'), String(count));
  await until('surface list', items(popup), count);
}

async function scenario(page, stack, step) {
  step('start closed');
  await until('page drawn', text(page, '#count'), '0');
  await until('state', text(page, '#state'), 'closed');
  assert.strictEqual((await expects(page)).length, 0);
  if (stack.version) assert.match(await page.evaluate(() => window.__version), stack.version);

  step('open');
  let popup = await open(page);
  await until('surface drawn', text(popup, '.count'), '0');
  const first = await expects(page);
  assert.strictEqual(first.length, 1, 'one open is sent');
  assert.deepStrictEqual([first[0].host, first[0].detent], ['sheet', 'half']);

  if (stack.surfaceName) await until('$surface in the scope', text(popup, '.host'), 'sheet');

  step('page to surface');
  await page.click('#add');
  await both(page, popup, 1);
  step('surface to page');
  await popup.click('.add');
  await both(page, popup, 2);
  await popup.locator('.name').pressSequentially('Latte');
  await until('typed in the surface', text(page, '#name'), 'Latte');

  step('close from the app');
  await page.click('#toggle');
  await closed(popup);
  await until('state', text(page, '#state'), 'closed');
  assert.ok(await page.evaluate((id) => window.__sent.some((m) => m.action === 'surface.close' && m.id === id), first[0].id));
  await page.click('#add');
  await until('page still works', text(page, '#count'), '3');

  step('reopen');
  popup = await open(page);
  await both(page, popup, 3);
  await until('name kept', () => popup.inputValue('.name'), 'Latte');
  await popup.click('.add');
  await both(page, popup, 4);

  step('close from the host');
  await page.evaluate(() => window.__hostClose());
  await closed(popup);
  await until('state', text(page, '#state'), 'closed');
  // One click opens it again only if onClose put the app's open flag back.
  popup = await open(page);
  await both(page, popup, 4);
  await popup.click('.add');
  await both(page, popup, 5);

  step('unmount');
  await page.evaluate(() => window.__unmount());
  await closed(popup);
  assert.strictEqual((await expects(page)).length, 3, 'three opens, none twice');
}

async function mountedOpen(page) {
  await page.evaluate(() => window.__mountOpen());
  const live = () => page.evaluate(() => window.__windows.filter((w) => w && !w.closed).length);
  await until('surface drawn', () => page.evaluate(() => window.__windows.some((w) =>
    w && !w.closed && !!w.document.querySelector('.ready'))), true);
  await new Promise((r) => setTimeout(r, 250)); // time for a second open to settle
  assert.strictEqual((await expects(page)).length, 1, 'one open is sent');
  assert.strictEqual(await live(), 1, 'one live window');
  await page.evaluate(() => window.__unmount());
  await until('no live window', live, 0);
}

async function lifecycle(page) {
  const got = await page.evaluate(() => window.__lifecycle());
  assert.deepStrictEqual(got, {
    sameOptionsOpenOnce: 1, changedOptionsReopen: true, liveAfterReopen: 1, closedWhileOpening: true,
    destroyedAtOnceSends: 0, errors: 'bad_options', selfClose: true
  });
}

(async () => {
  const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(STACKS);
  extract();
  const scripts = {};
  let failed = 0;
  for (const name of names) {
    try { scripts[name] = await bundle(name); } catch (e) { failed++; console.log(`${name}: FAIL to build: ${e.message}`); }
  }
  const server = await serve(scripts);
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  for (const [engine, type] of [['chromium', chromium], ['webkit', webkit]]) {
    const browser = await type.launch();
    try {
      for (const name of Object.keys(scripts)) {
        const context = await browser.newContext();
        const page = await context.newPage();
        const errors = [];
        const watch = (p) => {
          p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
          p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
        };
        watch(page);
        context.on('page', watch);
        let at = 'load';
        try {
          await page.goto(base + name + '.html');
          await scenario(page, STACKS[name], (s) => { at = s; });
          if (STACKS[name].version) {
            at = 'mounted open';
            await page.reload();
            await mountedOpen(page);
          }
          if (name === 'vanilla') {
            at = 'lifecycle';
            await page.reload();
            // The refused open there is deliberate and has an onError, so nothing is logged.
            await lifecycle(page);
          }
          assert.deepStrictEqual(errors, []);
          console.log(`${engine} ${name}: PASS`);
        } catch (e) {
          failed++;
          console.log(`${engine} ${name}: FAIL at "${at}": ${e.message.split('\n').slice(0, 8).join('\n  ')}`);
          errors.slice(0, 5).forEach((line) => console.log('  ' + line.slice(0, 400)));
        }
        await context.close();
      }
      console.log(`${engine} ${browser.version()} done`);
    } finally {
      await browser.close();
    }
  }
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
