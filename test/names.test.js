'use strict';

// Window variable names the SDK refuses for names it binds or reads out
// itself, and vault keys, which are the page's data and follow 1.0.28.

const test = require('node:test');
const assert = require('node:assert/strict');
const { jsNameOK } = require('../src/names');
const { legacyCall } = require('../src/legacycall');
const { despiaFunction } = require('../src/legacy');
const { loadSdk, outcome, DESPIA_UA, RELEASE_1_0_28 } = require('./helpers');
const lists = require('./fixtures/reserved-names.json');

// Not listed in the SDK, which ships publicly. The catalog binds no such name.
const BY_VALUE_ONLY = ['NativeSpeechRecognition'];

// The only vault keys vault.get refuses.
const APP_CHANNELS = ['despia', '_despia', 'virtual'];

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

// One read of `key` against `file`, with the page set up by `page` either
// before the SDK loads or after, and the fake app answering 50 ms after the
// command. Reports what the app was sent and what happened to the variable.
async function readOnce({ file, key, page, early, read }) {
  let original;
  const setup = (win) => { page(win); original = win[key]; };
  const env = loadSdk({
    file,
    userAgent: DESPIA_UA,
    before: early ? setup : undefined,
    onCommand: (command, win) => win.setTimeout(() => {
      try { win[key] = 'fresh'; } catch (e) { /* the app cannot write it either */ }
    }, 50)
  });
  if (!early) setup(env.win);
  const result = outcome(Promise.resolve().then(() => read(env.despia)));
  await env.clock.tick(31000);
  assert.equal(result.settled, true, key);
  const d = Object.getOwnPropertyDescriptor(env.win, key);
  return {
    result,
    seen: {
      commands: env.commands.slice(),
      failed: result.error !== undefined,
      present: !!d,
      untouched: original !== undefined && !!d && env.win[key] === original,
      left: typeof env.win[key] === 'string' ? env.win[key] : typeof env.win[key]
    }
  };
}

// vault.get must do to the page what despia(command, [key]) does in 1.0.28.
async function sameAsRelease(key, page = () => {}, early = false) {
  const command = 'readvault://?key=' + encodeURIComponent(key);
  const before = await readOnce({ file: RELEASE_1_0_28, key, page, early, read: (d) => d(command, [key]).then((v) => v[key]) });
  const after = await readOnce({ key, page, early, read: (d) => d.vault.get({ key }) });
  assert.deepStrictEqual(after.seen, before.seen, key);
  assert.equal(after.result.value, before.result.value, key);
  return after;
}

test('names: a page global that existed before the SDK loaded does not stop a vault key of the same name', async () => {
  for (const [key, value] of [['userId', 'u-1'], ['userId', { id: 1 }], ['token', function token() {}]]) {
    const after = await sameAsRelease(key, (win) => { win[key] = value; }, true);
    assert.equal(after.result.error, undefined, key);
    assert.equal(after.result.value, 'fresh', key);
  }
});

test('names: no vault key is refused for its name or for what the page holds there', async () => {
  const keys = ['userId', 'user-id', 'com.app.token', 'with space', '1x', 'x'.repeat(100), '__x', 'onclick', 'onload',
    'toString', 'fetch', 'constructor', 'despiaToken', 'Despia', 'Android', 'AndroidToken',
    'despia_', '_despia_', 'Virtual', 'virtual2'];
  for (const key of keys) {
    const after = await sameAsRelease(key);
    assert.equal(after.result.value, 'fresh', key);
    await sameAsRelease(key, (win) => { win[key] = 'earlier'; });
    await sameAsRelease(key, (win) => { win[key] = { live: true }; });
  }
  await sameAsRelease('pageGetter', (win) => Object.defineProperty(win, 'pageGetter', { get: () => 'g', configurable: true }));
  await sameAsRelease('fixedValue', (win) => Object.defineProperty(win, 'fixedValue', { value: 'v', writable: true }));
});

