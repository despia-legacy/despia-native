'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createApi } = require('../src/api');
const { generate } = require('../scripts/generate-features');
const { DespiaError } = require('../src/errors');

const wireFeature = 'sample_player';
const wireAction = 'set_state';
const entry = '__despiaSamplePlayerPageAdapter';

function declaration(timeoutMs = 10000) {
  return {
    features: { [wireFeature]: {
      actions: {
        [wireAction]: {
          kind: 'request', timeoutMs, args: { state: { type: 'string', required: true } },
          returns: { statuses: { success: {} } }
        },
        other: { kind: 'request', args: {} }
      },
      events: { changed: { scope: 'document', data: { type: 'object' } } },
      pageAdapter: { platform: 'ios', actions: [wireAction], entry, event: 'changed' }
    } }
  };
}

function setup(t, { platform = 'ios', installed = true, behavior = 'page_adapter', immutable = true, adapter, timeoutMs } = {}) {
  const spec = declaration(timeoutMs);
  const catalog = generate([{ file: 'test', catalog: spec }]).runtime;
  const calls = [];
  const packets = [];
  const webCalls = [];
  const previousWindow = global.window;
  global.window = {};
  t.after(() => { global.window = previousWindow; });
  Object.defineProperty(window, entry, {
    writable: !immutable,
    value(action, args, emit) {
      webCalls.push({ action, args });
      if (adapter) return adapter(emit);
      emit({ state: args.state });
      return {};
    }
  });
  const bridge = {
    detect: () => Promise.resolve({
      inApp: true,
      hello: { platform, features: installed ? { [wireFeature]: { actions: [wireAction, 'other'] } } : {} }
    }),
    request(state, feature, action, args) {
      calls.push({ feature, action, args });
      if (typeof behavior === 'function') return behavior();
      if (behavior === 'ok') return Promise.resolve({ native: true });
      return Promise.reject(new DespiaError(behavior, behavior));
    }
  };
  const api = createApi({ catalog, bridge, hub: { intake: packet => packets.push(packet) } });
  return { api: api.features.samplePlayer, calls, packets, webCalls };
}

test('declared page adapter runs after explicit native authorization', async t => {
  const { api, calls, packets, webCalls } = setup(t);
  assert.deepEqual(await api.setState({ state: 'playing' }), { status: 'success' });
  assert.deepEqual(calls, [{ feature: wireFeature, action: wireAction, args: { state: 'playing' } }]);
  assert.deepEqual(webCalls, [{ action: wireAction, args: { state: 'playing' } }]);
  assert.deepEqual(packets, [{ feature: wireFeature, event: 'changed', data: { state: 'playing' } }]);
});

test('native success never runs the page adapter', async t => {
  const { api, webCalls } = setup(t, { behavior: 'ok' });
  assert.deepEqual(await api.setState({ state: 'playing' }), { status: 'success', native: true });
  assert.deepEqual(webCalls, []);
});

for (const [flag, expected] of [
  [{ platform: 'android' }, 'page_adapter'],
  [{ behavior: 'bad_args' }, 'bad_args'],
  [{ behavior: 'unavailable' }, 'unavailable'],
  [{ behavior: 'forbidden_origin' }, 'forbidden_origin'],
  [{ immutable: false }, 'page_adapter'],
  [{ installed: false }, 'feature_not_installed']
]) {
  test(`page adapter refuses ${Object.keys(flag)[0]}`, async t => {
    const { api, webCalls } = setup(t, flag);
    await assert.rejects(api.setState({ state: 'playing' }), { code: expected });
    assert.deepEqual(webCalls, []);
  });
}

test('a request missing from the page adapter keeps the native outcome', async t => {
  const { api, webCalls } = setup(t);
  await assert.rejects(api.other(), { code: 'page_adapter' });
  assert.deepEqual(webCalls, []);
});

test('aborting during native validation prevents the page fallback', async t => {
  const controller = new AbortController();
  const { api, webCalls } = setup(t, {
    behavior() {
      controller.abort();
      return Promise.reject(new DespiaError('page_adapter', 'delegate to page'));
    }
  });
  await assert.rejects(api.setState({ state: 'playing' }, { signal: controller.signal }), { code: 'aborted' });
  assert.deepEqual(webCalls, []);
});

test('an asynchronous adapter consumes the remaining request budget', async t => {
  let emitAfterTimeout;
  const { api, packets } = setup(t, {
    timeoutMs: 100,
    adapter(emit) {
      emitAfterTimeout = emit;
      return new Promise(() => {});
    }
  });
  await assert.rejects(api.setState({ state: 'playing' }), { code: 'timeout' });
  emitAfterTimeout({ state: 'playing' });
  assert.deepEqual(packets, []);
});

test('generation rejects unscoped events and unknown adapter routes', () => {
  const invalid = declaration();
  invalid.features[wireFeature].events.changed.scope = 'app';
  assert.throws(() => generate([{ file: 'test', catalog: invalid }]), /document-scoped/);
  invalid.features[wireFeature].events.changed.scope = 'document';
  invalid.features[wireFeature].pageAdapter.actions = ['typo'];
  assert.throws(() => generate([{ file: 'test', catalog: invalid }]), /declared request/);
});
