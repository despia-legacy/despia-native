'use strict';

// DCA8: despia-native is a window onto the built-in `despia` layer (convert SPEC sections 17 and 20). It adds types and hooks and
// reimplements no call: with the built-in layer present, a page that imports the package gets the layer's own members and behaves
// as a page that does not; the hooks only call despia.on and despia.<id>.<action>.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const esbuild = require('esbuild');
const { ROOT } = require('./helpers');
const { withLayer, fakeApp } = require('./fixtures/layer');

const bundle = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');

// The built-in layer as the shell injects it: version, on, DespiaError and one package namespace; each call is recorded.
function builtinLayer(log) {
  class DespiaError extends Error {
    constructor(code, message) { super(message || code); this.name = 'DespiaError'; this.code = code; }
  }
  const handlers = [];
  const layer = {
    version: '1.0.0',
    DespiaError,
    on(id, name, fn) {
      log.push(['on', id, name]);
      handlers.push([id, name, fn]);
      return () => { log.push(['off', id, name]); handlers.splice(handlers.findIndex((h) => h[2] === fn), 1); };
    },
    haptics: {
      impact(args) {
        log.push(['haptics.impact', args]);
        return args && args.style === 'light' ? Promise.resolve({ requested: true }) : Promise.reject(new DespiaError('bad_args', 'style'));
      }
    },
    emit(id, name, value) { handlers.forEach((h) => { if (h[0] === id && h[1] === name) h[2](value); }); }
  };
  return layer;
}

function page({ withBuiltin }) {
  const log = [];
  const transport = [];
  const w = {
    navigator: { userAgent: 'Mozilla/5.0 (iPhone) despia' },
    document: { documentElement: { classList: { contains: () => false, add() {} }, getAttribute: () => null } },
    // A transport the package must never use when the built-in layer is there.
    despiaBridge: { v: 1, call() { transport.push('call'); return Promise.resolve({ ok: true, value: {} }); }, listen() { transport.push('listen'); return () => {}; } },
    webkit: { messageHandlers: { despiaBridge: { postMessage() { transport.push('postMessage'); } } } }
  };
  w.window = w;
  const layer = withBuiltin ? builtinLayer(log) : null;
  if (layer) w.despia = layer;
  return { w, log, transport, layer };
}

function loadPackage(w) {
  const module = { exports: {} };
  vm.runInNewContext(bundle, { module, window: w, console: { log() {}, error() {}, warn() {} }, setTimeout, clearTimeout, EventTarget, Event, Uint8Array }, { filename: 'index.js' });
  return module.exports;
}

// The page: what an author writes. It runs against whatever `despia` it is handed.
async function pageFlow(despia, emit) {
  const seen = [];
  const off = despia.on('state', 'change', (v) => seen.push(v));
  emit({ keys: ['a'] });
  const ok = await despia.haptics.impact({ style: 'light' });
  let code;
  try { await despia.haptics.impact({ style: 'nope' }); } catch (e) { code = [e.name, e.code, e instanceof despia.DespiaError]; }
  off();
  return JSON.parse(JSON.stringify({ version: despia.version, ok, code, seen }));   // plain data: the real layer lives in another realm
}

test('the entry is the built-in layer: members are the layer own, calls reach it and the transport is untouched', async () => {
  const p = page({ withBuiltin: true });
  const despia = loadPackage(p.w);
  assert.strictEqual(despia.version, '1.0.0');
  assert.strictEqual(despia.on, p.layer.on);
  assert.strictEqual(despia.haptics, p.layer.haptics);
  assert.strictEqual(despia.DespiaError, p.layer.DespiaError);
  assert.strictEqual(despia.despia, despia, 'import { despia } is the default export');
  await despia.haptics.impact({ style: 'light' });
  assert.deepStrictEqual(p.log, [['haptics.impact', { style: 'light' }]]);
  assert.deepStrictEqual(p.transport, [], 'no despiaBridge call, listen or postMessage by the package');
});

test('a page works identically with and without the package (mock layer)', async () => {
  const bare = page({ withBuiltin: true });
  const wrapped = page({ withBuiltin: true });
  const despia = loadPackage(wrapped.w);
  const [a, b] = [await pageFlow(bare.w.despia, (v) => bare.layer.emit('state', 'change', v)), await pageFlow(despia, (v) => wrapped.layer.emit('state', 'change', v))];
  assert.deepStrictEqual(b, a);
  assert.deepStrictEqual(wrapped.log, bare.log, 'the layer saw the same calls in the same order');
  assert.deepStrictEqual(wrapped.transport, []);
  assert.deepStrictEqual(a.code, ['DespiaError', 'bad_args', true]);
  assert.deepStrictEqual(a.seen, [{ keys: ['a'] }]);
});

// ---- the real layer (the vendored shim.js) ----

