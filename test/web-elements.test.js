'use strict';

// despia-native/elements (NC44): the subpath is published, the module is the generator's output for the copied class, and
// register() defines a behaviour only for a tag with no class. The browser proof is test/browser/web-elements.browser.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers');
const { generate } = require('../scripts/generate-elements');

const catalog = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog', 'ui-components.json'), 'utf8'));

test('the package map publishes ./elements, and the files it names exist', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const entry = pkg.exports['./elements'];
  assert.ok(entry);
  for (const f of [entry.types, entry.default]) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  assert.ok(pkg.files.includes('adapters'));
});

test('the drawer module is the copied class, unchanged, as an ES module', () => {
  const module = generate(catalog())['adapters/elements.drawer.mjs'];
  const source = fs.readFileSync(path.join(ROOT, 'catalog', 'web', 'drawer-element.js'), 'utf8');
  assert.ok(module.includes(source.replace(/\s+$/, '')));
  assert.equal(fs.readFileSync(path.join(ROOT, 'adapters', 'elements.drawer.mjs'), 'utf8'), module);
});

test('register defines a tag only when customElements.get(tag) is empty', async () => {
  const { register, BEHAVIORS } = await import(path.join(ROOT, 'adapters', 'elements.web.mjs'));
  const defined = [];
  const win = (existing) => ({ document: {}, customElements: { get: (t) => existing[t], define: (t) => defined.push(t) } });
  BEHAVIORS.drawer.define = (w) => { w.customElements.define('despia-ui-drawer', class {}); };
  assert.deepEqual(register(win({})), { registered: ['despia-ui-drawer'], skipped: [] });
  assert.deepEqual(defined, ['despia-ui-drawer']);
  assert.deepEqual(register(win({ 'despia-ui-drawer': class {} })), { registered: [], skipped: ['despia-ui-drawer'] });
  assert.deepEqual(defined, ['despia-ui-drawer'], 'the shim\'s class is not replaced');
  assert.deepEqual(register({}), { registered: [], skipped: [] }, 'a window without custom elements is left alone');
});
