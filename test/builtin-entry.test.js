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
async function pageFlow(despia) {
  const seen = [];
  const off = despia.on('state', 'change', (v) => seen.push(v));
  const ok = await despia.haptics.impact({ style: 'light' });
  let code;
  try { await despia.haptics.impact({ style: 'nope' }); } catch (e) { code = [e.name, e.code, e instanceof despia.DespiaError]; }
  off();
  return { version: despia.version, ok, code, seen };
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

test('a page works identically with and without the package', async () => {
  const bare = page({ withBuiltin: true });
  const wrapped = page({ withBuiltin: true });
  const despia = loadPackage(wrapped.w);

  const direct = pageFlow(bare.w.despia);
  const viaPackage = pageFlow(despia);
  bare.layer.emit('state', 'change', { keys: ['a'] });
  wrapped.layer.emit('state', 'change', { keys: ['a'] });
  const [a, b] = [await direct, await viaPackage];
  // `seen` is filled by the emit above, which ran before the awaited calls settled
  assert.deepStrictEqual(b, a);
  assert.deepStrictEqual(wrapped.log, bare.log, 'the layer saw the same calls in the same order');
  assert.deepStrictEqual(wrapped.transport, []);
  assert.deepStrictEqual(a.code, ['DespiaError', 'bad_args', true]);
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

test('a script tag leaves the built-in layer where it is; without a layer it sets the global as before', () => {
  const p = page({ withBuiltin: true });
  const root = { despia: p.layer, navigator: p.w.navigator, document: p.w.document };
  root.window = root;
  vm.runInNewContext(bundle, { self: root, window: root, console: { log() {}, error() {}, warn() {} }, setTimeout, clearTimeout, EventTarget, Event, Uint8Array });
  assert.strictEqual(root.despia, p.layer);
  const bare = page({ withBuiltin: false });
  const rootBare = { navigator: bare.w.navigator, document: bare.w.document };
  rootBare.window = rootBare;
  vm.runInNewContext(bundle, { self: rootBare, window: rootBare, console: { log() {}, error() {}, warn() {} }, setTimeout, clearTimeout, EventTarget, Event, Uint8Array });
  assert.strictEqual(typeof rootBare.despia, 'function');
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
