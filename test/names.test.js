'use strict';

// Window variable names the SDK refuses: every name the apps' own lists
// refuse, the objects the apps put on the page, and the page's handler slots.

const test = require('node:test');
const assert = require('node:assert/strict');
const { jsNameOK } = require('../src/names');
const { legacyCall } = require('../src/legacycall');
const { loadSdk, outcome, DESPIA_UA, RELEASE_1_0_28 } = require('./helpers');
const lists = require('./fixtures/reserved-names.json');

// Not listed in the SDK, which ships publicly: the value check at call time covers it (tested below).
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

function legacyApp(setup, onCommand) {
  const env = loadSdk({ file: undefined, fixture: true, userAgent: DESPIA_UA, onCommand });
  setup(env.win);
  return env;
}

test('names: the apps\' own channels survive a hostile vault key', async () => {
  const env = legacyApp((win) => {
    win.AndroidVirtual = { dispatch() {} };
    win.onerror = function handler() {};
    win.toString = function toString() { return 'w'; };
  });
  for (const key of ['AndroidVirtual', 'onerror', 'toString']) {
    await assert.rejects(env.despia.vault.get({ key }), { code: 'bad_args', path: 'args.key' });
  }
  assert.deepStrictEqual(env.commands, []);
  assert.equal(typeof env.win.AndroidVirtual.dispatch, 'function');
  assert.equal(typeof env.win.onerror, 'function');
  assert.equal(typeof env.win.toString, 'function');
});

test('names: a key that already holds a function or an object on the page is refused', async () => {
  const env = legacyApp((win) => {
    win.someHostObject = { live: true };
    win.someHelper = function helper() {};
  });
  await assert.rejects(env.despia.vault.get({ key: 'someHostObject' }), { code: 'bad_args', path: 'args.key' });
  await assert.rejects(env.despia.vault.get({ key: 'someHelper' }), { code: 'bad_args', path: 'args.key' });
  assert.deepStrictEqual(env.commands, []);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(env.win.someHostObject)), { live: true });
  assert.equal(typeof env.win.someHelper, 'function');
});

// Keys a customer may well use, which start like the app's own object names.
const OWN_KEYS = ['despiaToken', 'despia_user', 'Despia', 'DespiaToken', 'Android', 'AndroidToken'];

// The fake app writes the key's value 50 ms after the command; the page already holds an earlier answer.
async function readWith(options, key, read) {
  let sentAt;
  const env = loadSdk(Object.assign({ userAgent: DESPIA_UA }, options, {
    onCommand: (command, win) => {
      sentAt = win[key]; // the earlier value is gone by now, or it is not
      win.setTimeout(() => { win[key] = 'fresh'; }, 50);
    }
  }));
  env.win[key] = 'earlier';
  const result = outcome(read(env.despia));
  await env.clock.tick(2000);
  assert.equal(result.error, undefined, key);
  return { env, result, seen: { commands: env.commands.slice(), clearedAtSend: sentAt === undefined, left: env.win[key] } };
}

test("names: a customer's vault key that starts like an app object reads exactly as in 1.0.28", async () => {
  for (const key of OWN_KEYS) {
    const before = await readWith({ file: RELEASE_1_0_28 }, key, (despia) => despia('readvault://?key=' + key, [key]));
    const after = await readWith({}, key, (despia) => despia.vault.get({ key }));
    assert.deepStrictEqual(after.seen, before.seen, key);
    assert.equal(after.result.value, before.result.value[key], key);
    assert.equal(after.result.value, 'fresh', key);
    assert.equal(after.env.despia.legacy.variable(key), before.env.despia[key], key);
  }
});

test('names: such a key can be written, and waited for through despia.legacy.variable', async () => {
  for (const key of OWN_KEYS) {
    const env = legacyApp(() => {});
    const written = outcome(env.despia.vault.set({ key, value: 'v' }));
    await env.clock.tick(50);
    assert.equal(written.error, undefined, key);
    assert.deepStrictEqual(env.commands, ['setvault://?key=' + key + '&value=v'], key);
    const waited = outcome(env.despia.legacy.variable(key, { wait: true }));
    env.win.setTimeout(() => { env.win[key] = 'here'; }, 50);
    await env.clock.tick(2000);
    assert.equal(waited.value, 'here', key);
  }
});

