'use strict';

// Host cases of the component elements for Angular, Lit and Qwik (despia-native/angular, /lit, /qwik), in real Chromium.
// In each framework a stub element (the shim's stand-in, test/browser/elements/alq/fake-map.js) is mounted, an array is
// set as a property, a DOM event reaches the handler with its detail, the ref is the element, a class defined after the
// first render still gets its properties, an unmounted element no longer reaches the handler, and the console stays silent.
// Angular is compiled ahead of time with strict templates (a handler that asks for a wrong detail must not compile),
// Qwik goes through its optimizer. Not part of `npm test` (it needs a browser). Run:
//   npm install --ignore-scripts
//   node test/browser/elements-angular-lit-qwik.browser.js [angular lit qwik]
//   node test/browser/elements-angular-lit-qwik.browser.js --mutants     (each mutant of the package must fail the stack it breaks)

const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');
const { chromium } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
// The app lives outside the repository, so its import of 'despia-native' is the tarball and not the repository's own package.json.
const WORK = path.join(require('os').tmpdir(), 'despia-native-alq-' + process.pid);
const SRC = path.join(WORK, 'src');
const MODULES = path.join(ROOT, 'node_modules');

function extract() {
  fs.rmSync(WORK, { recursive: true, force: true });
  const target = path.join(WORK, 'node_modules', 'despia-native');
  fs.mkdirSync(target, { recursive: true });
  fs.cpSync(path.join(__dirname, 'elements', 'alq'), SRC, { recursive: true });
  // The frameworks come from the repository's node_modules, linked beside the package under test.
  fs.readdirSync(MODULES).filter((n) => n !== '.bin' && n !== 'despia-native').forEach((n) => fs.symlinkSync(path.join(MODULES, n), path.join(WORK, 'node_modules', n)));
  const packed = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', WORK], { cwd: ROOT, encoding: 'utf8' }));
  execFileSync('tar', ['-xzf', path.join(WORK, packed[0].filename), '-C', target, '--strip-components=1']);
}

const qwikPlugin = {
  name: 'qwik',
  setup(build) {
    build.onLoad({ filter: /(qwik\.tsx|\.qwik\.mjs)$/ }, async (args) => {
      const { createOptimizer } = await import('@builder.io/qwik/optimizer');
      const optimizer = await createOptimizer();
      const out = await optimizer.transformModules({
        srcDir: path.dirname(args.path),
        input: [{ path: path.basename(args.path), code: fs.readFileSync(args.path, 'utf8') }],
        entryStrategy: { type: 'inline' }, minify: 'none', transpileTs: true, transpileJsx: true, mode: 'dev'
      });
      const errors = out.diagnostics.filter((d) => d.category === 'error');
      if (errors.length) throw new Error(errors.map((d) => d.message).join('\n'));
      return { contents: out.modules[0].code, loader: 'js', resolveDir: path.dirname(args.path) };
    });
  }
};

