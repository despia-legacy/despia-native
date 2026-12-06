'use strict';

// The Solid, Preact and Alpine forms of the component elements, without a browser: the generated JSX types cover every
// catalog component in the framework's own form, the Preact adapter moves declared properties out of the vnode, the
// Alpine plugin writes them, and a tag defined late is upgraded. The browser cases are in
// test/browser/elements-solid-preact-alpine.browser.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { ROOT } = require('./helpers');
const { generate, pascal } = require('../scripts/generate-elements');

const catalog = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog', 'ui-components.json'), 'utf8'));
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const load = (file) => import(pathToFileURL(path.join(ROOT, 'adapters', file)).href);

test('the generated Solid and Preact types are the generator output', () => {
  const files = generate(catalog());
  for (const name of ['adapters/solid.elements.d.mts', 'adapters/preact.elements.d.mts']) assert.equal(read(name), files[name], name);
});

test('every component has its prop: and on: forms for Solid and its names and on<event> for Preact', () => {
  const solid = read('adapters', 'solid.elements.d.mts');
  const preact = read('adapters', 'preact.elements.d.mts');
  assert.match(solid, /declare module 'solid-js'/);
  assert.match(preact, /declare module 'preact'/);
  for (const c of Object.values(catalog().components)) {
    const name = pascal(c.tag);
    assert.match(solid, new RegExp(`"${c.tag}": ${name}SolidProps;`), c.tag);
    assert.match(preact, new RegExp(`"${c.tag}": ${name}PreactProps;`), c.tag);
    for (const a of Object.keys(c.attributes || {})) {
      assert.ok(solid.includes(`"prop:${a}"?: E.${name}Element["${a}"];`), `${c.tag} prop:${a}`);
      assert.ok(preact.includes(`  "${a}"?: E.${name}Element["${a}"];`), `${c.tag} ${a}`);
    }
    for (const e of Object.values(c.events || {})) {
      assert.ok(solid.includes(`"on:${e.type}"?: (event: E.${name}EventMap["${e.type}"]) => void;`), `${c.tag} on:${e.type}`);
      assert.ok(preact.includes(`"on${e.type}"?: (event: E.${name}EventMap["${e.type}"]) => void;`), `${c.tag} on${e.type}`);
    }
  }
});

test('importing the adapter registers the types, and they ship', () => {
  assert.match(read('adapters', 'solid.d.mts'), /import '\.\/solid\.elements\.d\.mts'/);
  assert.match(read('adapters', 'preact.d.mts'), /import '\.\/preact\.elements\.d\.mts'/);
  assert.match(read('adapters', 'alpine.d.mts'), /export function elements\(Alpine: any\): void;/);
  assert.ok(JSON.parse(read('package.json')).files.includes('adapters'));
});

test('Preact: declared properties leave the vnode and are written onto the element, events stay props', async () => {
  const { h, options } = await import('preact');
  await load('preact.mjs');
  const rows = [{ id: 'a' }];
  const onmaptap = () => {};
  const seen = [];
  const vnode = h('despia-maps-view', { id: 'm', markers: rows, mapType: 'satellite', onmaptap, ref: (el) => seen.push(el) });
  assert.deepEqual(Object.keys(vnode.props).sort(), ['id', 'onmaptap']);
  assert.equal(vnode.props.onmaptap, onmaptap);
  const el = {};
  vnode.ref(el);
  assert.equal(el.markers, rows, 'the array itself');
  assert.equal(el.mapType, 'satellite');
  assert.deepEqual(seen, [el], 'the user ref still gets the element');
  vnode.ref(null);
  assert.deepEqual(seen, [el, null]);
  // An object ref works the same way.
  const objectRef = { current: null };
  const other = h('despia-maps-view', { markers: rows, ref: objectRef });
  other.ref(el);
  assert.equal(objectRef.current, el);
  // Other tags are left alone.
  const div = h('div', { markers: rows });
  assert.equal(div.props.markers, rows);
  const bare = {};
  h('despia-maps-view', { id: 'x' }).ref(bare);
  assert.deepEqual(Object.keys(bare), [], 'no declared property, nothing written');
  assert.equal(typeof options.vnode, 'function');
});

