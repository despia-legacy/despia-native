'use strict';

// Window variable names the SDK refuses for names it binds or reads out
// itself. (The catalog and its vault-key rules left with the typed API: that is the built-in layer's now.)

const test = require('node:test');
const assert = require('node:assert/strict');
const { jsNameOK } = require('../src/names');
const { loadSdk } = require('./helpers');
const lists = require('./fixtures/reserved-names.json');

// Not listed in the SDK, which ships publicly.
const BY_VALUE_ONLY = ['NativeSpeechRecognition'];

test('names: every reserved name of both apps is refused', () => {
  const all = [].concat(lists.ios, lists.android, lists.objects).filter((n) => typeof n === 'string');
  all.filter((name) => !BY_VALUE_ONLY.includes(name))
    .forEach((name) => assert.equal(jsNameOK(name), false, name + ' must be refused'));
});

test('names: Object.prototype members are refused; ordinary keys are not', () => {
  ['onerror', 'onload', 'toString', 'valueOf', 'toJSON', '__lookupGetter__'].forEach((name) => {
    assert.equal(jsNameOK(name), false, name);
  });
  ['sessionToken', 'total', 'on', 'one', 'onboardingDone', 'online', 'locationSession', 'uuid'].forEach((name) => {
    assert.equal(jsNameOK(name), true, name);
  });
});

test("names: for the SDK's own variables the app's prefixes are refused, including names no list has", () => {
  ['DespiaAddedLater', 'despiaAddedLater', 'AndroidAddedLater', '__addedLater', 'AndroidKeyStore', 'AndroidBridge', 'Despia', 'despia']
    .forEach((name) => assert.equal(jsNameOK(name), false, name + ' must be refused'));
  ['android', 'myAndroid', 'userDespia', '_mine', 'DESPIA'].forEach((name) => assert.equal(jsNameOK(name), true, name));
});

test('names: despia.legacy.variable still refuses the command channel and the bridge', () => {
  const env = loadSdk({});
  for (const key of ['despia', '_despia', 'despiaBridge']) {
    assert.throws(() => env.despia.legacy.variable(key), { name: 'TypeError' }, key);
  }
});