// Compiles one Angular file ahead of time with strict templates; returns the output file or throws the diagnostics.
async function compileAngular(file) {
  const ng = await import('@angular/compiler-cli');
  const ts = require('typescript');
  const outDir = path.join(WORK, 'angular-' + path.basename(file, '.ts'));
  const result = ng.performCompilation({
    rootNames: [path.join(SRC, file)],
    options: {
      outDir, rootDir: SRC, strict: true, strictTemplates: true, skipLibCheck: true, types: [],
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, allowJs: true,
      moduleResolution: ts.ModuleResolutionKind.Bundler, experimentalDecorators: true
    }
  });
  if (result.diagnostics.length) throw new Error(result.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
  return path.join(outDir, file.replace(/\.ts$/, '.js'));
}

const STACKS = {
  angular: { entry: () => compileAngular('angular.ts') },
  lit: { entry: () => path.join(SRC, 'lit.js') },
  // Lit drops the template of an unmounted element without removing its listener; Angular and Qwik do remove it.
  qwik: { entry: () => path.join(SRC, 'qwik.tsx'), plugins: [qwikPlugin], staleListener: false,
    head: () => fs.readFileSync(path.join(MODULES, '@builder.io', 'qwik', 'dist', 'qwikloader.js'), 'utf8') }
};
STACKS.lit.staleListener = true;
STACKS.angular.staleListener = false;

async function bundle(stack) {
  const out = await esbuild.build({
    entryPoints: [await stack.entry()], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2022',
    plugins: stack.plugins || [], nodePaths: [path.join(WORK, 'node_modules'), MODULES], jsx: 'automatic', logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"development"' }
  });
  return out.outputFiles[0].text;
}

const settle = (page) => page.evaluate(() => new Promise((r) => setTimeout(r, 120)));
const read = (page, fn) => page.evaluate(fn);

async function run(name, browser, base) {
  const stack = STACKS[name];
  const errors = [];
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  };

  // 1. The element class exists before the first render.
  let page = await (await browser.newContext()).newPage();
  watch(page);
  await page.goto(base + name + '.html');
  await page.waitForFunction(() => window.__page && window.__page.el());
  await settle(page);
  const first = await read(page, () => {
    const el = window.__page.el();
    return { tag: el.tagName, cls: el.getAttribute('class'), aria: el.getAttribute('aria-label'), type: el.mapType, own: Object.prototype.hasOwnProperty.call(el, 'markers'),
      same: el.markers === window.__page.rows(), refIsEl: window.__page.ref() === el };
  });
  assert.equal(first.tag, 'DESPIA-MAPS-VIEW');
  assert.equal(first.cls, 'h-64 w-1/2', name + ': the class attribute');
  assert.equal(first.aria, 'Stops');
  assert.equal(first.type, 'satellite', name + ': a scalar property');
  assert.equal(first.own, false);
  assert.equal(first.same, true, name + ': the array itself is the property, not a copy or text');
  assert.equal(first.refIsEl, true, name + ': the ref is the element');
  // Writes happen once per change, not once per render.
  await read(page, () => { window.__before = window.__page.el()._writes; window.__page.setRows(window.__page.rows()); });
  await settle(page);
  assert.equal(await read(page, () => window.__page.el()._writes - window.__before), 0, name + ': an unchanged value is not written again');
  await read(page, () => window.__page.setRows([{ id: 'b', lat: 3, lng: 4 }]));
  await settle(page);
  assert.equal(await read(page, () => window.__page.el().markers[0].id), 'b', name + ': a new array is written');
  // The event reaches the handler, with its detail, once per tap.
  await read(page, () => window.__page.el().tap(5, 6));
  await settle(page);
  assert.deepEqual(await read(page, () => window.__log), ['tap 5,6']);
  assert.equal(await read(page, () => window.__page.taps()), 1);
  // Unmount: the element is gone and the handler is not called any more; a remounted element is wired again, once.
  await read(page, () => { window.__old = window.__page.el(); window.__page.setShow(false); });
  await settle(page);
  assert.equal(await read(page, () => window.__page.el()), null, name + ': the element is removed');
  if (!stack.staleListener) {
    await read(page, () => window.__old.tap(7, 8));
    await settle(page);
    assert.equal(await read(page, () => window.__page.taps()), 1, name + ': an unmounted element no longer calls the handler');
  }
  await read(page, () => window.__page.setShow(true));
  await settle(page);
  assert.equal(await read(page, () => window.__page.el().markers[0].id), 'b', name + ': a remounted element gets the current array');
  await read(page, () => window.__page.el().tap(9, 9));
  await settle(page);
  assert.equal(await read(page, () => window.__page.taps()), 2, name + ': one call per tap after a remount');
  await page.context().close();

  // 2. The class is defined after the first render: values written before it are applied through the accessors.
  page = await (await browser.newContext()).newPage();
  watch(page);
  await page.goto(base + name + '.html?late');
  await page.waitForFunction(() => window.__page && window.__page.el());
  await settle(page);
  assert.equal(await read(page, () => window.__page.el().constructor === HTMLElement), true, name + ': not upgraded yet');
  await read(page, () => window.__defineLate());
  await settle(page);
  const late = await read(page, () => {
    const el = window.__page.el();
    return { own: Object.prototype.hasOwnProperty.call(el, 'markers'), id: el.markers && el.markers[0].id, type: el.mapType };
  });
  assert.deepEqual(late, { own: false, id: 'a', type: 'satellite' }, name + ': late definition');
  await read(page, () => window.__page.el().tap(1, 1));
  await settle(page);
  assert.equal(await read(page, () => window.__page.taps()), 1, name + ': the handler works after a late definition');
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
      const head = STACKS[name].head ? '<script>' + STACKS[name].head() + '</script>' : '';
      res.end('<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,">' + head + '</head><body><div id="root"></div><script src="/' + name + '.js"></script></body></html>');
    }).listen(0, '127.0.0.1', () => resolve(server));
  });
}

