'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSdk, ok, DESPIA_UA } = require('./helpers');
const { generate, camelCase } = require('../scripts/generate-features');

const nativeCalls = (env) => env.calls.filter((c) => c.feature !== 'bridge');
const catalogWith = (actions, extra) => [{ file: 'c.json', catalog: { features: { feat: Object.assign({ actions, events: {} }, extra) } } }];
const req = (extra) => Object.assign({ kind: 'request', args: {} }, extra);

test('camelCase: the segment after each underscore is capitalised', () => {
  assert.equal(camelCase('set_expiry'), 'setExpiry');
  assert.equal(camelCase('embedded_hide'), 'embeddedHide');
  assert.equal(camelCase('a_b_c'), 'aBC');
  assert.equal(camelCase('get'), 'get');
  assert.equal(camelCase('app_version'), 'appVersion');
});

test('public feature and action names use camelCase without changing the request', async () => {
  const env = loadSdk({ fixture: true, userAgent: DESPIA_UA, bridge: () => ok({ enabled: true }) });
  assert.equal((await env.despia.preventSleep.state()).enabled, true);
  await env.despia.notes.setExpiry({ id: '1', seconds: 5 });
  await env.despia.media.embeddedHide({ animated: true });
  assert.deepStrictEqual(nativeCalls(env).map((c) => [c.feature, c.action, c.args]), [
    ['prevent_sleep', 'state', {}],
    ['notes', 'set_expiry', { id: '1', seconds: 5 }],
    ['media', 'embedded_hide', { animated: true }]
  ]);
  assert.equal('prevent_sleep' in env.despia, false);
  assert.equal('set_expiry' in env.despia.notes, false);
  assert.equal('embedded_hide' in env.despia.media, false);
});

test('camelCase actions use the original legacy routes when the bridge is absent', async () => {
  const env = loadSdk({ fixture: true, userAgent: DESPIA_UA });
  await env.despia.notes.setExpiry({ id: '1', seconds: 5 });
  await env.clock.tick(5);
  assert.deepStrictEqual(env.commands, ['extension://notes/set_expiry?id=1&seconds=5']);
});

test('existing Device methods keep their snake_case aliases', async () => {
  const hello = { v: 1, platform: 'ios', features: {
    device: { version: '1.0.0', actions: ['app_version', 'store_location'], events: [] }
  } };
  const env = loadSdk({ userAgent: DESPIA_UA, hello, bridge: () => ok({}) });
  await env.despia.device.appVersion();
  await env.despia.device.app_version();
  await env.despia.device.storeLocation();
  await env.despia.device.store_location();
  assert.deepStrictEqual(nativeCalls(env).map((c) => c.action), [
    'app_version', 'app_version', 'store_location', 'store_location'
  ]);
  assert.equal(env.despia.device.appVersion, env.despia.device.app_version);
  assert.equal(env.despia.device.storeLocation, env.despia.device.store_location);
});

test('a single-word action has no alternate name', () => {
  const { runtime } = generate(catalogWith({ get: req(), set_expiry: req() }));
  assert.equal('alias' in runtime.feat.actions.get, false);
  assert.equal('name' in runtime.feat.actions.get, false);
  assert.equal(runtime.feat.actions.set_expiry.name, 'setExpiry');
});

test('SDK words still win: a feature namespace keeps its own on()', () => {
  const env = loadSdk({ fixture: true, userAgent: DESPIA_UA, bridge: () => ok({}) });
  assert.equal(typeof env.despia.notes.on, 'function');
  env.win.setExpiry = 'window-value';
  assert.equal(typeof env.despia.notes.setExpiry, 'function');
});

test('generator: two actions whose camelCase forms collide are refused, naming both', () => {
  assert.throws(() => generate(catalogWith({ a_1b: req(), a1b: req() })),
    (err) => /feat/.test(err.message) && /a_1b/.test(err.message) && /a1b/.test(err.message) && /camelCase/.test(err.message));
});

test('generator: names that could not be camelCased cleanly are refused', () => {
  assert.throws(() => generate(catalogWith({ set__expiry: req() })), /trailing or doubled/);
  assert.throws(() => generate(catalogWith({ set_: req() })), /trailing or doubled/);
  assert.throws(() => generate(catalogWith({ _set: req() })), /invalid action name/);
  assert.throws(() => generate(catalogWith({ '1set': req() })), /invalid action name/);
});

test('generator: an action that would take over on() is refused', () => {
  assert.throws(() => generate(catalogWith({ on: req() })), /reserved/);
  assert.throws(() => generate(catalogWith({ then: req() })), /reserved/);
});

test('generator: conflicting feature namespaces and inherited JavaScript names are refused', () => {
  const features = { flag_1x: { actions: {} }, flag1x: { actions: {} } };
  assert.throws(() => generate([{ catalog: { features } }]), /flag_1x.*flag1x/);
  assert.throws(() => generate([{ catalog: { features: { to_string: { actions: {} } } } }]),
    /toString.*reserved feature id/);
});

test('types: new public names are camelCase', () => {
  const { dts } = generate(catalogWith({ set_expiry: req({ description: 'Set it.' }) }));
  assert.match(dts, /\/\*\*\n\s+\* Set it\.\n\s+\* Wire name: `set_expiry`\.\n\s+\*\/\n\s+setExpiry: \{/);
  assert.doesNotMatch(dts, /\n\s+set_expiry:/);
});
