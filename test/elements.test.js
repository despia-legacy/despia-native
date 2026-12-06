'use strict';

// The generated component types and adapter table: the generator checks its catalog, the files in the repository are its
// current output, every component has a named React export, and the package map publishes the types subpath.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers');
const { generate, pascal } = require('../scripts/generate-elements');

const catalog = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog', 'ui-components.json'), 'utf8'));
const clone = (value) => JSON.parse(JSON.stringify(value));

test('the generated files are the generator output for the catalog', () => {
  const files = generate(catalog());
  for (const [name, text] of Object.entries(files)) assert.equal(fs.readFileSync(path.join(ROOT, name), 'utf8'), text, name);
});

test('every component has a tag, an element type, a table row and a named React export', () => {
  const dts = fs.readFileSync(path.join(ROOT, 'elements.d.ts'), 'utf8');
  const components = fs.readFileSync(path.join(ROOT, 'adapters', 'react.components.mjs'), 'utf8');
  const table = fs.readFileSync(path.join(ROOT, 'adapters', 'elements.table.mjs'), 'utf8');
  const tags = Object.values(catalog().components).map((c) => c.tag);
  assert.ok(tags.length >= 6);
  for (const tag of tags) {
    const name = pascal(tag);
    assert.match(dts, new RegExp(`"${tag}": ${name}Element;`));
    assert.ok(components.includes(name), name);
    assert.ok(table.includes(`${name}: { tag: "${tag}"`), name);
  }
});

test('properties, events and enum values come from the catalog', () => {
  const dts = fs.readFileSync(path.join(ROOT, 'elements.d.ts'), 'utf8');
  const table = fs.readFileSync(path.join(ROOT, 'adapters', 'elements.table.mjs'), 'utf8');
  assert.match(dts, /mapType: "standard" \| "satellite" \| "hybrid" \| "terrain";/);
  assert.match(dts, /"maptap": CustomEvent<\{ "lat": number; "lng": number \}>;/);
  assert.match(table, /DespiaMapsView: \{ tag: "despia-maps-view", props: \[[^\]]*"markers"[^\]]*\], events: \{[^}]*"onMapTap":"maptap"/);
});

test('a catalog that breaks a rule is refused, not generated', () => {
  const bad = (edit) => { const c = clone(catalog()); edit(c); return () => generate(c); };
  assert.throws(bad((c) => { c.schema = 'other'; }), /expected schema/);
  assert.throws(bad((c) => { c.components['maps.view'].tag = 'maps-view'; }), /valid despia- tag/);
  assert.throws(bad((c) => { c.components['maps.google'].tag = 'despia-maps-view'; }), /both give/);
  assert.throws(bad((c) => { c.components['maps.view'].attributes = []; }), /not an object/);
  assert.throws(bad((c) => { c.components['maps.view'].events.mapTap.type = 'mapTap'; }), /lower case DOM type/);
});

test('the package map publishes the types subpath and ships the generated types', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.exports['./types'], { types: './elements.d.ts' });
  assert.ok(pkg.files.includes('elements.d.ts'));
  assert.ok(pkg.files.includes('adapters'));
});
