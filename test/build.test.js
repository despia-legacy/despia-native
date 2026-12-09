'use strict';

// The shipped index.js matches its sources.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers');
const { build } = require('../scripts/build');

test('index.js is the current build of src/', () => {
  assert.equal(fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8'), build());
});

test('src/ modules run directly under Node and match the bundle', () => {
  const direct = require('../src/index');
  const bundled = require('../index');
  for (const name of ['on', 'legacy', 'ui', 'module', 'DespiaError', 'despia']) {
    assert.equal(typeof direct[name], typeof bundled[name], name);
  }
});

test('the catalog transport is gone: none of its modules is in src/ or the bundle', () => {
  const files = fs.readdirSync(path.join(ROOT, 'src'));
  for (const gone of ['bridge.js', 'api.js', 'jobs.js', 'events.js', 'features.js', 'legacycall.js']) assert.ok(!files.includes(gone), gone);
  assert.ok(!/despiaBridge\.call|createBridge|createApi/.test(fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8')));
});
