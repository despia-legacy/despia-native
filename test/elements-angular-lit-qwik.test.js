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
  assert.match(read('adapters', 'qwik.qwik.d.mts'), /function setDespiaProps</);
});

test('the three adapters start the shared late-element watcher on import, and Qwik exports setDespiaProps', () => {
  for (const file of ['angular.mjs', 'lit.mjs', 'qwik.qwik.mjs']) assert.match(read('adapters', file), /^watchLateElements\(\);$/m, file);
  assert.match(read('adapters', 'qwik.qwik.mjs'), /export function setDespiaProps/);
});

test('DESPIA_ELEMENTS_SCHEMA is CUSTOM_ELEMENTS_SCHEMA', async () => {
  const core = await import('@angular/core');
  const angular = await import('../adapters/angular.mjs');
  assert.equal(angular.DESPIA_ELEMENTS_SCHEMA, core.CUSTOM_ELEMENTS_SCHEMA);
});

// ---- the shared helpers, with a stand-in for the browser's customElements and document ----

const proto = () => ({ set markers(v) { this._m = v; this.writes = (this.writes || 0) + 1; }, get markers() { return this._m; } });
const ownValue = (el, value) => Object.defineProperty(el, 'markers', { value, writable: true, configurable: true, enumerable: true });

test('upgradeOwnProperties moves an own value behind the accessor', async () => {
  const el = Object.create(proto());
  ownValue(el, [1]);
  (await import('../adapters/elements.upgrade.mjs')).upgradeOwnProperties(el, ['markers', 'absent']);
  assert.equal(Object.prototype.hasOwnProperty.call(el, 'markers'), false);
  assert.deepEqual(el._m, [1]);
});

test('setDespiaProps (Qwik) writes now, and again through the accessor when the tag is defined later', async () => {
  const defined = new Set();
  const waiting = [];
  globalThis.customElements = { get: (t) => (defined.has(t) ? function () {} : undefined), whenDefined: (t) => new Promise((r) => waiting.push({ t, r })) };
  try {
    const { setDespiaProps } = await import('../adapters/qwik.qwik.mjs');
    const el = Object.create(proto());
    el.localName = 'despia-maps-view';
    ownValue(el, undefined);
    const rows = [{ id: 'a' }];
    setDespiaProps(el, { markers: rows });
    assert.equal(Object.prototype.hasOwnProperty.call(el, 'markers'), true);
    assert.equal(el.writes, undefined);
    defined.add('despia-maps-view');
    waiting.filter((w) => w.t === 'despia-maps-view').forEach((w) => w.r());
    await new Promise((r) => setImmediate(r));
    assert.equal(Object.prototype.hasOwnProperty.call(el, 'markers'), false, 'the own value is gone');
    assert.equal(el.markers, rows);
    assert.equal(el.writes, 1, 'written once through the accessor');
    setDespiaProps(el, { markers: rows });
    assert.equal(el.writes, 1, 'an unchanged value is not written again');
    setDespiaProps(el, { markers: [] });
    assert.equal(el.writes, 2);
  } finally { delete globalThis.customElements; }
});

test('setDespiaProps without a customElements registry (a server) neither waits nor throws', async () => {
  delete globalThis.customElements;
  const { setDespiaProps } = await import('../adapters/qwik.qwik.mjs');
  const el = { localName: 'despia-maps-view' };
  setDespiaProps(el, { markers: [1] });
  assert.deepEqual(el.markers, [1]);
});

test('watchLateElements upgrades the elements in the document and in open shadow roots when the tag is defined, not after it is stopped', async () => {
  const { watchLateElements } = await import('../adapters/elements.upgrade.mjs');
  const withOwn = () => { const el = Object.create(proto()); ownValue(el, [1]); return el; };
  const inDoc = withOwn();
  const inShadow = withOwn();
  const nested = withOwn();
  const tree = (own, hosts) => ({ querySelectorAll: (sel) => (sel === '*' ? hosts : own) });
  const innerShadow = tree([nested], []);
  const shadow = tree([inShadow], [{ shadowRoot: innerShadow }]);
  const resolvers = {};
  globalThis.customElements = { get: () => undefined, whenDefined: (t) => new Promise((r) => { (resolvers[t] = resolvers[t] || []).push(r); }) };
  globalThis.document = tree([inDoc], [{ shadowRoot: shadow }, {}]);
  try {
    const stop = watchLateElements();
    const stopped = watchLateElements();
    stopped();
    resolvers['despia-maps-view'][0]();
    await new Promise((r) => setImmediate(r));
    for (const el of [inDoc, inShadow, nested]) assert.equal(Object.prototype.hasOwnProperty.call(el, 'markers'), false);
    assert.equal(inDoc.writes, 1);
    assert.equal(inShadow.writes, 1);
    assert.equal(nested.writes, 1, 'a shadow root inside a shadow root');
    assert.equal(typeof stop, 'function');
    // A watcher that was stopped before the class came writes nothing.
    const late = withOwn();
    globalThis.document = tree([late], []);
    const off = watchLateElements();
    off();
    resolvers['despia-maps-view'].slice(-1)[0]();
    await new Promise((r) => setImmediate(r));
    assert.equal(Object.prototype.hasOwnProperty.call(late, 'markers'), true);
  } finally { delete globalThis.customElements; delete globalThis.document; }
});