function realPage(extra) {
  const app = fakeApp();
  const w = Object.assign({
    navigator: { userAgent: 'Mozilla/5.0 (iPhone) despia' },
    document: { documentElement: { classList: { contains: () => false, add() {} }, getAttribute: () => null } },
  }, extra);
  w.window = w;
  const sandbox = { module: { exports: {} }, window: w, console: { log() {}, error() {}, warn() {} }, setTimeout, clearTimeout, EventTarget, Event, Uint8Array };
  const context = withLayer(sandbox, app.transport);
  return { w, app, sandbox, context, layer: w.despia, load() { vm.runInContext(bundle, context, { filename: 'index.js' }); return sandbox.module.exports; } };
}

test('a page works identically with and without the package (the real layer)', async () => {
  const bare = realPage();
  const wrapped = realPage();
  const despia = wrapped.load();
  assert.strictEqual(typeof bare.layer.version, 'string');
  const a = await pageFlow(bare.layer, (v) => bare.w.__despiaBridgeDeliver(JSON.stringify({ v: 1, t: 'event', feature: 'state', event: 'change', data: v })));
  const b = await pageFlow(despia, (v) => wrapped.w.__despiaBridgeDeliver(JSON.stringify({ v: 1, t: 'event', feature: 'state', event: 'change', data: v })));
  assert.deepStrictEqual(b, a);
  assert.deepStrictEqual(wrapped.app.requests, bare.app.requests, 'the app saw the same requests in the same order');
  assert.deepStrictEqual(a.code, ['DespiaError', 'bad_args', true]);
  assert.deepStrictEqual(a.seen, [{ keys: ['a'] }]);
  assert.strictEqual(despia.haptics, wrapped.layer.haptics, 'the namespace is the layer\'s own');
  assert.strictEqual(despia.DespiaError, wrapped.layer.DespiaError);
});

test('a window variable is not turned into a package namespace; the layer\'s packages and members still are', () => {
  const p = realPage({ onesignalplayerid: 'p-1', appsflyer_uid: { id: 7 }, location: { href: 'x' } });
  const despia = p.load();
  assert.strictEqual(p.layer.onesignalplayerid !== 'p-1', true, 'the bare layer answers any snake_case name with a namespace');
  assert.strictEqual(despia.onesignalplayerid, 'p-1');
  assert.deepStrictEqual(despia.appsflyer_uid, { id: 7 });
  assert.strictEqual(despia.location, p.layer.location, 'location is a declared package, though window.location exists');
  assert.notStrictEqual(despia.location, p.w.location);
  assert.strictEqual(despia.vault, p.layer.vault);
  assert.strictEqual(despia.my_custom_package, p.layer.my_custom_package, 'a name that is neither a declared package nor a window variable is the layer\'s');
  assert.strictEqual(despia.on, p.layer.on);
  assert.strictEqual(despia.version, p.layer.version);
});

test('the function\'s own members are the function\'s, not layer namespaces', () => {
  const p = realPage();
  const despia = p.load();
  const proto = vm.runInContext('Function.prototype', p.context);   // the page's own realm
  assert.strictEqual(despia.call, proto.call);
  assert.strictEqual(despia.apply, proto.apply);
  assert.strictEqual(despia.bind, proto.bind);
  assert.strictEqual(typeof despia.length, 'number');
  assert.strictEqual(typeof despia.name, 'string');
  for (const name of ['arguments', 'caller']) {
    let got;
    try { got = despia[name]; } catch (e) { got = e; }
    assert.notStrictEqual(got, p.layer[name], name + ' is not the layer\'s namespace');
  }
});

test('a script tag: window.despia stays callable and carries the layer (2.x pages still call despia(command))', async () => {
  const commands = [];
  const w = {};
  // the app's V3 setter (WebViewController.despiaSetterScript): a function or object is kept in _despia, a string is a command
  Object.defineProperty(w, 'despia', {
    configurable: true,
    set(value) { if (typeof value === 'function' || (value && typeof value === 'object')) { w._despia = value; return; } commands.push(String(value)); },
    get() { return w._despia; }
  });
  Object.assign(w, {
    navigator: { userAgent: 'Mozilla/5.0 (iPhone) despia' },
    document: { documentElement: { classList: { contains: () => false, add() {} }, getAttribute: () => null } },
  });
  w.window = w;
  w.self = w;
  const app = fakeApp();
  const sandbox = { window: w, self: w, console: { log() {}, error() {}, warn() {} }, setTimeout, clearTimeout, EventTarget, Event, Uint8Array };
  const context = withLayer(sandbox, app.transport);
  vm.runInContext(bundle, context, { filename: 'index.js' });   // the UMD global branch: self.despia = the package
  const d = w.despia;
  assert.strictEqual(typeof d, 'function');
  assert.strictEqual(typeof d.version, 'string');
  assert.strictEqual(typeof d.on, 'function');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(await d.haptics.impact({ style: 'light' }))), { requested: true });
  d('lighthaptic://');                                   // the 2.x form
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepStrictEqual(commands, ['lighthaptic://']);
});

test('without the built-in layer (a browser) the package is not a stand-in for it', () => {
  const p = page({ withBuiltin: false });
  p.w.navigator.userAgent = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120';
  const despia = loadPackage(p.w);
  assert.strictEqual(despia.version, undefined);
  assert.strictEqual(despia.isNative, false);
});