test('Alpine: x-prop writes the declared property, finds the camel case name, and warns without one', async () => {
  const { elements } = await load('alpine.mjs');
  const directives = {};
  elements({ directive: (name, handler) => { directives[name] = handler; } });
  const run = (el, value, next) => {
    const cleanups = [];
    directives.prop(el, { value, expression: 'x' }, { effect: (fn) => fn(), evaluateLater: () => (cb) => cb(next), cleanup: (fn) => cleanups.push(fn) });
    cleanups.forEach((fn) => fn());
  };
  const rows = [{ id: 'a' }];
  const el = { localName: 'despia-maps-view' };
  run(el, 'maptype', 'hybrid');
  run(el, 'markers', rows);
  assert.equal(el.mapType, 'hybrid');
  assert.equal(el.markers, rows);
  const warned = [];
  const warn = console.warn;
  console.warn = (...a) => warned.push(a[0]);
  try { run({ localName: 'despia-maps-view' }, '', 1); } finally { console.warn = warn; }
  assert.equal(warned.length, 1);
});

test('writeProps writes once per change and applies a late definition through the accessor', async () => {
  const { writeProps, propName, propsOf } = await load('elements.write.mjs');
  assert.equal(propName('despia-maps-view', 'map-type'), 'mapType');
  assert.equal(propName('despia-maps-view', 'unknown'), 'unknown');
  assert.ok(propsOf('despia-maps-view').includes('markers'));
  assert.equal(propsOf('div'), null);

  let writes = 0;
  const el = { set markers(v) { writes++; this._m = v; }, get markers() { return this._m; } };
  const rows = [1];
  writeProps(el, 'despia-maps-view', { markers: rows });
  writeProps(el, 'despia-maps-view', { markers: rows });
  assert.equal(writes, 1, 'the same value is not written twice');

  let defined = false;
  let resolve;
  const waiting = new Promise((r) => { resolve = r; });
  global.customElements = { get: () => (defined ? {} : undefined), whenDefined: () => waiting };
  try {
    const plain = {};
    const cancel = writeProps(plain, 'despia-maps-view', { markers: rows });
    assert.equal(plain.markers, rows, 'written at once, as an own property');
    // The class arrives: an accessor on the prototype, the own value moves through it.
    const seen = [];
    Object.setPrototypeOf(plain, { set markers(v) { seen.push(v); this._m = v; }, get markers() { return this._m; } });
    defined = true;
    resolve();
    await waiting;
    await Promise.resolve();
    assert.deepEqual(seen, [rows]);
    assert.equal(Object.prototype.hasOwnProperty.call(plain, 'markers'), false);
    cancel();
  } finally { delete global.customElements; }
});

test('a property that was set and is removed or undefined is reset (Preact, Alpine, and the shared write the React wrapper uses)', async () => {
  const { h } = await import('preact');
  const { writeProps, setNames } = await load('elements.write.mjs');
  await load('preact.mjs');
  const rows = [1];
  const el = {};
  h('despia-maps-view', { markers: rows, mapType: 'hybrid' }).ref(el);
  assert.equal(el.markers, rows);
  // The next render has no markers, and mapType is undefined.
  h('despia-maps-view', { mapType: undefined }).ref(el);
  assert.equal(el.markers, undefined);
  assert.equal(el.mapType, undefined);

  const shared = { markers: rows };
  writeProps(shared, 'despia-maps-view', { markers: rows });
  writeProps(shared, 'despia-maps-view', { markers: undefined }, setNames({ markers: rows }));
  assert.equal(shared.markers, undefined);
  const other = { markers: rows };
  writeProps(other, 'despia-maps-view', { markers: undefined });
  assert.equal(other.markers, rows, 'a name that was never written is left alone');

  const { elements } = await load('alpine.mjs');
  const directives = {};
  elements({ directive: (name, handler) => { directives[name] = handler; } });
  const target = { localName: 'despia-maps-view' };
  let next = rows;
  let rerun = () => {};
  directives.prop(target, { value: 'markers', expression: 'x' },
    { effect: (fn) => { rerun = fn; fn(); }, evaluateLater: () => (cb) => cb(next), cleanup: () => {} });
  assert.equal(target.markers, rows);
  next = undefined;
  rerun();
  assert.equal(target.markers, undefined, 'x-prop resets a value that becomes undefined');
});
