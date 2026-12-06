'use strict';

// The Angular, Lit and Qwik parts of the component elements: the generated typing, the property helpers the three adapters
// share (run with a stand-in for the browser's customElements), and what each adapter subpath exports.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers');
const { generate } = require('../scripts/generate-elements');

const catalog = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog', 'ui-components.json'), 'utf8'));
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const clone = (value) => JSON.parse(JSON.stringify(value));

test('the Angular, Lit and Qwik typing is generated from the catalog', () => {
  const files = generate(catalog());
  for (const name of ['adapters/angular.elements.d.mts', 'adapters/lit.elements.d.mts', 'adapters/qwik.elements.d.mts']) {
    assert.equal(read(name), files[name], name);
  }
  assert.match(files['adapters/angular.elements.d.mts'], /export type DespiaMapsViewRef = ElementRef<E\.DespiaMapsViewElement>;/);
  assert.match(files['adapters/angular.elements.d.mts'], /DespiaElementRef<K extends keyof E\.DespiaElementTagNameMap>/);
  const lit = files['adapters/lit.elements.d.mts'];
  assert.match(lit, /"despia-maps-view": DespiaMapsViewProps;/);
  assert.match(lit, /"despia-maps-view": E\.DespiaMapsViewEventMap;/);
  assert.match(lit, /mapType\?: E\.DespiaMapsViewElement\["mapType"\];/);
  const qwik = files['adapters/qwik.elements.d.mts'];
  assert.match(qwik, /"on-maptap\$"\?: Handler<E\.DespiaMapsViewEventMap\["maptap"\], E\.DespiaMapsViewElement>;/);
  assert.match(qwik, /declare module '@builder\.io\/qwik'/);
  assert.match(qwik, /"despia-camera-view": DespiaCameraViewQwikProps;/);
});

test('Qwik takes scalar properties as attributes and leaves arrays and objects to setDespiaProps', () => {
  const qwik = generate(catalog())['adapters/qwik.elements.d.mts'];
  const maps = qwik.slice(qwik.indexOf('interface DespiaMapsViewQwikProps'), qwik.indexOf('}', qwik.indexOf('interface DespiaMapsViewQwikProps')));
  assert.match(maps, /mapType\?:/);
  assert.match(maps, /userLocation\?:/);
  assert.doesNotMatch(maps, /markers\?:|polylines\?:|region\?:|camera\?:/);
});

test('a new component or event in the catalog reaches all three outputs', () => {
  const c = clone(catalog());
  c.components['maps.view'].events.longPress = { type: 'longpress', payload: { lat: { type: 'number' } } };
  const files = generate(c);
  assert.match(files['adapters/qwik.elements.d.mts'], /"on-longpress\$"\?:/);
  assert.match(files['adapters/lit.elements.d.mts'], /DespiaMapsViewProps/);
  assert.notEqual(files['adapters/qwik.elements.d.mts'], generate(catalog())['adapters/qwik.elements.d.mts']);
});

test('the adapter typings export the helpers and the generated types', () => {
  assert.match(read('adapters', 'angular.d.mts'), /export \* from '\.\/angular\.elements\.d\.mts'/);
  assert.match(read('adapters', 'angular.d.mts'), /DESPIA_ELEMENTS_SCHEMA: SchemaMetadata/);
  assert.match(read('adapters', 'lit.d.mts'), /export \* from '\.\/lit\.elements\.d\.mts'/);
  assert.match(read('adapters', 'lit.d.mts'), /function despiaListener</);
  assert.match(read('adapters', 'qwik.qwik.d.mts'), /export \* from '\.\/qwik\.elements\.d\.mts'/);
  assert.match(read('adapters', 'qwik.qwik.d.mts'), /setDespiaProps/);
});

test('the three adapters register the elements on import, and Qwik exports setDespiaProps', () => {
  for (const file of ['angular.mjs', 'lit.mjs', 'qwik.qwik.mjs']) assert.match(read('adapters', file), /^registerDespiaElements\(\);$/m, file);
  assert.match(read('adapters', 'qwik.qwik.mjs'), /export \{ setDespiaProps \};/);
});

