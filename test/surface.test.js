// despia.surface.open and the deprecated window.surface read, tested through the package entry point.
// SURFACE_TARGET points the suite at another copy of index.js (test/mutants.js uses it).
'use strict';
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const target = process.env.SURFACE_TARGET || path.join(__dirname, '..', 'index.js');
const source = fs.readFileSync(target, 'utf8');
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// A fresh copy of the package each time: it keeps one channel per page.
function load(window, warnings = []) {
  const module = { exports: {} };
  const quiet = { log() {}, error() {}, warn: (text) => warnings.push(String(text)) };
  const sandbox = { module, window, console: quiet, setTimeout, clearTimeout, EventTarget, Event, Uint8Array };
  vm.runInNewContext(source, sandbox, { filename: target });
  return module.exports;
}

// A page inside the app. `fail[action]` is the code the app answers; `hold[action]` keeps the reply.
function app(platform, options = {}) {
  const fail = options.fail || {};
  const log = [];
  const hold = {};
  const watchers = {};
  let listeners = 0;
  const w = {
    crypto: require('crypto').webcrypto,
    open(url, name) {
      log.push(['window.open', { url, target: name }]);
      if (options.noWindow) return null;
      const win = { closed: false, close() { this.closed = true; }, document: { documentElement: { dataset: {} } } };
      w.windows.push(win);
      return win;
    },
    windows: [],
  };
  function receive(message, ok, refuse) {
    const { action, call, ...args } = message;
    log.push([action, args]);
    if (action === 'surface.watch') watchers[args.id] = ok;
    else if (fail[action]) refuse(fail[action]);
    else if (action in hold) hold[action] = ok;
    else ok();
  }
  if (platform === 'ios') {
    w.webkit = { messageHandlers: { despiaSurface: {
      postMessage: (message) => new Promise((resolve, reject) =>
        receive(message, () => resolve(true), (code) => reject(new Error(code)))),
    } } };
  } else {
    let onmessage = null;
    w.__despiaSurfaceNative = {
      set onmessage(f) { listeners++; onmessage = f; },
      postMessage(text) {
        assert.strictEqual(typeof text, 'string');
        const message = JSON.parse(text);
        assert.strictEqual(typeof message.call, 'string');
        const reply = (extra) => setTimeout(() => onmessage({ data: JSON.stringify({ call: message.call, ...extra }) }), 0);
        receive(message, () => reply({ ok: true }), (code) => reply({ ok: false, code }));
      },
    };
  }
  const names = () => log.map((e) => e[0]).filter((n) => n !== 'surface.watch');
  const sent = (name) => log.filter((e) => e[0] === name).map((e) => e[1]);
  const warnings = [];
  return { w, log, names, sent, hold, watchers, fail, warnings, listeners: () => listeners, despia: load(w, warnings) };
}

