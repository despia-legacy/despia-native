'use strict';

// The adapter subpaths without a browser: every export resolves, is published, and imports and runs under
// server rendering without a window. Their behaviour is proven in test/browser/adapters.browser.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const NAMES = ['vanilla', 'react', 'preact', 'vue', 'svelte', 'solid', 'alpine', 'angular', 'lit', 'qwik'];

test('adapters: every framework has a subpath, with types, and both files are published', () => {
  const report = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: ROOT, encoding: 'utf8' }));
  const published = report[0].files.map((f) => './' + f.path);
  assert.deepStrictEqual(Object.keys(pkg.exports).filter((k) => k !== '.' && k !== './types' && k !== './despia' && !k.startsWith('./elements')).sort(), NAMES.map((n) => './' + n).sort());
  for (const name of NAMES) {
    const entry = pkg.exports['./' + name];
    for (const file of [entry.types, entry.default]) assert.ok(published.includes(file), file);
  }
  assert.ok(published.includes('./adapters/core.mjs'));
});

test('adapters: frameworks are optional peers, never dependencies', () => {
  assert.equal(pkg.dependencies, undefined);
  for (const [name, range] of Object.entries(pkg.peerDependencies)) {
    // Any range: an app on an old major that imports no adapter must still install the package.
    assert.equal(range, '*', name);
    assert.equal(pkg.peerDependenciesMeta[name].optional, true, name);
    assert.match(pkg.devDependencies[name], /^\d+\.\d+\.\d+$/, name + ' is pinned for the tests');
  }
});

test('adapters: each imports under server rendering and opens nothing', async () => {
  assert.equal(typeof window, 'undefined');
  for (const name of NAMES) {
    const loaded = await import('despia-native/' + name);
    assert.ok(Object.keys(loaded).length > 0, name);
  }
  const { mountSurface } = await import('despia-native/vanilla');
  const calls = [];
  const handle = mountSurface({ host: 'sheet', onError: (e) => calls.push(e.code) });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(handle.surface, null);
  assert.deepStrictEqual(calls, []);
  handle.destroy();
});