// What 1.0.28 does to the objects the app puts on the page, a vault key naming one does too.
test('names: a vault key naming an app object does what it does in 1.0.28', async () => {
  for (const key of [].concat(lists.objects, ['nativeext']).filter((k) => !APP_CHANNELS.includes(k))) {
    const after = await sameAsRelease(key, (win) => {
      Object.defineProperty(win, key, { value: { live: true }, writable: true, configurable: true });
    });
    assert.equal(after.seen.untouched, false, key);
  }
  // the bridge's own properties are fixed: the command is sent and the object stays
  for (const key of ['despiaBridge', '__despiaBridgeDeliver', '__despiaBridgeDoc']) {
    const page = (win) => Object.defineProperty(win, key, { value: Object.freeze({ own: true }) });
    const command = 'readvault://?key=' + key;
    const before = await readOnce({ file: RELEASE_1_0_28, key, page, read: (d) => d(command, [key]) });
    const after = await readOnce({ key, page, read: (d) => d.vault.get({ key }) });
    assert.deepStrictEqual(after.seen.commands, before.seen.commands, key);
    assert.equal(after.seen.untouched, true, key);
    assert.equal(before.seen.untouched, true, key);
    assert.ok(after.result.error, key);
  }
});

// A page throws when strict code clears a fixed property, here and in 1.0.28.
// The test window above does not, so this runs the channel against a plain object.
test('names: a key naming a property the page cannot clear fails the call after the command is sent', () => {
  const sent = [];
  const page = Object.defineProperty({}, 'despiaBridge', { value: Object.freeze({ own: true }) });
  Object.defineProperty(page, 'despia', { configurable: true, set: (command) => sent.push(command) });
  const legacy = { scheme: 'readvault', args: [{ arg: 'key', name: 'key' }], variable: '{key}', answer: 'variable' };
  global.window = page;
  try {
    assert.throws(() => legacyCall(despiaFunction, 'vault', 'get', legacy, { key: 'despiaBridge' }), { code: 'bad_args' });
  } finally {
    delete global.window;
  }
  assert.deepStrictEqual(sent, ['readvault://?key=despiaBridge']);
  assert.equal(page.despiaBridge.own, true);
});

test('names: vault.get refuses the command channel and the app objects, and leaves them working', async () => {
  for (const key of APP_CHANNELS) {
    const held = { _despia: { own: '_despia' }, virtual: { own: 'virtual' } };
    const env = legacyApp((win) => {
      Object.keys(held).forEach((name) => {
        Object.defineProperty(win, name, { value: held[name], writable: true, configurable: true });
      });
    }, (command, win) => win.setTimeout(() => { if (command === 'readvault://?key=userId') win.userId = 'u-1'; }, 50));
    const channel = Object.getOwnPropertyDescriptor(env.win, 'despia');

    await assert.rejects(Promise.resolve().then(() => env.despia.vault.get({ key })),
      { name: 'DespiaError', code: 'bad_args', path: 'args.key' }, key);
    await env.clock.tick(50);
    assert.deepStrictEqual(env.commands, [], key + ': nothing was sent');
    assert.strictEqual(Object.getOwnPropertyDescriptor(env.win, 'despia').set, channel.set, key);
    Object.keys(held).forEach((name) => assert.strictEqual(env.win[name], held[name], key + ' left ' + name));

    const next = outcome(env.despia.vault.get({ key: 'userId' }));
    await env.clock.tick(2000);
    assert.equal(next.value, 'u-1', key + ': the next command still reaches the app');
  }
});

test('names: vault.get without a key string sends nothing', async () => {
  const env = legacyApp(() => {});
  for (const args of [undefined, {}, { key: '' }, { key: 5 }, { key: null }]) {
    await assert.rejects(env.despia.vault.get(args), { code: 'bad_args', path: 'args.key' });
  }
  assert.deepStrictEqual(env.commands, []);
});

test('names: such a key can be written, and waited for through despia.legacy.variable', async () => {
  for (const key of ['despiaToken', 'despia_user_id', 'DespiaKey', 'AndroidToken']) {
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

test('names: despia.legacy.variable still refuses the command channel and the bridge', () => {
  const env = legacyApp(() => {});
  for (const key of ['despia', '_despia', 'despiaBridge']) {
    assert.throws(() => env.despia.legacy.variable(key), { name: 'TypeError' }, key);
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