test('the package own words stay its own: isNative, platform and the element helpers', () => {
  const p = page({ withBuiltin: true });
  p.layer.isNative = 'from the layer';
  p.layer.ui = { marker: 1 };
  const despia = loadPackage(p.w);
  assert.strictEqual(despia.isNative, true);
  assert.notStrictEqual(despia.ui, p.layer.ui);
});

// ---- nothing in the package reimplements a call ----

// The files that still hold the pre-DCA8 transport. The list only shrinks: a new file, or a new use of the transport in the
// hooks or in builtin.js, fails here. bridge.js, api.js and surface.js are gone (despia.surface.* is the layer's); names.js only lists reserved names.
const TRANSPORT = /despiaBridge|__despiaBridgeNative|__despiaSurfaceNative|messageHandlers|\.postMessage\(/;
const LEGACY_TRANSPORT_FILES = ['src/names.js'];

function files(dir, ext) {
  return fs.readdirSync(path.join(ROOT, dir)).filter((f) => ext.some((e) => f.endsWith(e))).map((f) => dir + '/' + f);
}

test('no call is reimplemented: the transport is touched only by the listed pre-DCA8 files', () => {
  const touching = files('src', ['.js']).concat(files('adapters', ['.mjs'])).filter((f) => TRANSPORT.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  const extra = touching.filter((f) => LEGACY_TRANSPORT_FILES.indexOf(f) === -1);
  assert.deepStrictEqual(extra, [], 'new transport use: call the built-in layer instead');
});

test('no call is reimplemented: the entry code and every hook reach native only through despia.on and despia.<id>.<action>', () => {
  for (const f of ['src/builtin.js', 'adapters/react.mjs']) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!TRANSPORT.test(text), f + ' touches the transport');
    assert.ok(!/\bfetch\(|XMLHttpRequest|location\.href\s*=|despia:\/\/|window\.despia\s*=/.test(text), f + ' makes a call of its own');
  }
});

// ---- the React hooks, over the built-in layer, in a mini React ----

async function loadHooks(layerLog, layer) {
  const mini = path.join(__dirname, 'fixtures', 'mini-react.js');
  const out = await esbuild.build({
    entryPoints: [path.join(ROOT, 'adapters', 'react.mjs')], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
    plugins: [{
      name: 'stubs',
      setup(b) {
        b.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'stub' }));
        b.onResolve({ filter: /^despia-native$/ }, () => ({ path: 'despia-native', namespace: 'stub' }));
        b.onLoad({ filter: /^react$/, namespace: 'stub' }, () => ({ contents: 'module.exports = globalThis.__miniReact;', loader: 'js' }));
        b.onLoad({ filter: /^despia-native$/, namespace: 'stub' }, () => ({ contents: 'module.exports = globalThis.__layerAsDespia;', loader: 'js' }));
      }
    }]
  });
  globalThis.__layerAsDespia = layer;
  globalThis.__miniReact = require(mini);
  const m = { exports: {} };
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
  return { hooks: m.exports, mini: require(mini) };
}

test('useDespiaEvent subscribes with despia.on, follows the latest handler and unsubscribes on unmount', async () => {
  const log = [];
  const layer = builtinLayer(log);
  const { hooks, mini } = await loadHooks(log, layer);
  const got = [];
  const c = mini.mount((props) => hooks.useDespiaEvent('state', 'change', props.handler));
  c.render({ handler: (v) => got.push(['one', v]) });
  c.rerender({ handler: (v) => got.push(['two', v]) });
  layer.emit('state', 'change', 7);
  assert.deepStrictEqual(got, [['two', 7]]);
  assert.deepStrictEqual(log, [['on', 'state', 'change']], 'one subscription for both renders');
  c.unmount();
  assert.deepStrictEqual(log[1], ['off', 'state', 'change']);
});

test('useDespiaAction calls despia.<id>.<action> and settles value or the layer own error', async () => {
  const log = [];
  const layer = builtinLayer(log);
  const { hooks, mini } = await loadHooks(log, layer);
  const c = mini.mount(() => hooks.useDespiaAction('haptics', 'impact'));
  let r = c.render();
  assert.equal(r.status, 'idle');
  const value = await r.run({ style: 'light' });
  assert.deepStrictEqual(value, { requested: true });
  r = c.settle();
  assert.equal(r.status, 'done');
  assert.deepStrictEqual(r.value, { requested: true });
  await assert.rejects(r.run({ style: 'nope' }), (e) => e instanceof layer.DespiaError && e.code === 'bad_args');
  r = c.settle();
  assert.equal(r.status, 'error');
  assert.equal(r.error.code, 'bad_args');
  await assert.rejects(r.run.call(null, {}), () => true);
  const missing = mini.mount(() => hooks.useDespiaAction('nowhere', 'act'));
  const m = missing.render();
  await assert.rejects(m.run({}), (e) => e instanceof layer.DespiaError && e.code === 'unsupported_platform');
  assert.deepStrictEqual(log.filter((l) => l[0] === 'haptics.impact').map((l) => l[1]), [{ style: 'light' }, { style: 'nope' }, {}]);
});