const tests = {
  async 'android: expect, open, confirm'() {
    const a = app('android');
    const s = await a.despia.surface.open({ host: 'sheet' });
    assert.deepStrictEqual(a.names(), ['surface.expect', 'window.open', 'surface.confirm']);
    assert.deepStrictEqual({ ...a.sent('window.open')[0] }, { url: '', target: '_blank' });
    const expect = a.sent('surface.expect')[0];
    assert.deepStrictEqual(Object.keys(expect).sort(), ['host', 'id', 'token']);
    // the app accepts only [A-Za-z0-9-]{16,64}, and id and token must differ
    assert.match(expect.id, /^[A-Za-z0-9-]{16,64}$/);
    assert.match(expect.token, /^[A-Za-z0-9-]{16,64}$/);
    assert.notStrictEqual(expect.token, expect.id);
    assert.strictEqual(a.sent('surface.confirm')[0].id, expect.id);
    assert.strictEqual(s.id, expect.id);
    assert.strictEqual(s.host, 'sheet');
    assert.strictEqual(s.window, a.w.windows[0]);
    assert.strictEqual(s.document, a.w.windows[0].document);
    assert.strictEqual(s.document.documentElement.dataset.despiaSurface, expect.token);
    assert.strictEqual(a.sent('surface.watch')[0].id, expect.id);
  },

  async 'ios: the page finds the window the app opened by name'() {
    const a = app('ios');
    const s = await a.despia.surface.open({ host: 'sheet', detent: 'half' });
    assert.deepStrictEqual({ ...a.sent('window.open')[0] }, { url: '', target: 'despia-surface-' + s.id });
    assert.strictEqual(a.sent('surface.expect')[0].detent, 'half');
  },

  async 'android: expect says whether the open carries a tap, read right before it is sent'() {
    for (const tapped of [true, false]) {
      const a = app('android');
      a.w.navigator = { userActivation: { isActive: tapped } };
      await a.despia.surface.open({ host: 'sheet' });
      assert.strictEqual(a.sent('surface.expect')[0].gesture, tapped);
    }
    const a = app('android');
    const activation = { isActive: true };
    a.w.navigator = { userActivation: activation };
    const open = a.w.open;
    a.w.open = (url, name) => { activation.isActive = false; return open(url, name); }; // a window uses up the tap
    // the second call is made while the tap is still there, and sends after it is gone
    await Promise.all([a.despia.surface.open({ host: 'sheet' }), a.despia.surface.open({ host: 'sheet' })]);
    assert.deepStrictEqual(a.sent('surface.expect').map((m) => m.gesture), [true, false]);
  },

  async 'android without navigator.userActivation: no gesture field'() {
    for (const navigator of [undefined, {}]) {
      const a = app('android');
      a.w.navigator = navigator;
      await a.despia.surface.open({ host: 'sheet' });
      assert.strictEqual('gesture' in a.sent('surface.expect')[0], false);
    }
  },

  async 'ios: never a gesture field'() {
    const a = app('ios');
    a.w.navigator = { userActivation: { isActive: true } };
    await a.despia.surface.open({ host: 'sheet' });
    assert.strictEqual('gesture' in a.sent('surface.expect')[0], false);
  },

  async 'android: only a failed claim is named in the console'() {
    const failed = app('android', { fail: { 'surface.confirm': 'claim_failed' } });
    await assert.rejects(failed.despia.surface.open({ host: 'sheet' }), { code: 'claim_failed' });
    assert.strictEqual(failed.warnings.length, 1);
    assert.match(failed.warnings[0], /window\.open from another script or frame/);
    const quiet = [
      app('ios', { fail: { 'surface.confirm': 'claim_failed' } }),
      app('android', { fail: { 'surface.expect': 'forbidden_origin' } }),
      app('android', { fail: { 'surface.confirm': 'unsupported' } }),
    ];
    for (const a of quiet) {
      await assert.rejects(a.despia.surface.open({ host: 'sheet' }));
      assert.deepStrictEqual(a.warnings, []);
    }
  },

  async 'edge is passed on'() {
    const a = app('android');
    await a.despia.surface.open({ host: 'drawer', edge: 'end' });
    assert.strictEqual(a.sent('surface.expect')[0].edge, 'end');
  },

  async 'outside the app: unsupported, and nothing is touched'() {
    let opened = 0;
    for (const window of [undefined, { open: () => opened++ }, { open: () => opened++, webkit: { messageHandlers: {} } }]) {
      const despia = load(window);
      await assert.rejects(despia.surface.open({ host: 'sheet' }), { code: 'unsupported' });
    }
    assert.strictEqual(opened, 0);
  },

  async 'a channel that appears later is used'() {
    const w = {};
    const despia = load(w);
    await assert.rejects(despia.surface.open({ host: 'sheet' }), { code: 'unsupported' });
    const a = app('ios');
    Object.assign(w, a.w);
    await despia.surface.open({ host: 'sheet' });
  },

  async 'bad options reach neither the app nor window.open'() {
    const a = app('ios');
    for (const options of [undefined, null, 'sheet', {}, { host: 'popup' }, { host: 'slot' },
      { host: 'sheet', detent: 1 }, { host: 'drawer', edge: 'left' }, Object.assign(() => {}, { host: 'sheet' })]) {
      await assert.rejects(a.despia.surface.open(options), { code: 'bad_options' });
    }
    assert.deepStrictEqual(a.log, []);
  },

  async 'a refused expect keeps its code, opens nothing and does not block the queue'() {
    for (const platform of ['ios', 'android']) {
      for (const code of ['bad_options', 'unsupported', 'forbidden_frame', 'forbidden_origin', 'claim_failed']) {
        const a = app(platform, { fail: { 'surface.expect': code } });
        await assert.rejects(a.despia.surface.open({ host: 'sheet' }), { code });
        assert.deepStrictEqual(a.names(), ['surface.expect']);
        delete a.fail['surface.expect'];
        await a.despia.surface.open({ host: 'sheet' });
      }
    }
  },

  async 'an unknown code from the app becomes claim_failed'() {
    const a = app('ios', { fail: { 'surface.expect': 'something_else' } });
    await assert.rejects(a.despia.surface.open({ host: 'sheet' }), { code: 'claim_failed' });
  },

  async 'no window: claim_failed, disarmed, not confirmed'() {
    const a = app('ios', { noWindow: true });
    await assert.rejects(a.despia.surface.open({ host: 'sheet' }), { code: 'claim_failed' });
    assert.deepStrictEqual(a.names(), ['surface.expect', 'window.open', 'surface.close']);
    assert.strictEqual(a.sent('surface.close')[0].id, a.sent('surface.expect')[0].id);
  },

  async 'a refused confirm closes the window, disarms and does not block the queue'() {
    const a = app('android', { fail: { 'surface.confirm': 'claim_failed' } });
    await assert.rejects(a.despia.surface.open({ host: 'sheet' }), { code: 'claim_failed' });
    assert.strictEqual(a.w.windows[0].closed, true);
    assert.strictEqual(a.sent('surface.close').length, 1);
    delete a.fail['surface.confirm'];
    await a.despia.surface.open({ host: 'sheet' });
  },

  async 'open resolves only after the app confirms'() {
    const a = app('ios');
    a.hold['surface.confirm'] = null;
    let done = false;
    const open = a.despia.surface.open({ host: 'sheet' }).then(() => { done = true; });
    for (let i = 0; i < 5; i++) await tick();
    assert.strictEqual(done, false);
    a.hold['surface.confirm']();
    await open;
  },

  async 'window.open runs in the task of the reply'() {
    for (const platform of ['ios', 'android']) {
      const a = app(platform);
      a.hold['surface.expect'] = null;
      const order = [];
      const open = a.w.open;
      a.w.open = (url, name) => { order.push('window.open'); return open(url, name); };
      const result = a.despia.surface.open({ host: 'sheet' });
      await tick();
      const reply = a.hold['surface.expect'];
      if (platform === 'ios') {
        setTimeout(() => order.push('later task'), 0);
        reply();
      } else {
        reply(); // schedules the reply's task; the later task is queued behind it
        setTimeout(() => order.push('later task'), 0);
      }
      await result;
      await tick();
      assert.deepStrictEqual(order, ['window.open', 'later task']);
    }
  },

  async 'one pending open at a time, one reply listener per page'() {
    const a = app('android');
    await Promise.all([a.despia.surface.open({ host: 'sheet' }), a.despia.surface.open({ host: 'sheet' })]);
    assert.deepStrictEqual(a.names(), ['surface.expect', 'window.open', 'surface.confirm',
      'surface.expect', 'window.open', 'surface.confirm']);
    assert.strictEqual(a.listeners(), 1);
  },

  async 'close() fires close once and tells the app once'() {
    const a = app('ios');
    const s = await a.despia.surface.open({ host: 'sheet' });
    let closes = 0;
    s.addEventListener('close', () => closes++);
    s.close();
    s.close();
    assert.strictEqual(closes, 1);
    assert.strictEqual(s.window.closed, true);
    assert.strictEqual(a.sent('surface.close').length, 1);
    assert.strictEqual(a.sent('surface.close')[0].id, s.id);
  },

  async 'a close by the host fires the same event once, without telling the app'() {
    for (const platform of ['ios', 'android']) {
      const a = app(platform);
      const s = await a.despia.surface.open({ host: 'sheet' });
      let closes = 0;
      s.addEventListener('close', () => closes++);
      a.watchers[s.id]();
      await tick();
      await tick();
      assert.strictEqual(closes, 1);
      s.close();
      assert.strictEqual(closes, 1);
      assert.strictEqual(s.window.closed, true);
      assert.strictEqual(a.sent('surface.close').length, 0);
    }
  },

  async 'opening queues no protocol command'() {
    const a = app('ios');
    await a.despia.surface.open({ host: 'sheet' });
    assert.strictEqual('despia' in a.w, false);
  },

  async 'without a window.surface there is no deprecation notice, and the rest is as before'() {
    const a = app('ios');
    a.w.deviceInfo = { a: 1 };
    await a.despia.surface.open({ host: 'sheet' });
    assert.strictEqual(a.despia.deviceInfo, a.w.deviceInfo);
    assert.strictEqual(a.despia.missing, undefined);
    assert.strictEqual(a.despia.then, undefined);
    assert.deepStrictEqual(Object.keys(a.despia), []);
    a.w.surface = undefined;
    assert.strictEqual(typeof a.despia.surface.open, 'function');
    a.w.surface = a.despia.surface;
    assert.strictEqual(a.despia.surface, a.w.surface);
    assert.deepStrictEqual(a.warnings, []);
  },

  async 'a window.surface object is still read, and open works on it; one notice'() {
    for (const value of [{ colour: 'red' }, function helper() { return 7; }, ['a']]) {
      const a = app('ios');
      assert.strictEqual(typeof a.despia.surface.open, 'function'); // read before the page sets its variable
      const keys = Object.keys(value);
      const json = JSON.stringify(value);
      a.w.surface = value;
      assert.strictEqual(a.despia.surface, value);
      const s = await a.despia.surface.open({ host: 'sheet' });
      assert.strictEqual(s.host, 'sheet');
      assert.strictEqual(a.despia.surface, value);
      assert.deepStrictEqual(Object.keys(value), keys);
      assert.strictEqual(JSON.stringify(value), json);
      assert.strictEqual(a.warnings.length, 1);
      assert.match(a.warnings[0], /deprecated; use window\.surface/);
      value.open = 'mine'; // the page can still use the name
      assert.strictEqual(value.open, 'mine');
    }
  },

  async 'a window.surface that cannot carry open is returned untouched, with one notice'() {
    const own = () => 'page open';
    const otherOrigin = new Proxy({}, { has() { throw new Error('SecurityError'); } });
    for (const value of ['text', '', 0, 5, false, true, null, { open: own }, { open: false },
      Object.create({ open: own }), Object.freeze({}), otherOrigin]) {
      const a = app('ios');
      a.w.surface = value;
      const before = value && value !== otherOrigin ? value.open : undefined;
      assert.strictEqual(a.despia.surface, value);
      assert.strictEqual(a.despia.surface, value);
      if (value && value !== otherOrigin) assert.strictEqual(value.open, before);
      assert.strictEqual(a.warnings.length, 1);
      assert.match(a.warnings[0], /is not available on this page/);
    }
  },

  async 'assigning despia.surface replaces it, as it did before'() {
    const a = app('ios');
    a.despia.surface = 'assigned';
    assert.strictEqual(a.despia.surface, 'assigned');
  },

  async 'outside the app, a page with its own window.surface object also gets unsupported'() {
    const despia = load({ surface: {} });
    await assert.rejects(despia.surface.open({ host: 'sheet' }), { code: 'unsupported' });
  },

  async 'script tag, AMD, require and import all carry surface.open'() {
    const root = {};
    vm.runInNewContext(source, { self: root, console, setTimeout });
    assert.strictEqual(typeof root.despia.surface.open, 'function');
    let amd;
    const define = (deps, factory) => { amd = factory(); };
    define.amd = true;
    vm.runInNewContext(source, { define, console, setTimeout });
    assert.strictEqual(typeof amd.surface.open, 'function');
    if (!process.env.SURFACE_TARGET) {
      assert.strictEqual(typeof require('despia-native').surface.open, 'function');
      assert.strictEqual(typeof (await import('despia-native')).default.surface.open, 'function');
    }
  },
};

for (const [name, run] of Object.entries(tests)) test(name, { timeout: 2000 }, run);
