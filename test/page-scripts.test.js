'use strict';

// page_scripts: despia.page.addScript, getScripts, removeScript, clearScripts. The typings are the generated despia.d.ts (members from
// the manifest web.members field); the package is listed in src/packages.js so the entry forwards `despia.page` to the layer.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers');

const dts = fs.readFileSync(path.join(ROOT, 'despia.d.ts'), 'utf8');
const block = dts.slice(dts.indexOf('export interface Despia_page {'));
const iface = block.slice(0, block.indexOf('\n}'));

test('page is a listed package id and a member of Despia', () => {
  assert.ok(require('../src/packages').includes('page'));
  assert.match(dts, /^ {2}page: Despia_page;$/m);
});

test('Despia_page types the four camelCase members and the handle', () => {
  for (const m of ['addScript', 'getScripts', 'removeScript', 'clearScripts']) {
    assert.match(iface, new RegExp('readonly ' + m + ': '), m);
  }
  assert.match(iface, /remove\(\): Promise<boolean>/);
  for (const f of ['id', 'at', 'frames', 'length']) assert.match(iface, new RegExp('readonly ' + f + ': '), f);
});
