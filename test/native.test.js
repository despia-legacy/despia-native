// NC18: members read from the native object, despia.isNative / platform, despia.ui.supports and despia.module.
'use strict';
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const target = process.env.NATIVE_TARGET || path.join(__dirname, '..', 'index.js');
const source = fs.readFileSync(target, 'utf8');

function page({ ua = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120', classes = [], dataDespia = null, win = {} } = {}) {
  const added = [];
  const html = {
    classList: { contains: (c) => classes.indexOf(c) !== -1, add: (c) => { classes.push(c); added.push(c); } },
    getAttribute: (n) => (n === 'data-despia' ? dataDespia : null)
  };
  const w = Object.assign({ navigator: { userAgent: ua }, document: { documentElement: html } }, win);
  w.window = w;
  return { w, added, classes };
}

function load(w) {
  const module = { exports: {} };
  vm.runInNewContext(source, { module, window: w, console: { log() {}, error() {}, warn() {} }, setTimeout, clearTimeout, EventTarget, Event, Uint8Array }, { filename: target });
  return module.exports;
}

test('a browser: isNative false, platform web, html gets despia-web', () => {
  const p = page();
  const despia = load(p.w);
  assert.strictEqual(despia.isNative, false);
  assert.strictEqual(despia.platform, 'web');
  assert.deepStrictEqual(p.added, ['despia-web']);
});

test('the app: the shim class and data-despia, or the user agent, make isNative true at first read', () => {
  const byAttr = load(page({ dataDespia: 'android' }).w);
  assert.strictEqual(byAttr.isNative, true);
  assert.strictEqual(byAttr.platform, 'android');
  const byClass = load(page({ classes: ['despia-native'], ua: 'x despia iPhone' }).w);
  assert.strictEqual(byClass.isNative, true);
  assert.strictEqual(byClass.platform, 'ios');
  const byUa = load(page({ ua: 'Mozilla/5.0 (Linux; Android 14) despia' }).w);
  assert.strictEqual(byUa.isNative, true);
  assert.strictEqual(byUa.platform, 'android');
  const p = page({ dataDespia: 'ios' });
  load(p.w);
  assert.deepStrictEqual(p.added, [], 'the app page is not marked despia-web');
});

test('no window at all: nothing throws', () => {
  const module = { exports: {} };
  vm.runInNewContext(source, { module, console }, { filename: target });
  const despia = module.exports;
  assert.strictEqual(despia.isNative, false);
  assert.strictEqual(despia.platform, 'web');
  assert.strictEqual(despia.ui.supports('despia-maps-view'), false);
});

test('a member the package lacks is read from the merged native object before the window', () => {
  const native = { custom: 7, greet() { return this === native; } };
  const p = page({ win: { despia: native, custom: 1, other: 2 } });
  const despia = load(p.w);
  assert.strictEqual(despia.custom, 7);
  assert.strictEqual(despia.greet(), true);
  assert.strictEqual(despia.other, 2);
  assert.strictEqual(despia.nothingThere, undefined);
});

test('window.despia that is this package is not read as the native object', () => {
  const p = page();
  const despia = load(p.w);
  p.w.despia = despia;
  p.w.x = 3;
  assert.strictEqual(despia.x, 3);
});

test('despia.ui forwards the shim members and answers supports and capabilities', () => {
  const api = { calls: [], mount(spec) { this.calls.push(spec); return Promise.resolve({ id: 'a', mounted: true }); }, capabilities: () => ['despia-maps-view'] };
  const p = page({ dataDespia: 'ios', win: { __despiaSlotsApi: api } });
  const despia = load(p.w);
  assert.strictEqual(despia.ui.supports('despia-maps-view'), true);
  assert.strictEqual(despia.ui.supports('despia-other'), false);
  assert.strictEqual(despia.ui.supports(''), false);
  assert.strictEqual(despia.ui.supports(5), false);
  assert.deepStrictEqual(despia.ui.capabilities(), ['despia-maps-view']);
  return despia.ui.mount({ id: 'a' }).then((r) => { assert.strictEqual(r.mounted, true); assert.deepStrictEqual(api.calls, [{ id: 'a' }]); });
});

test('supports reads capabilities in the object and components forms, and the member supports when the shim has one', () => {
  const objectForm = load(page({ dataDespia: 'ios', win: { __despiaSlotsApi: { capabilities: () => ({ components: { 'despia-a': {} } }) } } }).w);
  assert.strictEqual(objectForm.ui.supports('despia-a'), true);
  const own = load(page({ dataDespia: 'ios', win: { __despiaSlotsApi: { supports: (t) => t === 'despia-b', capabilities: () => [] } } }).w);
  assert.strictEqual(own.ui.supports('despia-b'), true);
  assert.strictEqual(own.ui.supports('despia-c'), false);
  const broken = load(page({ dataDespia: 'ios', win: { __despiaSlotsApi: { capabilities() { throw new Error('x'); } } } }).w);
  assert.strictEqual(broken.ui.supports('despia-a'), false);
});

test('supports is false in a browser even when a stand-in ui exists', () => {
  const despia = load(page({ win: { __despiaSlotsApi: { capabilities: () => ['despia-maps-view'] } } }).w);
  assert.strictEqual(despia.ui.supports('despia-maps-view'), false);
});

test('despia.module.<pkg>.<component>.<method> goes through ui.call with the type, the method and the rest of the args', async () => {
  const sent = [];
  const api = { call(x) { sent.push(x); return Promise.resolve({ lat: 1 }); } };
  const despia = load(page({ dataDespia: 'android', win: { __despiaSlotsApi: api } }).w);
  assert.strictEqual((await despia.module.maps.view.camera({ ref: 'stops', zoom: 15 })).lat, 1);
  await despia.module.ui.picker.date.show({ id: 'p' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sent)), [
    { ref: 'stops', type: 'maps.view', method: 'camera', args: { zoom: 15 } },
    { ref: 'p', type: 'ui.picker.date', method: 'show', args: {} }
  ]);
});

test('despia.module refusals: bad path, no ref, a browser, no ui.call, and a native rejection passes through', async () => {
  const app = (api) => load(page({ dataDespia: 'ios', win: { __despiaSlotsApi: api } }).w);
  const code = async (promise) => { try { await promise; } catch (e) { return e.code; } return 'resolved'; };
  const despia = app({ call: () => Promise.reject(Object.assign(new Error('x'), { code: 'not_mounted' })) });
  assert.strictEqual(await code(despia.module.maps.camera({ ref: 'a' })), 'bad_args');
  assert.strictEqual(await code(despia.module.maps.view.camera({})), 'bad_args');
  assert.strictEqual(await code(despia.module.maps.view.camera('a')), 'bad_args');
  assert.strictEqual(await code(despia.module.maps.view.camera({ ref: 'a' })), 'not_mounted');
  assert.strictEqual(await code(app({}).module.maps.view.camera({ ref: 'a' })), 'unsupported_platform');
  assert.strictEqual(await code(load(page().w).module.maps.view.camera({ ref: 'a' })), 'not_in_app');
});