test('DESPIA_ELEMENTS_SCHEMA is CUSTOM_ELEMENTS_SCHEMA', async () => {
  const core = await import('@angular/core');
  const angular = await import('../adapters/angular.mjs');
  assert.equal(angular.DESPIA_ELEMENTS_SCHEMA, core.CUSTOM_ELEMENTS_SCHEMA);
});

// ---- the shared property helpers, with a stand-in for customElements ----

async function helpers(defined) {
  const waiting = [];
  globalThis.customElements = {
    get: (tag) => (defined.has(tag) ? function () {} : undefined),
    whenDefined: (tag) => new Promise((resolve) => waiting.push({ tag, resolve }))
  };
  const mod = await import('../adapters/elements.props.mjs?' + Math.random());
  const define = async (tag) => { defined.add(tag); waiting.filter((w) => w.tag === tag).forEach((w) => w.resolve()); await new Promise((r) => setImmediate(r)); };
  return { mod, define, cleanup: () => { delete globalThis.customElements; } };
}

test('writeProperties writes what differs and skips undefined', async () => {
  const { mod, cleanup } = await helpers(new Set());
  const el = { a: 1 };
  mod.writeProperties(el, { a: 1, b: 2, c: undefined });
  assert.deepEqual(el, { a: 1, b: 2 });
  cleanup();
});

test('upgradeOwnProperties moves an own value behind the accessor', async () => {
  const { mod, cleanup } = await helpers(new Set());
  const proto = { set markers(v) { this._m = v; }, get markers() { return this._m; } };
  const el = Object.create(proto);
  Object.defineProperty(el, 'markers', { value: [1], writable: true, configurable: true, enumerable: true });
  assert.equal(Object.prototype.hasOwnProperty.call(el, 'markers'), true);
  (await import('../adapters/elements.upgrade.mjs')).upgradeOwnProperties(el, ['markers', 'absent']);
  assert.equal(Object.prototype.hasOwnProperty.call(el, 'markers'), false);
  assert.deepEqual(el._m, [1]);
  cleanup();
});

test('setDespiaProps writes now, and again through the accessor when the tag is defined later', async () => {
  const defined = new Set();
  const { mod, define, cleanup } = await helpers(defined);
  const proto = { set markers(v) { this._m = v; this.writes = (this.writes || 0) + 1; }, get markers() { return this._m; } };
  const el = Object.create(proto);
  el.localName = 'despia-maps-view';
  const rows = [{ id: 'a' }];
  // Before the class: a plain write, which becomes an own value.
  Object.defineProperty(el, 'markers', { value: undefined, writable: true, configurable: true, enumerable: true });
  mod.setDespiaProps(el, { markers: rows });
  assert.equal(Object.prototype.hasOwnProperty.call(el, 'markers'), true);
  assert.equal(el.writes, undefined);
  await define('despia-maps-view');
  assert.equal(Object.prototype.hasOwnProperty.call(el, 'markers'), false, 'the own value is gone');
  assert.equal(el.markers, rows, 'the accessor holds the array');
  assert.equal(el.writes, 1, 'written once through the accessor');
  // After the class: a plain accessor write, only when the value differs.
  mod.setDespiaProps(el, { markers: rows });
  assert.equal(el.writes, 1);
  mod.setDespiaProps(el, { markers: [] });
  assert.equal(el.writes, 2);
  cleanup();
});

test('without a customElements registry (a server) nothing waits and nothing throws', async () => {
  delete globalThis.customElements;
  const mod = await import('../adapters/elements.props.mjs?' + Math.random());
  const el = { localName: 'despia-maps-view' };
  mod.setDespiaProps(el, { markers: [1] });
  assert.deepEqual(el.markers, [1]);
  mod.registerDespiaElements();
});