test("names: an app object on the page is never deleted, whatever key asks for it", async () => {
  for (const key of lists.objects) {
    for (const value of [{ live: true }, function helper() {}]) {
      const env = legacyApp((win) => { win[key] = value; });
      await assert.rejects(env.despia.vault.get({ key }), { code: 'bad_args', path: 'args.key' }, key);
      assert.deepStrictEqual(env.commands, [], key);
      assert.equal(env.win[key], value, key);
    }
  }
});

test("names: the command channel and the bridge are refused as keys even when the page holds nothing there", async () => {
  for (const key of ['despia', '_despia', 'despiaBridge']) {
    const env = legacyApp(() => {});
    await assert.rejects(env.despia.vault.get({ key }), { code: 'bad_args', path: 'args.key' }, key);
    assert.throws(() => env.despia.legacy.variable(key), { name: 'TypeError' }, key);
    assert.deepStrictEqual(env.commands, [], key);
  }
});

test("names: a variable the SDK itself binds may not start like an app object", () => {
  const sent = () => assert.fail('a command was sent');
  for (const variable of ['DespiaAddedLater', 'despiaAddedLater', 'AndroidAddedLater']) {
    const legacy = { scheme: 'x', variable, answer: 'variable' };
    assert.throws(() => legacyCall(sent, 'tool', 'get', legacy, {}), { code: 'bad_args' }, variable);
  }
});

test('names: keys that merely start with "on" read like any other key', async () => {
  for (const key of ['onboardingDone', 'online', 'once', 'one']) {
    const env = legacyApp(() => {}, (command, win) => {
      win.setTimeout(() => { win[key] = 'yes'; }, 50);
    });
    const result = outcome(env.despia.vault.get({ key }));
    await env.clock.tick(2000);
    assert.equal(result.value, 'yes', key);
    assert.deepStrictEqual(env.commands, ['readvault://?key=' + key], key);
  }
});

test('names: real handler slots are still refused at run time', async () => {
  const env = legacyApp((win) => { win.onclick = null; win.onload = function load() {}; });
  await assert.rejects(env.despia.vault.get({ key: 'onclick' }), { code: 'bad_args', path: 'args.key' });
  await assert.rejects(env.despia.vault.get({ key: 'onload' }), { code: 'bad_args', path: 'args.key' });
  assert.deepStrictEqual(env.commands, []);
  assert.equal(typeof env.win.onload, 'function');
  assert.equal('onclick' in env.win, true);
});

test('names: getters and browser properties are not deleted', async () => {
  const env = legacyApp((win) => {
    Object.defineProperty(win, 'innerWidth', { get() { return 390; }, configurable: true });
    Object.defineProperty(win, 'pageGetter', { get() { return 'g'; }, configurable: true });
    Object.defineProperty(win, 'fixedValue', { value: 'v', configurable: false, writable: true });
  });
  for (const key of ['innerWidth', 'pageGetter', 'fixedValue']) {
    await assert.rejects(env.despia.vault.get({ key }), { code: 'bad_args', path: 'args.key' }, key);
  }
  assert.deepStrictEqual(env.commands, []);
  assert.equal(env.win.innerWidth, 390);
  assert.equal(env.win.pageGetter, 'g');
});

test('names: a value the app wrote earlier is cleared and read again', async () => {
  let answers = 0;
  const env = legacyApp(() => {}, (command, win) => {
    answers += 1;
    const value = 'fresh-' + answers;
    win.setTimeout(() => { win.sessionToken = value; }, 50);
  });
  const first = outcome(env.despia.vault.get({ key: 'sessionToken' }));
  await env.clock.tick(2000);
  assert.equal(first.value, 'fresh-1');
  assert.equal(env.win.sessionToken, 'fresh-1');
  const second = outcome(env.despia.vault.get({ key: 'sessionToken' }));
  await env.clock.tick(2000);
  assert.equal(second.value, 'fresh-2');
});
