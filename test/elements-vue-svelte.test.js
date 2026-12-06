'use strict';

// The generated Vue 3 and Svelte 5 typing of the component elements, the helpers the two adapters export, and the
// generator's refusals (a catalog that breaks a rule gives no typing for either).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers');
const { generate, pascal } = require('../scripts/generate-elements');

const catalog = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog', 'ui-components.json'), 'utf8'));
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const tags = () => Object.values(catalog().components).map((c) => c.tag);

test('the Vue and Svelte typing files are the generator output for the catalog', () => {
  const files = generate(catalog());
  for (const name of ['adapters/vue.elements.d.mts', 'adapters/svelte.elements.d.mts']) assert.equal(read(name), files[name], name);
});

test('every component is a GlobalComponents entry under its Pascal name and its tag', () => {
  const vue = read('adapters/vue.elements.d.mts');
  assert.match(vue, /declare module 'vue' \{\n {2}interface GlobalComponents \{/);
  assert.ok(tags().length >= 6);
  for (const tag of tags()) {
    const name = pascal(tag);
    assert.match(vue, new RegExp(`\\n {4}${name}: VueElement<E\\.${name}Element, ${name}VueProps>;`), name);
    assert.match(vue, new RegExp(`\\n {4}"${tag}": VueElement<E\\.${name}Element, ${name}VueProps>;`), tag);
  }
});

test('every component is a SvelteHTMLElements entry under its tag', () => {
  const svelte = read('adapters/svelte.elements.d.mts');
  assert.match(svelte, /declare module 'svelte\/elements' \{\n {2}interface SvelteHTMLElements \{/);
  for (const tag of tags()) {
    const name = pascal(tag);
    assert.match(svelte, new RegExp(`\\n {4}"${tag}": ${name}SvelteProps & Omit<HTMLAttributes<E\\.${name}Element>, keyof ${name}SvelteProps>;`), tag);
  }
});

test('properties come from the catalog, events are onMaptap in Vue and onmaptap in Svelte', () => {
  const vue = read('adapters/vue.elements.d.mts');
  const svelte = read('adapters/svelte.elements.d.mts');
  assert.match(vue, /markers\?: E\.DespiaMapsViewElement\["markers"\];/);
  assert.match(vue, /onMaptap\?: \(event: E\.DespiaMapsViewEventMap\["maptap"\]\) => void;/);
  assert.match(svelte, /markers\?: E\.DespiaMapsViewElement\["markers"\];/);
  assert.match(svelte, /onmaptap\?: \(event: E\.DespiaMapsViewEventMap\["maptap"\]\) => void;/);
  assert.doesNotMatch(vue, /onmaptap|onMapTap/);
  assert.doesNotMatch(svelte, /onMaptap|onMapTap/);
});

test('both published type files re-export the typing, and the package ships it', () => {
  assert.match(read('adapters/vue.d.mts'), /export \* from '\.\/vue\.elements\.d\.mts';/);
  assert.match(read('adapters/svelte.d.mts'), /export \* from '\.\/svelte\.elements\.d\.mts';/);
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.files.includes('adapters'));
  assert.match(read('adapters/vue.d.mts'), /export function isDespiaElement\(tag: string\): boolean;/);
  assert.match(read('adapters/svelte.d.mts'), /export function watchDespiaElements\(\): \(\) => void;/);
});

test('isDespiaElement is true for despia- tags only', async () => {
  const { isDespiaElement } = await import(path.join(ROOT, 'adapters', 'vue.mjs'));
  for (const tag of tags()) assert.equal(isDespiaElement(tag), true, tag);
  for (const tag of ['div', 'my-element', 'despia', 'Despia-maps-view', '', undefined, null, 5]) assert.equal(isDespiaElement(tag), false, String(tag));
});

test('a catalog that breaks a rule gives no Vue or Svelte typing', () => {
  const bad = (edit) => { const c = JSON.parse(JSON.stringify(catalog())); edit(c); return () => generate(c); };
  assert.throws(bad((c) => { c.schema = 'other'; }), /expected schema/);
  assert.throws(bad((c) => { c.components['maps.view'].tag = 'maps-view'; }), /valid despia- tag/);
  assert.throws(bad((c) => { c.components['maps.view'].events.mapTap.type = 'mapTap'; }), /lower case DOM type/);
});