// Each mutant breaks one line of the package (in the extracted copy); the stacks it breaks must fail.
// (The upgrade mutant leaves Qwik standing: setDespiaProps writes again through the accessor once the class exists.)
const MUTANTS = {
  write: { file: 'adapters/elements.write.mjs', from: 'if (values[name] !== undefined && el[name] !== values[name]) el[name] = values[name];', to: 'void 0;', kills: ['qwik'] },
  upgrade: { file: 'adapters/elements.upgrade.mjs', from: '      el[name] = value;\n', to: '', kills: ['angular', 'lit'] },
  register: { file: 'adapters/elements.upgrade.mjs', from: 'if (customElements.get(tag)) return;', to: 'return;', kills: ['angular', 'lit'] },
  shadow: { file: 'adapters/elements.upgrade.mjs', from: "if (el.shadowRoot) upgradeTree(el.shadowRoot, tag, props);", to: '', kills: ['lit'] }
};

async function runStacks(names, mutant) {
  extract();
  if (mutant) {
    const file = path.join(WORK, 'node_modules', 'despia-native', mutant.file);
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(text.includes(mutant.from), 'mutant does not apply: ' + mutant.from);
    fs.writeFileSync(file, text.replace(mutant.from, mutant.to));
  }
  const scripts = {};
  for (const name of names) scripts[name] = await bundle(STACKS[name]);
  const server = await serve(scripts);
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const failed = [];
  try {
    for (const name of names) {
      try { await run(name, browser, base); } catch (e) { failed.push(name); console.log('chromium ' + name + ': FAIL ' + String(e && e.message || e).split('\n').slice(0, 4).join(' | ')); }
    }
  } finally { await browser.close(); server.close(); }
  return failed;
}

(async () => {
  const args = process.argv.slice(2);
  const names = args.filter((a) => STACKS[a]);
  const all = names.length ? names : Object.keys(STACKS);
  let bad = 0;
  if (args.includes('--mutants')) {
    for (const [id, mutant] of Object.entries(MUTANTS)) {
      const failed = await runStacks(Object.keys(STACKS), mutant);
      const killed = mutant.kills.every((n) => failed.includes(n));
      console.log('mutant ' + id + ': ' + (killed ? 'KILLED (fails ' + failed.join(', ') + ')' : 'SURVIVED (failed only ' + failed.join(', ') + ')'));
      if (!killed) bad++;
    }
  } else {
    // A handler that asks for a detail the event does not carry must not compile.
    extract();
    if (all.includes('angular')) {
      let compiled = true;
      try { await compileAngular('angular-bad.ts'); } catch (e) { compiled = false; assert.match(e.message, /detail|CustomEvent|not assignable/i); }
      assert.equal(compiled, false, 'angular: a wrong event detail in a template must not compile');
      console.log('angular strict template with a wrong event detail: refused (as required)');
    }
    bad = (await runStacks(all)).length;
  }
  fs.rmSync(WORK, { recursive: true, force: true });
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
