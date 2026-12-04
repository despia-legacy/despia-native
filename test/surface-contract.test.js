// The built package against the shared contract with the app (test/surface-contract.js).
// SURFACE_TARGET points the suite at another copy of index.js.
'use strict';
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { cases, play, FIXTURE } = require('./surface-contract');

const target = process.env.SURFACE_TARGET || path.join(__dirname, '..', 'index.js');
const source = fs.readFileSync(target, 'utf8');
const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));

// The package as a page loads it.
function load(window, warn) {
  const module = { exports: {} };
  vm.runInNewContext(source, { module, window, console: { log() {}, error() {}, warn }, setTimeout, clearTimeout,
    EventTarget, Event, Uint8Array }, { filename: target });
  return (options) => module.exports.surface.open(options);
}

test('contract: the fixture holds every case', () => {
  assert.deepStrictEqual(fixture.cases.map(({ expected, ...c }) => c), cases());
});

for (const { expected, ...c } of fixture.cases) {
  test('contract: ' + c.name, { timeout: 2000 }, async () => {
    assert.deepStrictEqual(await play(load, c), expected);
  });
}
