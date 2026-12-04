// despia.surface.open, tested through the package entry point.
// SURFACE_TARGET points the suite at another copy of index.js (test/mutants.js uses it).
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const target = process.env.SURFACE_TARGET || path.join(__dirname, '..', 'index.js');
const source = fs.readFileSync(target, 'utf8');
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// A fresh copy of the package each time: it keeps one channel per page.
function load(window) {
  const module = { exports: {} };
  const sandbox = { module, window, console, setTimeout, clearTimeout, EventTarget, Event, Uint8Array };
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
  return { w, log, names, sent, hold, watchers, fail, listeners: () => listeners, despia: load(w) };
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

  async 'what the package did before still works'() {
    const w = { deviceInfo: { a: 1 }, surface: 'page variable' };
    const despia = load(w);
    assert.strictEqual(typeof despia, 'function');
    assert.strictEqual(despia.deviceInfo, w.deviceInfo);
    assert.strictEqual(despia.missing, undefined);
    assert.strictEqual(despia.then, undefined);
    assert.strictEqual(typeof despia.surface.open, 'function'); // the package member wins over window.surface
    await despia('lighthaptic://');
    assert.strictEqual(w.despia, 'lighthaptic://');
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

(async () => {
  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    let timer;
    try {
      await Promise.race([test(), new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timed out')), 2000);
      })]);
    } catch (e) {
      failed++;
      console.error('FAIL ' + name + '\n' + (e && e.message));
    }
    clearTimeout(timer);
  }
  console.log(failed ? failed + ' failed' : Object.keys(tests).length + ' tests passed');
  process.exit(failed ? 1 : 0);
})();
