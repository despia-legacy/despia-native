'use strict';

// What `npm pack` publishes names none of the app's interfaces that the prefix rule replaced.

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers');
// Test files are not published, so the names can be read from here.
const lists = require('./fixtures/reserved-names.json');

const PUBLIC = ['Android', 'despia', 'despiaBridge', '__proto__'];

const names = [...new Set([].concat(lists.ios, lists.android, lists.objects, ['AndroidKeyStore', 'AndroidBridge']))]
  .filter((n) => /^(?:Despia|despia|Android|__)/.test(n) && !PUBLIC.includes(n) && !(n in Object.prototype))
  .concat(['NativeSpeechRecognition']);

test('pack: the published files name none of the replaced interfaces, and no test file is published', () => {
  const report = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: ROOT, encoding: 'utf8' }));
  const files = report[0].files.map((f) => f.path);
  assert.ok(files.includes('index.js'));
  assert.deepStrictEqual(files.filter((f) => /^(?:test|scripts|src)\//.test(f)), []);
  assert.ok(names.length >= 14, 'the name list is not empty');
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.deepStrictEqual(names.filter((name) => text.includes(name)), [], file);
  }
});
