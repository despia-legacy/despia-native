// index.js - despia-native 2.0.0
// Generated from src/ by scripts/build.js. Edit src/, then run `npm run build`.
(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
      define([], factory);
    } else if (typeof module === 'object' && module.exports) {
      module.exports = factory();
    } else {
      root.despia = factory();
    }
  }(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var __modules = {};
  var __cache = {};
  function __require(id) {
    if (__cache[id]) return __cache[id].exports;
    var module = (__cache[id] = { exports: {} });
    __modules[id](module, module.exports, __require);
    return module.exports;
  }

  // ---- src/api.js ----
  __modules['./api'] = function (module, exports, require) {
    // Typed API built from the catalog:
    //
    //   despia.<feature>.<action>(args?, opts?)              request -> Promise<Result>
    //   despia.<feature>.<action>(args?, callbacks?, opts?)  job     -> Promise<Job>
    //   despia.<feature>.on(event, fn, { since?, jobId? })   -> off
    //   despia.on(fn)                                        every packet -> off
    //   despia.jobs.list / get / cancel, despia.bridge.*, despia.ready()
    //
    // Each action goes over the JSON bridge when this document has one and the
    // app lists the action; otherwise over its legacy scheme when the catalog
    // has one; otherwise it rejects.

    const { DespiaError, ErrorCodes } = require('./errors');
    const { createJob, checkSince } = require('./jobs');
    const { legacyCall } = require('./legacycall');
    const { exposedNameOK } = require('./names');

    // Words the SDK keeps for itself on `despia.<word>`.
    const SDK_WORDS = ['legacy', 'on', 'jobs', 'bridge', 'ready'];

    const BRIDGE_ACTIONS = [
      'hello', 'subscribe', 'unsubscribe', 'jobs', 'job', 'cancel', 'ack', 'status', 'assets'
    ];

    function isPlainObject(value) {
      return Object.prototype.toString.call(value) === '[object Object]';
    }

    // Rejects with `aborted` as soon as the signal fires; the legacy call itself
    // cannot be taken back, so its answer is dropped.
    function raceAbort(promise, signal, where) {
      if (!signal) return promise;
      return new Promise((resolve, reject) => {
        const onAbort = () => reject(new DespiaError(ErrorCodes.ABORTED, where + ' was aborted'));
        signal.addEventListener('abort', onAbort);
        promise.then(
          (value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
          (err) => { signal.removeEventListener('abort', onAbort); reject(err); }
        );
      });
    }

    // An outcome action answers { status, ...payload }. A handler that returns
    // plain data has the action's default status added.
    function toOutcome(value, fallback) {
      if (isPlainObject(value)) {
        if (value.status === 'failed' || value.status === 'error') {
          // A failure is a rejection, never an outcome.
          const err = isPlainObject(value.error) ? value.error : {};
          throw new DespiaError(typeof err.code === 'string' && err.code ? err.code : ErrorCodes.INTERNAL,
            typeof err.message === 'string' ? err.message : 'Native call failed');
        }
        if (typeof value.status === 'string' && value.status !== '') return value;
        const out = { status: fallback };
        Object.keys(value).forEach((key) => { if (key !== 'status') out[key] = value[key]; });
        return out;
      }
      if (value === undefined || value === null) return { status: fallback };
      return { status: fallback, value };
    }

    function sameJSON(a, b) {
      try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; }
    }

    // The legacy answer of an outcome action. The catalog's `cancelWhen` names the
    // answer that means "the user cancelled": an error code of the answer
    // envelope, or an exact answer value.
    function legacyOutcome(promise, spec) {
      const fallback = spec.returns.default;
      const cancelWhen = spec.legacy.cancelWhen;
      return promise.then((value) => {
        if (cancelWhen && 'equals' in cancelWhen && sameJSON(value, cancelWhen.equals)) return { status: 'cancelled' };
        return toOutcome(value, fallback);
      }, (err) => {
        if (cancelWhen && typeof cancelWhen.code === 'string' && err instanceof DespiaError && err.code === cancelWhen.code) {
          return { status: 'cancelled' };
        }
        throw err;
      });
    }

    function badArgs(where, message) {
      return Promise.reject(new DespiaError(ErrorCodes.BAD_ARGS, where + ': ' + message));
    }

    function createApi({ catalog, bridge, hub, despiaFunction, observeVariable }) {
      function listed(hello, feature, action) {
        const entry = hello && hello.features && hello.features[feature];
        return !!(entry && Array.isArray(entry.actions) && entry.actions.indexOf(action) !== -1);
      }

      function startJob(state, feature, action, spec, args, callbacks, signal) {
        hub.beginStart();
        // A start reply that comes after the caller gave up (abort or local
        // timeout) would leave a job running that nobody holds: cancel it.
        const late = (reply) => {
          const value = reply && reply.ok === true ? reply.value : null;
          if (value && typeof value.jobId === 'string') bridge.builtin('cancel', { jobId: value.jobId }).then(null, () => {});
        };
        return bridge.request(state, feature, action, args, spec.timeoutMs, signal, late).then((value) => {
          const id = value && typeof value === 'object' ? value.jobId : undefined;
          if (typeof id !== 'string' || id === '') {
            throw new DespiaError(ErrorCodes.INTERNAL, feature + '.' + action + ': reply has no jobId');
          }
          const job = createJob({ hub, bridge, feature, action, id, callbacks });
          hub.adopt(id);
          return job;
        }).then((job) => {
          hub.endStart();
          return job;
        }, (err) => {
          hub.endStart();
          throw err;
        });
      }

      function invoke(feature, action, spec, args, callbacks, signal) {
        const where = feature + '.' + action;
        if (args === undefined || args === null) args = {};
        if (!isPlainObject(args)) return badArgs(where, 'args must be a plain object');
        const isJob = spec.kind === 'job';

        return bridge.detect().then((state) => {
          if (!state.inApp) {
            throw new DespiaError(ErrorCodes.NOT_IN_APP, where + ' is only available inside the Despia app');
          }
          if (listed(state.hello, feature, action)) {
            return isJob
              ? startJob(state, feature, action, spec, args, callbacks, signal)
              : bridge.request(state, feature, action, args, spec.timeoutMs, signal).then((value) =>
                (spec.returns ? toOutcome(value, spec.returns.default) : value));
          }
          if (!isJob && spec.legacy) {
            if (signal && signal.aborted) throw new DespiaError(ErrorCodes.ABORTED, where + ' was aborted');
            const called = legacyCall(despiaFunction, feature, action, spec.legacy, args);
            return raceAbort(spec.returns ? legacyOutcome(called, spec) : called, signal, where);
          }
          throw new DespiaError(
            ErrorCodes.FEATURE_NOT_INSTALLED,
            where + ' is not available in this app build'
          );
        });
      }

      function optionsOf(value) {
        return isPlainObject(value) ? value : {};
      }

      function checkCallbacks(callbacks) {
        if (callbacks === undefined || callbacks === null) return null;
        if (!isPlainObject(callbacks)) return 'callbacks must be an object of functions';
        const bad = Object.keys(callbacks).filter((name) => typeof callbacks[name] !== 'function');
        return bad.length ? 'callback "' + bad[0] + '" is not a function' : null;
      }

      function checkListenOptions(opts) {
        if (opts.since !== undefined) {
          checkSince(opts.since);
          if (opts.since !== 'all' && typeof opts.jobId !== 'string') {
            throw new TypeError("Despia: a numeric since needs the jobId it counts for; use 'all' for every job");
          }
        }
        if (opts.jobId !== undefined && typeof opts.jobId !== 'string') {
          throw new TypeError('Despia: jobId must be a string');
        }
      }

      // Shared by despia.<feature>.on and despia.bridge.on.
      function listen(feature, event, fn, opts) {
        opts = optionsOf(opts);
        checkListenOptions(opts);
        const off = hub.on(feature, event, fn, { jobId: opts.jobId, since: opts.since });
        const release = bridge.track(feature, event);
        if (opts.since !== undefined) {
          let since;
          if (opts.since === 'all') since = opts.jobId ? { [opts.jobId]: 0 } : 'all';
          else since = { [opts.jobId]: opts.since };
          bridge.replay(feature, event, since);
        }
        return function stop() {
          off();
          release();
        };
      }

      function createFeature(feature) {
        const spec = catalog[feature];
        const ns = {};
        Object.keys(spec.actions).forEach((action) => {
          const actionSpec = spec.actions[action];
          // The wire name is `action`; `alias` is its camelCase spelling.
          const names = actionSpec.alias ? [actionSpec.alias, action] : [action];
          const method = actionSpec.kind === 'job'
            ? function (args, callbacks, opts) {
              const problem = checkCallbacks(callbacks);
              if (problem) return badArgs(feature + '.' + action, problem);
              return invoke(feature, action, actionSpec, args, callbacks, optionsOf(opts).signal);
            }
            : function (args, opts) {
              return invoke(feature, action, actionSpec, args, null, optionsOf(opts).signal);
            };
          names.forEach((name) => { ns[name] = method; });
        });
        ns.on = function (event, fn, opts) {
          return listen(feature, event, fn, opts);
        };
        return Object.freeze(ns);
      }

      const features = {};
      Object.keys(catalog).forEach((feature) => {
        if (SDK_WORDS.indexOf(feature) === -1) features[feature] = createFeature(feature);
      });

      // despia.bridge: the built-in actions, plus the bridge's own events.
      const builtins = {};
      BRIDGE_ACTIONS.forEach((action) => {
        builtins[action] = function (args) {
          if (args !== undefined && args !== null && !isPlainObject(args)) {
            return badArgs('bridge.' + action, 'args must be a plain object');
          }
          return bridge.builtin(action, args || {});
        };
      });
      builtins.on = function (event, fn, opts) {
        return listen('bridge', event, fn, opts);
      };

      const jobs = {
        list(filter) {
          return bridge.builtin('jobs', optionsOf(filter)).then((value) =>
            (value && Array.isArray(value.jobs) ? value.jobs : []));
        },
        get(jobId) {
          return bridge.builtin('job', { jobId });
        },
        cancel(jobId) {
          return bridge.builtin('cancel', { jobId });
        }
      };

      const legacy = {
        // despia.legacy.variable(name)            -> window[name] now
        // despia.legacy.variable(name, { wait })  -> resolves when it changes
        variable(name, opts) {
          if (!exposedNameOK(name)) throw new TypeError('Despia: "' + String(name) + '" is not a valid window variable name');
          if (opts && opts.wait === true) {
            return new Promise((resolve) => {
              const timeout = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : undefined;
              observeVariable(name, resolve, timeout);
            });
          }
          return typeof window !== 'undefined' ? window[name] : undefined;
        },
        // Same as despia(command, watch).
        call(command, watch) {
          return despiaFunction(command, watch);
        }
      };

      function onAny(fn) {
        const off = hub.onAny(fn);
        const release = bridge.track('*', null);
        return function stop() {
          off();
          release();
        };
      }

      return {
        features,
        words: {
          legacy: Object.freeze(legacy),
          on: onAny,
          jobs: Object.freeze(jobs),
          bridge: Object.freeze(builtins),
          ready: () => bridge.ready()
        }
      };
    }

    module.exports = { createApi, SDK_WORDS };
  };

  // ---- src/bridge.js ----
  __modules['./bridge'] = function (module, exports, require) {
    // The page side of the JSON bridge. The app injects one object,
    // window.despiaBridge:
    //
    //   { v: 1, platform, call(feature, action, args?, opts?) -> Promise<Reply>, listen(fn) -> off }
    //
    // call() never rejects; it resolves with a reply envelope. listen() hands
    // over every event packet this document receives. This module is the only
    // place that touches that object.
    //
    // Detection happens once per document: the object must exist with v === 1,
    // and `bridge.hello` must answer ok. Anything else means this document uses
    // the legacy scheme calls only.

    const { DespiaError, ErrorCodes } = require('./errors');

    const DEFAULT_TIMEOUT_MS = 10000; // native's default for a request
    const GUARD_MS = 5000;            // extra wait before the SDK gives up on a lost reply

    function getWindow() {
      return typeof window !== 'undefined' ? window : undefined;
    }

    function isObject(value) {
      return value !== null && typeof value === 'object';
    }

    function readNative(win) {
      try {
        const native = win.despiaBridge;
        if (isObject(native) && native.v === 1 &&
            typeof native.call === 'function' && typeof native.listen === 'function') {
          return native;
        }
      } catch (e) {
        // a hostile getter: treat as absent
      }
      return null;
    }

    function isDespiaRuntime(win) {
      const ua = win.navigator && win.navigator.userAgent;
      return typeof ua === 'string' && ua.toLowerCase().indexOf('despia') !== -1;
    }

    // Turns a reply envelope into its value, or throws the DespiaError it carries.
    function unwrap(reply) {
      if (!isObject(reply) || typeof reply.ok !== 'boolean') {
        throw new DespiaError(ErrorCodes.INTERNAL, 'Malformed reply from the native bridge');
      }
      if (reply.ok) return reply.value;
      const err = isObject(reply.error) ? reply.error : {};
      throw new DespiaError(
        typeof err.code === 'string' && err.code ? err.code : ErrorCodes.INTERNAL,
        typeof err.message === 'string' ? err.message : 'Native call failed',
        typeof err.path === 'string' ? err.path : undefined
      );
    }

    function cleanHello(value) {
      if (!isObject(value) || !isObject(value.features)) return null;
      // Only the documented fields are handed on.
      const hello = {};
      ['v', 'platform', 'features', 'limits', 'contract', 'origin'].forEach((key) => {
        if (value[key] !== undefined) hello[key] = value[key];
      });
      return hello;
    }

    // One native call, guarded: gives up at timeoutMs + 5000 and honours an
    // AbortSignal by rejecting locally (native keeps running; its reply is dropped).
    // `onLate(reply)` hears a reply that arrives after the call already settled
    // (timeout or abort), so the caller can undo what that reply started.
    function guardedCall(native, feature, action, args, timeoutMs, signal, onLate) {
      return new Promise((resolve, reject) => {
        if (signal && signal.aborted) {
          reject(new DespiaError(ErrorCodes.ABORTED, feature + '.' + action + ' was aborted'));
          return;
        }
        let timer = null;
        let onAbort = null;
        let settled = false;
        function finish(fn, value) {
          if (settled) return;
          settled = true;
          if (timer !== null) clearTimeout(timer);
          if (signal && onAbort) signal.removeEventListener('abort', onAbort);
          fn(value);
        }
        const limit = (timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : timeoutMs) + GUARD_MS;
        timer = setTimeout(() => {
          timer = null;
          finish(reject, new DespiaError(ErrorCodes.TIMEOUT, feature + '.' + action + ': no reply in ' + limit + ' ms'));
        }, limit);
        if (timer && typeof timer.unref === 'function') timer.unref();
        if (signal) {
          onAbort = () => finish(reject, new DespiaError(ErrorCodes.ABORTED, feature + '.' + action + ' was aborted'));
          signal.addEventListener('abort', onAbort);
        }
        let pending;
        try {
          pending = timeoutMs === undefined
            ? native.call(feature, action, args)
            : native.call(feature, action, args, { timeoutMs });
        } catch (e) {
          finish(reject, new DespiaError(ErrorCodes.INTERNAL, 'Bridge call failed: ' + (e && e.message)));
          return;
        }
        Promise.resolve(pending).then(
          (reply) => {
            if (settled) {
              if (onLate) onLate(reply);
              return;
            }
            finish(resolve, reply);
          },
          (e) => finish(reject, new DespiaError(ErrorCodes.INTERNAL, 'Bridge call failed: ' + (e && e.message)))
        );
      });
    }

    function createBridge(hub) {
      let memo = null;
      let retried = false;
      const refs = new Map(); // subscription key -> listener count

      function probe(win) {
        const native = readNative(win);
        const inApp = !!native || isDespiaRuntime(win);
        const legacyOnly = { inApp, native, hello: null, refusal: null };
        if (!native) return Promise.resolve(legacyOnly);
        return guardedCall(native, 'bridge', 'hello', {}).then((reply) => {
          let hello = null;
          try {
            hello = cleanHello(unwrap(reply));
            if (!hello) legacyOnly.refusal = new DespiaError(ErrorCodes.INTERNAL, 'bridge.hello: malformed answer');
          } catch (e) {
            legacyOnly.refusal = e; // refused (for example forbidden_origin)
          }
          if (!hello) return legacyOnly;
          try {
            native.listen(hub.intake);
          } catch (e) {
            console.error('Despia bridge listen failed:', e);
          }
          return { inApp: true, native, hello, refusal: null };
        }, (e) => {
          legacyOnly.refusal = e;
          return legacyOnly;
        });
      }

      // Resolves with { inApp, native, hello }; hello is null for legacy-only
      // documents. Settled once per document.
      function detect() {
        const win = getWindow();
        if (!win) return Promise.resolve({ inApp: false, native: null, hello: null });
        if (!memo) memo = first(win);
        return memo;
      }

      // A hello that timed out is not an answer: the next call asks once more.
      function first(win) {
        return probe(win).then((state) => {
          if (!retried && state.refusal && state.refusal.code === ErrorCodes.TIMEOUT) {
            retried = true;
            memo = null;
          } else if (retried && state.hello) {
            // Listeners added before the bridge answered never reached the app.
            refs.forEach((count, key) => send('subscribe', subscription(key)));
          }
          return state;
        });
      }

      function subscription(key) {
        const parts = key.split('\u0000');
        return parts[1] ? { feature: parts[0], events: [parts[1]] } : { feature: parts[0] };
      }

      function ready() {
        return detect().then((state) => (state.hello ? { bridge: true, hello: state.hello } : { bridge: false }));
      }

      // One request over the bridge: resolves with the reply value.
      function request(state, feature, action, args, timeoutMs, signal, onLate) {
        return guardedCall(state.native, feature, action, args, timeoutMs, signal, onLate).then(unwrap);
      }

      // A built-in `bridge` action. After the app refused hello the document is
      // legacy-only, so the same refusal comes back without another native call.
      function builtin(action, args, signal) {
        return detect().then((state) => {
          if (state.native && !state.hello && state.refusal) {
            throw new DespiaError(state.refusal.code, state.refusal.message, state.refusal.path);
          }
          if (!state.native) {
            throw new DespiaError(
              state.inApp ? ErrorCodes.FEATURE_NOT_INSTALLED : ErrorCodes.NOT_IN_APP,
              'bridge.' + action + (state.inApp
                ? ': this app build has no JSON bridge'
                : ' is only available inside the Despia app')
            );
          }
          return request(state, 'bridge', action, args || {}, undefined, signal).then((value) => {
            if (action === 'hello') return cleanHello(value) || value;
            return value;
          });
        });
      }

      // Best effort: a failed (un)subscribe never surfaces.
      function send(action, args) {
        detect().then((state) => {
          if (state.hello) return guardedCall(state.native, 'bridge', action, args);
        }).then(null, () => {});
      }

      // Counts listeners per feature/event so native hears one subscribe when
      // the first listener arrives and one unsubscribe when the last one leaves.
      // `feature` may be '*'; `event` may be null for the whole feature.
      function track(feature, event) {
        const key = feature + '\u0000' + (event || '');
        const args = subscription(key);
        const count = (refs.get(key) || 0) + 1;
        refs.set(key, count);
        if (count === 1) send('subscribe', args);
        let released = false;
        return function release() {
          if (released) return;
          released = true;
          const left = refs.get(key) - 1;
          if (left > 0) {
            refs.set(key, left);
          } else {
            refs.delete(key);
            send('unsubscribe', args);
          }
        };
      }

      const MAX_SINCE_KEYS = 64;

      // Asks native to replay stored events: since is { <jobId>: seq }, or 'all'
      // for every job native still stores for the feature (resolved here, because
      // the app only understands a map of jobs).
      function replay(feature, event, since) {
        if (since !== 'all') {
          send('subscribe', { feature, events: [event], since });
          return;
        }
        detect().then((state) => {
          if (!state.hello) return null;
          return request(state, 'bridge', 'jobs', { feature });
        }).then((value) => {
          const ids = value && Array.isArray(value.jobs) ? value.jobs.map((j) => j && j.jobId).filter((id) => typeof id === 'string') : [];
          for (let i = 0; i < ids.length; i += MAX_SINCE_KEYS) {
            const map = {};
            ids.slice(i, i + MAX_SINCE_KEYS).forEach((id) => { map[id] = 0; });
            send('subscribe', { feature, events: [event], since: map });
          }
        }).then(null, () => {});
      }

      return { detect, ready, request, builtin, track, replay };
    }

    module.exports = { createBridge, unwrap, DEFAULT_TIMEOUT_MS, GUARD_MS };
  };

  // ---- src/builtin.js ----
  __modules['./builtin'] = function (module, exports, require) {
    // The built-in layer: the `despia` object the app injects into every page (convert SPEC section 17, 20). When it is there,
    // this package is a window onto it: a read of a member the built-in layer holds returns that member itself, so a call, an
    // event subscription or a DespiaError behaves exactly as on a page that never imported the package. This module never calls
    // native code and never reads a transport; it only hands back the injected object.

    // Members the package keeps for itself: its own words about where the page runs, the element helpers, the surface helper
    // and the pieces of the old form. Everything else the built-in layer holds is read from the built-in layer.
    const OWN = ['isNative', 'platform', 'ui', 'module', 'surface', 'LIMITS', 'legacy', 'jobs', 'bridge', 'ready'];

    function isObjectLike(value) {
      return value !== null && (typeof value === 'object' || typeof value === 'function');
    }

    // The built-in layer of this page, or undefined (a browser, an app without it, or window.despia is this package itself).
    function builtinLayer(getSelf) {
      if (typeof window === 'undefined') return undefined;
      let d;
      try { d = window.despia; } catch (e) { return undefined; }
      if (!isObjectLike(d) || d === getSelf()) return undefined;
      try {
        if (typeof d.version !== 'string' || typeof d.on !== 'function') return undefined;
      } catch (e) {
        return undefined;
      }
      return d;
    }

    function isOwn(prop) {
      return OWN.indexOf(prop) !== -1;
    }

    module.exports = { builtinLayer, isOwn, OWN };
  };

  // ---- src/errors.js ----
  __modules['./errors'] = function (module, exports, require) {
    // Error type for every rejection of the typed `despia.<feature>.<action>()`
    // API. Codes that native sends pass through unchanged; the codes below are
    // the ones the SDK itself produces.

    const ErrorCodes = Object.freeze({
      NOT_IN_APP: 'not_in_app',                       // plain browser: no Despia runtime at all
      ABORTED: 'aborted',                             // the caller's AbortSignal fired
      TIMEOUT: 'timeout',                             // no reply inside timeoutMs + 5000
      FEATURE_NOT_INSTALLED: 'feature_not_installed', // this app build has no bridge route for it
      BAD_ARGS: 'bad_args',                           // args were not a plain object
      UNSUPPORTED_PLATFORM: 'unsupported_platform',   // in the app, but this build has no such native member
      INTERNAL: 'internal'                            // malformed reply or transport fault
    });

    class DespiaError extends Error {
      constructor(code, message, path) {
        super(message || String(code));
        this.name = 'DespiaError';
        this.code = String(code);
        if (path !== undefined) this.path = path;
      }
    }

    module.exports = { DespiaError, ErrorCodes };
  };

  // ---- src/events.js ----
  __modules['./events'] = function (module, exports, require) {
    // In-page event hub. The bridge feeds it every packet the page receives;
    // the hub puts each job's packets in `seq` order, holds early packets for
    // jobs whose start reply has not been processed yet, and fans out to
    // broadcast listeners, feature listeners and job listeners.

    const REORDER_MS = 50;      // how long a live packet waits for a missing lower seq
    const MAX_EARLY = 1000;     // packets held for jobs not yet adopted
    const MAX_JOB_STATES = 512; // jobs whose ordering state is kept
    const MAX_SEEN = 256;       // jobs one listener remembers a replay mark for; past that the oldest mark is
                                // forgotten and a later replay of that job reaches the listener again

    function isObject(value) {
      return value !== null && typeof value === 'object';
    }

    function createEventHub() {
      const byKey = new Map();   // "feature\0event" -> Set of listener records
      const broadcast = new Set();
      const states = new Map();  // jobId -> { last, held, timer }
      const early = new Map();   // jobId -> packets that arrived before adopt()
      let earlyCount = 0;
      let starting = 0;

      function assertListener(fn) {
        if (typeof fn !== 'function') throw new TypeError('Despia: listener must be a function');
      }

      function subscribe(set, record, cleanup) {
        set.add(record);
        let active = true;
        return function off() {
          if (!active) return;
          active = false;
          set.delete(record);
          if (cleanup) cleanup();
        };
      }

      // opts: { jobId, since }. A listener that passes `since` also receives the
      // packets native replays from its durable log (replay: true).
      function on(feature, event, fn, opts) {
        assertListener(fn);
        if (typeof event !== 'string' || event === '') {
          throw new TypeError('Despia: event name must be a non-empty string');
        }
        opts = opts || {};
        const key = feature + '\u0000' + event;
        let set = byKey.get(key);
        if (!set) byKey.set(key, (set = new Set()));
        // `seen` is the highest seq this listener has been given per job, so a
        // packet that native replays more than once reaches it once.
        const record = { fn, jobId: opts.jobId, since: opts.since, seen: new Map() };
        if (typeof opts.since === 'number' && typeof opts.jobId === 'string') record.seen.set(opts.jobId, opts.since);
        return subscribe(set, record, () => {
          if (set.size === 0 && byKey.get(key) === set) byKey.delete(key);
        });
      }

      function onAny(fn) {
        assertListener(fn);
        return subscribe(broadcast, { fn });
      }

      function call(fn, arg) {
        try {
          fn(arg);
        } catch (e) {
          console.error('Despia event listener failed:', e);
        }
      }

      function admit(record, packet) {
        if (record.jobId !== undefined && packet.jobId !== record.jobId) return false;
        if (packet.replay) {
          if (record.since === undefined) return false;
          if (typeof record.since === 'number' && typeof packet.seq === 'number' && packet.seq <= record.since) {
            return false;
          }
        }
        if (record.since !== undefined && typeof packet.jobId === 'string' && typeof packet.seq === 'number') {
          const mark = record.seen.get(packet.jobId);
          if (mark !== undefined && packet.seq <= mark) return false;
          record.seen.delete(packet.jobId);
          record.seen.set(packet.jobId, packet.seq);
          if (record.seen.size > MAX_SEEN) record.seen.delete(record.seen.keys().next().value);
        }
        return true;
      }

      function dispatch(packet) {
        // Snapshots, so listeners may unsubscribe while being called.
        if (broadcast.size) Array.from(broadcast).forEach((record) => call(record.fn, packet));
        const set = byKey.get(packet.feature + '\u0000' + packet.event);
        if (set) {
          Array.from(set).forEach((record) => {
            if (admit(record, packet)) call(record.fn, packet.data);
          });
        }
      }

      function stateOf(jobId) {
        let state = states.get(jobId);
        if (state) {
          states.delete(jobId); // refresh recency
        } else {
          state = { last: undefined, held: new Map(), timer: null, adopted: false };
          if (states.size >= MAX_JOB_STATES) {
            const oldest = states.keys().next().value;
            const dropped = states.get(oldest);
            states.delete(oldest);
            if (dropped.timer) clearTimeout(dropped.timer);
            flushHeld(dropped); // never discard what was waiting for a gap
          }
        }
        states.set(jobId, state);
        return state;
      }

      function deliver(state, packet) {
        state.last = packet.seq;
        dispatch(packet);
      }

      function drain(state) {
        while (state.held.has(state.last + 1)) {
          const next = state.held.get(state.last + 1);
          state.held.delete(next.seq);
          deliver(state, next);
        }
        if (state.held.size === 0 && state.timer) {
          clearTimeout(state.timer);
          state.timer = null;
        }
      }

      function flushHeld(state) {
        state.timer = null;
        const packets = Array.from(state.held.values()).sort((a, b) => a.seq - b.seq);
        state.held.clear();
        packets.forEach((packet) => {
          if (packet.seq > state.last) deliver(state, packet);
        });
      }

      function sequence(jobId, packet) {
        // Replays come from the durable log already in order, and may skip
        // numbers by design (only the latest progress is kept).
        if (packet.replay || typeof packet.seq !== 'number') {
          dispatch(packet);
          return;
        }
        const state = stateOf(jobId);
        if (state.last !== undefined && packet.seq <= state.last) return; // already delivered
        if (state.last === undefined || packet.seq === state.last + 1) {
          deliver(state, packet);
          drain(state);
          return;
        }
        state.held.set(packet.seq, packet);
        if (!state.timer) {
          state.timer = setTimeout(() => flushHeld(state), REORDER_MS);
          if (state.timer && typeof state.timer.unref === 'function') state.timer.unref();
        }
      }

      function hold(jobId, packet) {
        if (earlyCount >= MAX_EARLY && packet.event !== 'done') return; // a terminal event is never dropped
        let list = early.get(jobId);
        if (!list) early.set(jobId, (list = []));
        list.push(packet);
        earlyCount++;
      }

      function release(jobId) {
        const list = early.get(jobId) || [];
        early.delete(jobId);
        earlyCount -= list.length;
        list.sort((a, b) => (a.seq || 0) - (b.seq || 0)).forEach((packet) => sequence(jobId, packet));
      }

      // Called with every packet native delivers.
      function intake(raw) {
        if (!isObject(raw) || typeof raw.feature !== 'string' || typeof raw.event !== 'string') return;
        const packet = isObject(raw.data) ? raw : Object.assign({}, raw, { data: {} });
        const jobId = typeof packet.jobId === 'string' ? packet.jobId : undefined;
        if (jobId === undefined) {
          dispatch(packet);
          return;
        }
        const state = states.get(jobId);
        if (starting > 0 && !(state && state.adopted)) {
          hold(jobId, packet);
          return;
        }
        sequence(jobId, packet);
      }

      // A job-start request is in flight: packets for jobs nobody owns yet are
      // held, because the reply that names the job may be processed after them.
      function beginStart() {
        starting++;
      }

      // The start reply named `jobId` and its listeners are attached.
      function adopt(jobId) {
        const state = stateOf(jobId);
        state.adopted = true;
        state.last = 0;
        release(jobId);
      }

      function endStart() {
        starting = Math.max(0, starting - 1);
        if (starting > 0) return;
        // Whatever nobody claimed is ordinary traffic: deliver it.
        Array.from(early.keys()).forEach(release);
      }

      // Number of registered listeners (broadcast and per event).
      function count() {
        let total = broadcast.size;
        byKey.forEach((set) => { total += set.size; });
        return total;
      }

      return { on, onAny, intake, beginStart, adopt, endStart, count };
    }

    module.exports = { createEventHub };
  };

  // ---- src/features.js ----
  __modules['./features'] = function (module, exports, require) {
    // Runtime feature table. Generated by scripts/generate-features.js from
    // bridge-catalog.json. Do not edit; see features.d.ts for the types.

    module.exports = {
      "haptics": {
        "actions": {
          "light": {
            "kind": "request",
            "legacy": {
              "scheme": "lighthaptic",
              "args": [],
              "answer": "none"
            }
          },
          "heavy": {
            "kind": "request",
            "legacy": {
              "scheme": "heavyhaptic",
              "args": [],
              "answer": "none"
            }
          },
          "success": {
            "kind": "request",
            "legacy": {
              "scheme": "successhaptic",
              "args": [],
              "answer": "none"
            }
          },
          "warning": {
            "kind": "request",
            "legacy": {
              "scheme": "warninghaptic",
              "args": [],
              "answer": "none"
            }
          },
          "error": {
            "kind": "request",
            "legacy": {
              "scheme": "errorhaptic",
              "args": [],
              "answer": "none"
            }
          }
        },
        "events": []
      },
      "vault": {
        "actions": {
          "set": {
            "kind": "request",
            "legacy": {
              "scheme": "setvault",
              "args": [
                {
                  "arg": "key",
                  "name": "key",
                  "encoding": "plain"
                },
                {
                  "arg": "value",
                  "name": "value",
                  "encoding": "plain"
                },
                {
                  "arg": "locked",
                  "name": "locked",
                  "encoding": "plain"
                }
              ],
              "answer": "none"
            }
          },
          "get": {
            "kind": "request",
            "legacy": {
              "scheme": "readvault",
              "args": [
                {
                  "arg": "key",
                  "name": "key",
                  "encoding": "plain"
                }
              ],
              "variable": "{key}",
              "answer": "variable"
            }
          }
        },
        "events": []
      },
      "device": {
        "actions": {
          "app_version": {
            "kind": "request",
            "alias": "appVersion",
            "legacy": {
              "scheme": "getappversion",
              "args": [],
              "variable": [
                "versionNumber",
                "bundleNumber"
              ],
              "answer": "variable"
            }
          },
          "uuid": {
            "kind": "request",
            "legacy": {
              "scheme": "get-uuid",
              "args": [],
              "variable": "uuid",
              "answer": "variable"
            }
          },
          "store_location": {
            "kind": "request",
            "alias": "storeLocation",
            "legacy": {
              "scheme": "getstorelocation",
              "args": [],
              "variable": "storeLocation",
              "answer": "variable"
            }
          }
        },
        "events": []
      },
      "revenuecat": {
        "actions": {
          "purchase": {
            "kind": "request",
            "legacy": {
              "scheme": "revenuecat",
              "host": "purchase",
              "args": [
                {
                  "arg": "externalId",
                  "name": "external_id",
                  "encoding": "plain"
                },
                {
                  "arg": "product",
                  "name": "product",
                  "encoding": "plain"
                }
              ],
              "answer": "none"
            }
          },
          "paywall": {
            "kind": "request",
            "legacy": {
              "scheme": "revenuecat",
              "host": "launchPaywall",
              "args": [
                {
                  "arg": "externalId",
                  "name": "external_id",
                  "encoding": "plain"
                },
                {
                  "arg": "offering",
                  "name": "offering",
                  "encoding": "plain"
                }
              ],
              "answer": "none"
            }
          },
          "history": {
            "kind": "request",
            "legacy": {
              "scheme": "getpurchasehistory",
              "args": [],
              "variable": "restoredData",
              "answer": "variable"
            }
          }
        },
        "events": [
          "purchase"
        ]
      },
      "gps": {
        "actions": {
          "start": {
            "kind": "request",
            "legacy": {
              "scheme": "location",
              "args": [
                {
                  "arg": "buffer",
                  "name": "buffer",
                  "encoding": "plain"
                },
                {
                  "arg": "movement",
                  "name": "movement",
                  "encoding": "plain"
                },
                {
                  "arg": "server",
                  "name": "server",
                  "encoding": "plain"
                }
              ],
              "answer": "none"
            }
          },
          "stop": {
            "kind": "request",
            "legacy": {
              "scheme": "stoplocation",
              "args": [],
              "variable": "locationSession",
              "answer": "variable"
            }
          }
        },
        "events": [
          "change"
        ]
      }
    };
  };

  // ---- src/jobs.js ----
  __modules['./jobs'] = function (module, exports, require) {
    // A Job is the handle for one long-running action. Native answers the start
    // request with { jobId }; everything after that arrives as events carrying
    // that jobId.

    const { DespiaError, ErrorCodes } = require('./errors');

    function checkSince(since) {
      if (since === 'all' || (Number.isInteger(since) && since >= 0)) return;
      throw new TypeError("Despia: since must be a non-negative integer or 'all'");
    }

    function errorFrom(done) {
      const err = done && done.error && typeof done.error === 'object' ? done.error : {};
      return new DespiaError(
        typeof err.code === 'string' && err.code ? err.code : ErrorCodes.INTERNAL,
        typeof err.message === 'string' ? err.message : 'Job failed',
        typeof err.path === 'string' ? err.path : undefined
      );
    }

    // The status of a terminal packet. A v1 handler sends none: ok means
    // success, a cancel or navigation error code names itself, anything else failed.
    function statusOf(done) {
      // `error` is reserved for failures, so it reads as one.
      if (done && typeof done.status === 'string' && done.status !== '') return done.status === 'error' ? 'failed' : done.status;
      if (done && done.ok === true) return 'success';
      const err = done && done.error && typeof done.error === 'object' ? done.error : {};
      return err.code === 'cancelled' || err.code === 'navigated' ? err.code : 'failed';
    }

    // The terminal packet with its status filled in.
    function withStatus(done) {
      if (done && typeof done.status === 'string' && done.status !== '' && done.status !== 'error') return done;
      return Object.assign({}, done, { status: statusOf(done) });
    }

    // What the job resolves with: { status, ...payload }, without the packet's
    // own bookkeeping.
    function outcomeOf(done) {
      const out = { status: statusOf(done) };
      Object.keys(done || {}).forEach((key) => {
        if (key !== 'jobId' && key !== 'ok' && key !== 'error' && key !== 'status') out[key] = done[key];
      });
      return out;
    }

    function createJob({ hub, bridge, feature, action, id, callbacks }) {
      let finished = null;
      const waiters = [];
      const own = []; // the listeners this job registered itself: its tracker and start callbacks

      // Tracks the terminal event. Replayed copies count too. Once the job has
      // ended nothing more can reach its own listeners, so they are removed (the
      // dispatch in progress still completes for the ones already due).
      own.push(hub.on(feature, 'done', (done) => {
        if (finished) return;
        finished = done;
        waiters.splice(0).forEach((settle) => settle(done));
        own.splice(0).forEach((off) => off());
      }, { jobId: id, since: 'all' }));

      function on(event, fn, opts) {
        if (typeof event !== 'string' || event === '') {
          throw new TypeError('Despia: event name must be a non-empty string');
        }
        if (typeof fn !== 'function') throw new TypeError('Despia: listener must be a function');
        opts = opts || {};
        let handler = fn;
        let name = event;
        if (event === 'error') {
          // Sugar: `error` is a `done` that did not succeed.
          name = 'done';
          handler = (done) => {
            if (statusOf(done) !== 'failed') return;
            const err = done && done.error && typeof done.error === 'object' ? done.error : {};
            fn(Object.assign({ code: ErrorCodes.INTERNAL, message: 'Job failed' }, err, { jobId: id }));
          };
        }
        if (event === 'done') handler = (done) => fn(withStatus(done));
        if (opts.since !== undefined) {
          checkSince(opts.since);
          bridge.replay(feature, name, { [id]: opts.since === 'all' ? 0 : opts.since });
        }
        return hub.on(feature, name, handler, { jobId: id, since: opts.since });
      }

      // `await job.result` and `await job.result()` both work: result is a
      // function that is also a thenable, and both share one promise.
      let settled = null;
      function outcome() {
        if (!settled) {
          settled = new Promise((resolve, reject) => {
            const settle = (done) => (statusOf(done) === 'failed' ? reject(errorFrom(done)) : resolve(outcomeOf(done)));
            if (finished) settle(finished);
            else waiters.push(settle);
          });
        }
        return settled;
      }
      const result = function result() { return outcome(); };
      result.then = (onOk, onErr) => outcome().then(onOk, onErr);
      result.catch = (onErr) => outcome().catch(onErr);
      result.finally = (onDone) => outcome().finally(onDone);

      function cancel() {
        return bridge.builtin('cancel', { jobId: id });
      }

      function ack(seq) {
        if (!Number.isInteger(seq) || seq < 0) {
          return Promise.reject(new DespiaError(ErrorCodes.BAD_ARGS, 'ack: seq must be a non-negative integer'));
        }
        return bridge.builtin('ack', { jobId: id, seq }).then(() => undefined);
      }

      const job = Object.freeze({ id, feature, action, on, result, cancel, ack });
      Object.keys(callbacks || {}).forEach((event) => own.push(on(event, callbacks[event])));
      return job;
    }

    module.exports = { createJob, checkSince };
  };

  // ---- src/legacy.js ----
  __modules['./legacy'] = function (module, exports, require) {
    // Legacy scheme bridge: `despia("scheme://...", ["var"])`.
    //
    // This file is the 1.0.28 implementation moved here unchanged. Do not edit
    // its behaviour: test/legacy.test.js runs it side by side with the original
    // release and requires identical output.

        // Command queue for sequential execution
        const commandQueue = [];
        let processing = false;
      
        // Process command queue with 1ms delay between commands
        function processQueue() {
          if (processing || commandQueue.length === 0) return;
          
          processing = true;
          const { command } = commandQueue.shift();
          
          try {
            // Use the setter pattern: window.despia = command
            window.despia = command;
          } catch (e) {
            console.error('Despia command failed:', e);
          }
          
          setTimeout(() => {
            processing = false;
            processQueue();
          }, 1);
        }
      
        // Add command to queue
        function queueCommand(command) {
          if (typeof window !== 'undefined') {
            commandQueue.push({ command });
            processQueue();
          }
        }

        // Generate a safe signature for change detection
        function safeSig(val) {
            if (val === undefined) return 'u';
            if (val === null) return 'n';
            const t = typeof val;
            if (t !== 'object') return `${t}:${String(val)}`;
            try { return `o:${JSON.stringify(val)}`; } catch { return 'o:[unserializable]'; }
        }
      
        // Simple variable observer with longer timeout, change detection, and guaranteed resolve
        function observeDespiaVariable(variableName, callback, timeout = 30000) {
            const startTime = Date.now();
            const initialRef = window[variableName];
            const initialSig = safeSig(initialRef);

            const ready = (val) => {
                if (val === undefined || val === "n/a") return false;
                if (Array.isArray(val) && val.length === 0) return false;
                if (val && typeof val === 'object' && !Array.isArray(val) && Object.keys(val).length === 0) return false;
                return true;
            };

            const changed = (val) => {
                // Special case: if value is null, always consider it changed (immediate signal)
                if (val === null) return true;
                
                if (val !== initialRef) return true;
                return safeSig(val) !== initialSig;
            };

            function checkVariable() {
                const val = window[variableName];

                if (ready(val) && changed(val)) {
                    // Fresh, non-empty value arrived → resolve with it
                    callback(val);
                    return;
                }

                if (Date.now() - startTime < timeout) {
                    setTimeout(checkVariable, 100);
                    return;
                }

                // Timeout: still resolve so promises don't hang
                console.error(`Despia timeout: ${variableName} was not set within ${timeout} ms`);
                callback(undefined);
            }

            checkVariable();
        }

        // VariableTracker class for complex multi-variable observation
        class VariableTracker {
            constructor(variables, onReady) {
                this.variables = variables;
                this.onReady = onReady;
                this.triggered = false;
                this.processing = false;
                
                // Create tracker element
                this.tracker = document.createElement('div');
                this.tracker.style.display = 'none';
                document.body.appendChild(this.tracker);
                
                // Setup observer with debounce
                let timeout;
                this.observer = new MutationObserver(() => {
                    clearTimeout(timeout);
                    timeout = setTimeout(() => this.check(), 100);
                });
                
                // Start observing and checking
                this.observer.observe(this.tracker, { attributes: true });
                this.check();
                this.interval = setInterval(() => this.check(), 1000);
            }

            check() {
                if (this.processing || this.triggered) return;
                this.processing = true;

                try {
                    const values = {};
                    const allSet = this.variables.every(name => {
                        const val = window[name];
                        // Check for undefined, "n/a" string, or null values
                        if (val === undefined || val === "n/a" || val === null) return false;
                        values[name] = val;
                        return true;
                    });

                    if (allSet && !this.triggered) {
                        this.triggered = true;
                        this.cleanup();
                        this.onReady(values);
                    }
                } catch (err) {
                    console.error("Error during check:", err);
                }
                
                this.processing = false;
            }

            cleanup() {
                this.observer.disconnect();
                clearInterval(this.interval);
                this.tracker.remove();
            }
        }

        // Observe variables - simple for single variable, tracker for multiple
        function observeVariables(variables, timeout) {
            if (!variables || variables.length === 0) {
                return Promise.resolve({});
            }

            // Pre-clear watched vars to avoid stale immediate resolves
            variables.forEach((name) => {
                try { delete window[name]; } catch (e) { window[name] = undefined; }
            });

            if (variables.length === 1) {
                // Simple single variable observation with 30-second timeout
                return new Promise((resolve) => {
                    observeDespiaVariable(variables[0], (value) => {
                        resolve({ [variables[0]]: value });
                    }, 30000);
                });
            } else {
                // Multiple variables - use VariableTracker (no timeout, expires after 5 minutes)
                return new Promise((resolve) => {
                    const tracker = new VariableTracker(variables, resolve);
                    // Auto-cleanup after 5 minutes if not triggered
                    setTimeout(() => {
                        if (!tracker.triggered) {
                            tracker.cleanup();
                            resolve({});
                        }
                    }, 300000); // 5 minutes
                });
            }
        }
      
        // Main despia function
        function despiaFunction(command, watch = []) {
          // Queue command execution
          queueCommand(command);
          
          // No variables to watch
          if (!watch || watch.length === 0) {
            return Promise.resolve();
          }
          
          // Watch for variables (timeout handled internally)
          return observeVariables(watch);
        }

    module.exports = { despiaFunction, observeDespiaVariable };
  };

  // ---- src/legacycall.js ----
  __modules['./legacycall'] = function (module, exports, require) {
    // Fallback for a document without the JSON bridge: the typed call becomes
    // the scheme URL the SDK has always sent, `despia(command, watch)`.
    //
    // Catalog mapping of one action:
    //   legacy: {
    //     scheme, host?, route?,              // scheme://host/route
    //     args: [{ arg, name, encoding }],    // query parameters, in order
    //     variable?,                          // window variable(s) the app answers in
    //     answer: 'none' | 'variable' | 'envelope'
    //   }
    // `variable` may be a name, a list of names, and may hold {argName} templates.

    const { DespiaError, ErrorCodes } = require('./errors');
    const { jsNameOK, APP_CHANNELS } = require('./names');

    function fillTemplate(template, args) {
      return template.replace(/\{([^}]+)\}/g, (_, name) => String(args[name]));
    }

    function buildCommand(legacy, args) {
      let command = legacy.scheme + '://' + (legacy.host || '') + (legacy.route ? '/' + legacy.route : '');
      const parts = [];
      (legacy.args || []).forEach((entry) => {
        const value = args[entry.arg];
        if (value === undefined || value === null) return;
        const text = entry.encoding === 'json' ? JSON.stringify(value) : String(value);
        parts.push(entry.name + '=' + encodeURIComponent(text));
      });
      if (parts.length) command += '?' + parts.join('&');
      return command;
    }

    // The window variables to watch, with names filled in from args.
    //
    // A name filled from an argument (a vault key) is the page's data, not a name
    // the SDK binds: it is watched exactly as despia(command, [key]) watches it,
    // whatever it is called and whatever the page holds there. The exceptions are
    // the APP_CHANNELS names, refused before anything is sent. The other name rules
    // apply only to the names the SDK itself writes into the catalog.
    function watchList(feature, action, legacy, args) {
      return [].concat(legacy.variable || []).map((template) => {
        const name = fillTemplate(template, args);
        const used = (template.match(/\{[^}]+\}/g) || []).map((part) => part.slice(1, -1));
        const refuse = (why, path) => new DespiaError(ErrorCodes.BAD_ARGS, feature + '.' + action + ': ' + why, path);
        if (!used.length) {
          if (!jsNameOK(name)) throw refuse('"' + name + '" cannot be used as a window variable name');
          return name;
        }
        used.forEach((arg) => {
          if (typeof args[arg] !== 'string' || args[arg] === '') throw refuse(arg + ' must be a non-empty string', 'args.' + arg);
        });
        if (APP_CHANNELS.includes(name)) {
          throw refuse('"' + name + '" belongs to the app and cannot be read back on this page; use another ' + used[0], 'args.' + used[0]);
        }
        return name;
      });
    }

    // The app's answer envelope: { ok: true, data } on success; on failure
    // { ok: false, error: '<message>', code: '<code>' }. An object-shaped
    // `error: { code, message }` is accepted too.
    function unwrapEnvelope(value) {
      if (value === null || typeof value !== 'object' || typeof value.ok !== 'boolean') return value;
      if (value.ok) return value.data;
      const err = value.error;
      const detail = err !== null && typeof err === 'object' ? err : {};
      const code = typeof value.code === 'string' && value.code ? value.code
        : typeof detail.code === 'string' && detail.code ? detail.code : ErrorCodes.INTERNAL;
      const message = typeof err === 'string' && err ? err
        : typeof detail.message === 'string' && detail.message ? detail.message : 'Native call failed';
      throw new DespiaError(code, message);
    }

    function legacyCall(despiaFunction, feature, action, legacy, args) {
      const watch = legacy.answer === 'none' ? [] : watchList(feature, action, legacy, args);
      const command = buildCommand(legacy, args);
      if (watch.length === 0) return despiaFunction(command).then(() => undefined);

      let waiting;
      try {
        waiting = despiaFunction(command, watch);
      } catch (e) {
        // As despia(command, watch): the command is sent, then a variable the page cannot clear or write fails.
        throw new DespiaError(ErrorCodes.BAD_ARGS, feature + '.' + action + ': cannot wait for ' + watch.join(', ') + ': ' + (e && e.message));
      }
      return waiting.then((values) => {
        values = values || {};
        const missing = watch.filter((name) => values[name] === undefined);
        if (missing.length) {
          throw new DespiaError(
            ErrorCodes.TIMEOUT,
            feature + '.' + action + ': no reply in ' + missing.join(', ')
          );
        }
        const value = Array.isArray(legacy.variable) ? values : values[watch[0]];
        return legacy.answer === 'envelope' ? unwrapEnvelope(value) : value;
      });
    }

    module.exports = { legacyCall, buildCommand };
  };

  // ---- src/names.js ----
  __modules['./names'] = function (module, exports, require) {
    // Window variable names the SDK itself binds or reads out: the ones written in
    // the bridge catalog and the ones passed to despia.legacy.variable. The legacy
    // channel deletes a variable before it waits for the app to write it, so these
    // may not be a browser global or one the runtime uses.
    //
    // A name filled from an argument (a vault key) is not checked against these:
    // it is the page's data and is handled as despia(command, [key]) handles it,
    // apart from APP_CHANNELS below.

    // The command channel and the app's two objects beside it. Clearing one of these
    // cuts the page off from the app, so no argument may name them.
    const APP_CHANNELS = ['despia', '_despia', 'virtual'];

    // The app's own objects. The SDK never binds a name of its own to one, including ones added later.
    const RESERVED_PREFIX = /^(?:Despia|despia|Android)/;

    const RESERVED = [
      // the runtime's own
      'despia', '_despia', 'despiaBridge',
      // object model
      '__proto__', 'constructor', 'prototype', 'Object', 'Function', 'Array', 'String', 'Number', 'Boolean',
      'Symbol', 'BigInt', 'Promise', 'Proxy', 'Reflect', 'JSON', 'Math', 'Date', 'RegExp', 'Error', 'Map',
      'Set', 'WeakMap', 'WeakSet', 'eval', 'globalThis', 'undefined', 'NaN', 'Infinity',
      // window and its relatives
      'window', 'self', 'top', 'parent', 'frames', 'opener', 'closed', 'length', 'name', 'status', 'origin',
      'document', 'location', 'history', 'navigator', 'screen', 'external', 'event', 'visualViewport',
      // network, storage, timers, workers
      'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker', 'SharedWorker', 'Request', 'Response',
      'Headers', 'URL', 'Blob', 'File', 'FormData', 'localStorage', 'sessionStorage', 'indexedDB', 'caches',
      'cookieStore', 'crypto', 'performance', 'console', 'setTimeout', 'setInterval', 'clearTimeout',
      'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'postMessage', 'addEventListener',
      'removeEventListener', 'dispatchEvent', 'alert', 'confirm', 'prompt', 'open', 'close', 'atob', 'btoa',
      'queueMicrotask', 'structuredClone', 'WebAssembly', 'webkit', 'chrome',
      // other objects the apps put on the page, which the prefix rule does not cover
      'virtual', 'nativeext', 'blob',
      // handler slots the apps' lists name (others are caught by the value check at call time)
      'onerror', 'onmessage', 'onload', 'onunload', 'onbeforeunload', 'onpopstate', 'onhashchange',
      // Object.prototype members: replacing one changes every object on the page
      'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString',
      'toJSON', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__'
    ];

    // A name the SDK reads out for the page, through despia.legacy.variable.
    function exposedNameOK(name) {
      return typeof name === 'string' &&
        /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/.test(name) &&
        name.indexOf('__') !== 0 &&
        RESERVED.indexOf(name) === -1;
    }

    // A name the SDK itself binds: one written into the feature catalog.
    function jsNameOK(name) {
      return exposedNameOK(name) && !RESERVED_PREFIX.test(name);
    }

    module.exports = { jsNameOK, exposedNameOK, RESERVED, APP_CHANNELS };
  };

  // ---- src/native.js ----
  __modules['./native'] = function (module, exports, require) {
    // The members that belong to the native object the app merges into window.despia (the slot shim's
    // despia.ui, the V3 helpers' own members), and the package's own words about where the page runs:
    //
    //   despia.isNative, despia.platform   read the page, correct at first render, no wait
    //   despia.ui                          the native despia.ui, plus supports(tag) and capabilities() that also answer in a browser
    //   despia.module.<pkg>.<component>.<method>({ ref, ...args })   the full package path of an element method (spec 8.4)
    //
    // A read of any other member of the package export falls to the native object first, then to window[name].

    const { DespiaError, ErrorCodes } = require('./errors');

    const DESPIA_UA = /despia/i;

    function win() {
      return typeof window !== 'undefined' ? window : undefined;
    }

    function isObjectLike(value) {
      return value !== null && (typeof value === 'object' || typeof value === 'function');
    }

    function createNative(getSelf) {
      // The merged native object: window.despia when it is not this package itself.
      function nativeObject() {
        const w = win();
        if (!w) return undefined;
        let d;
        try { d = w.despia; } catch (e) { return undefined; }
        if (!isObjectLike(d) || d === getSelf()) return undefined;
        return d;
      }

      // despia.ui: the object the shim keeps at window.__despiaSlotsApi, or the member of the merged object.
      function nativeUi() {
        const w = win();
        if (!w) return undefined;
        const api = w.__despiaSlotsApi;
        if (isObjectLike(api)) return api;
        const d = nativeObject();
        return d && isObjectLike(d.ui) ? d.ui : undefined;
      }

      function htmlElement() {
        const w = win();
        const doc = w && w.document;
        return doc && doc.documentElement ? doc.documentElement : undefined;
      }

      function userAgent() {
        const w = win();
        const nav = w && w.navigator;
        return nav && typeof nav.userAgent === 'string' ? nav.userAgent : '';
      }

      function attributeOf(el, name) {
        try { return el && typeof el.getAttribute === 'function' ? el.getAttribute(name) : null; } catch (e) { return null; }
      }

      function nativePlatformAttribute() {
        const value = attributeOf(htmlElement(), 'data-despia');
        return value === 'ios' || value === 'android' ? value : null;
      }

      function isNative() {
        if (nativePlatformAttribute()) return true;
        const el = htmlElement();
        if (el && el.classList && typeof el.classList.contains === 'function' && el.classList.contains('despia-native')) return true;
        return DESPIA_UA.test(userAgent());
      }

      function platform() {
        const attr = nativePlatformAttribute();
        if (attr) return attr;
        if (!DESPIA_UA.test(userAgent())) return 'web';
        return /android/i.test(userAgent()) ? 'android' : 'ios';
      }

      // In a browser the package marks the page `despia-web` (the app's shim sets `despia-native` itself, before first paint).
      function markWeb() {
        const el = htmlElement();
        if (!el || !el.classList || typeof el.classList.add !== 'function' || isNative()) return;
        try { el.classList.add('despia-web'); } catch (e) { /* a frozen or foreign element: leave it */ }
      }

      function capabilityNames(value) {
        if (Array.isArray(value)) return value.filter((x) => typeof x === 'string');
        if (isObjectLike(value)) {
          if (Array.isArray(value.components)) return value.components.filter((x) => typeof x === 'string');
          if (isObjectLike(value.components)) return Object.keys(value.components);
          return Object.keys(value);
        }
        return [];
      }

      // supports(tag): this build includes the component and this OS can mount it. False in a browser.
      function supports(tag) {
        if (typeof tag !== 'string' || tag === '' || !isNative()) return false;
        const ui = nativeUi();
        if (!ui) return false;
        try {
          if (typeof ui.supports === 'function') return ui.supports(tag) === true;
          if (typeof ui.capabilities === 'function') return capabilityNames(ui.capabilities()).indexOf(tag) !== -1;
        } catch (e) { /* a native fault is "no" */ }
        return false;
      }

      function capabilities() {
        const ui = nativeUi();
        if (ui && typeof ui.capabilities === 'function') {
          try { return ui.capabilities(); } catch (e) { return []; }
        }
        return [];
      }

      const uiFacade = new Proxy(Object.create(null), {
        get(_, prop) {
          if (prop === 'supports') return supports;
          if (prop === 'capabilities') return capabilities;
          if (typeof prop === 'symbol') return undefined;
          const ui = nativeUi();
          if (!ui || !(prop in ui)) return undefined;
          const value = ui[prop];
          return typeof value === 'function' ? value.bind(ui) : value;
        },
        has(_, prop) {
          if (prop === 'supports' || prop === 'capabilities') return true;
          const ui = nativeUi();
          return !!ui && typeof prop === 'string' && prop in ui;
        },
        set(_, prop, value) {
          const ui = nativeUi();
          if (!ui || typeof prop !== 'string') return false;
          ui[prop] = value;
          return true;
        }
      });

      function reject(code, message) {
        return Promise.reject(new DespiaError(code, message));
      }

      // despia.module.maps.view.camera({ ref: 'stops', zoom: 15 }): the segments before the last name the component
      // ("maps.view", or "ui.picker.date"), the last is the method. It goes through the native ui.call typed action.
      function callMethod(segments, args) {
        const where = 'despia.module.' + segments.join('.');
        if (segments.length < 3) return reject(ErrorCodes.BAD_ARGS, where + ': the path is <package>.<component>.<method>');
        const opts = args === undefined || args === null ? {} : args;
        if (Object.prototype.toString.call(opts) !== '[object Object]') return reject(ErrorCodes.BAD_ARGS, where + ': args must be a plain object');
        const key = opts.ref !== undefined ? 'ref' : 'id';
        const target = opts[key];
        if (typeof target !== 'string' || target === '') return reject(ErrorCodes.BAD_ARGS, where + ': ref or id is required');
        if (!isNative()) return reject(ErrorCodes.UNSUPPORTED_PLATFORM, where + ' needs the Despia app: in a browser the element has no native side');
        const ui = nativeUi();
        if (!ui || typeof ui.call !== 'function') return reject(ErrorCodes.UNSUPPORTED_PLATFORM, where + ' is not available in this app build');
        const rest = {};
        Object.keys(opts).forEach((name) => { if (name !== 'ref' && name !== 'id') rest[name] = opts[name]; });
        const message = { method: segments[segments.length - 1], args: rest };
        message[key] = target;
        try {
          return Promise.resolve(ui.call(message));
        } catch (err) {
          return Promise.reject(err);
        }
      }

      function pathProxy(segments) {
        return new Proxy(function () {}, {
          get(_, prop) {
            if (typeof prop === 'symbol' || prop === 'then') return undefined;
            return pathProxy(segments.concat(prop));
          },
          apply(_, __, args) {
            return callMethod(segments, args[0]);
          }
        });
      }

      const moduleRoot = new Proxy(Object.create(null), {
        get(_, prop) {
          if (typeof prop === 'symbol' || prop === 'then') return undefined;
          return pathProxy([prop]);
        }
      });

      return { nativeObject, isNative, platform, ui: uiFacade, module: moduleRoot, markWeb };
    }

    module.exports = { createNative };
  };

  // ---- src/surface.js ----
  __modules['./surface'] = function (module, exports, require) {
    const { mirrorStyles } = require('./surfacestyles');

    // Portal surfaces: despia.surface.open(options) -> Promise<DespiaSurface>.
    // A surface is a same-origin blank child window that the app shows in a native host. The page keeps all
    // state and draws into surface.document. The app provides only the message channel used here:
    //   iOS:     window.webkit.messageHandlers.despiaSurface (postMessage returns a Promise)
    //   Android: window.__despiaSurfaceNative (JSON strings, replies matched by `call`)
    // Without either channel, open rejects with code "unsupported".
    const SURFACE_CODES = ['bad_options', 'unsupported', 'forbidden_frame', 'forbidden_origin', 'claim_failed', 'limit_reached'];

    function surfaceError(code, cause) {
        const known = SURFACE_CODES.indexOf(code) >= 0 ? code : 'claim_failed';
        const error = new Error('despia.surface: ' + known);
        error.code = known;
        if (cause) error.cause = cause;
        return error;
    }

    function badSurfaceOptions(o) {
        if (!o || typeof o !== 'object') return true;
        if (o.host !== 'sheet' && o.host !== 'drawer' && o.host !== 'slot') return true;
        if (o.host === 'slot' && !o.target) return true;
        // An unknown value is refused whatever the host; a known one the host does not use is passed on and ignored by the app.
        if (o.detent !== undefined && o.detent !== 'half' && o.detent !== 'full') return true;
        if (o.edge !== undefined && o.edge !== 'start' && o.edge !== 'end') return true;
        if (o.styles !== undefined && typeof o.styles !== 'boolean') return true;
        return o.layer !== undefined && !(Number.isInteger(o.layer) && o.layer >= 0);
    }

    // The slot id of a mounted despia element: despia-ui-slot (it wins over its data- alias), and despia-ui-state
    // "mounted" while the native view is there. Empty or null for anything else.
    function slotOf(el) {
        if (!el || el.nodeType !== 1 || typeof el.getAttribute !== 'function' || el.isConnected === false) return null;
        if (el.getAttribute('despia-ui-state') !== 'mounted') return null;
        let id = el.getAttribute('despia-ui-slot');
        if (id === null) id = el.getAttribute('data-despia-ui-slot');
        return id;
    }

    function surfaceChannel(w) {
        const ios = w.webkit && w.webkit.messageHandlers && w.webkit.messageHandlers.despiaSurface;
        const android = w.__despiaSurfaceNative;
        const calls = {};
        let next = 0;
        if (!ios && android) {
            android.onmessage = (event) => {
                const reply = JSON.parse(event.data);
                const call = calls[reply.call];
                if (!call) return;
                delete calls[reply.call];
                if (reply.ok) call.resolve({});
                else call.reject(surfaceError(reply.code));
            };
        }
        function send(action, args) {
            const message = Object.assign({ action: action }, args);
            if (ios) return ios.postMessage(message).catch((e) => { throw surfaceError(e && e.message, e); });
            return new Promise((resolve, reject) => {
                message.call = String(++next);
                calls[message.call] = { resolve: resolve, reject: reject };
                android.postMessage(JSON.stringify(message));
            });
        }
        return {
            platform: ios ? 'ios' : android ? 'android' : 'web',
            page: w.document ? w : null,
            send: send,
            openWindow: (url, target) => w.open(url, target),
            // Whether a window opened now would carry a tap; undefined where the engine cannot tell.
            userActivation: () => {
                const activation = w.navigator && w.navigator.userActivation;
                return activation ? !!activation.isActive : undefined;
            },
            random: () => Array.from(w.crypto.getRandomValues(new Uint8Array(16)),
                (b) => (256 + b).toString(16).slice(1)).join(''),
            whenClosed: (id) => send('surface.watch', { id: id })
        };
    }

    function makeSurface(env, id, host, win, styles) {
        const surface = new EventTarget();
        let closed = false;
        // The page's styles follow it into the surface unless the page opts out with styles: false (HP9).
        let stopStyles = () => {};
        if (styles !== false && env.page) {
            try { stopStyles = mirrorStyles(env.page, win); } catch (e) { /* a surface without the page's styles still works */ }
        }
        function gone(tellNative) {
            if (closed) return;
            closed = true;
            stopStyles();
            if (tellNative) env.send('surface.close', { id: id }).catch(() => {});
            try { win.close(); } catch (e) { /* the window is already gone */ }
            surface.dispatchEvent(new Event('close'));
        }
        Object.defineProperties(surface, {
            id: { value: id, enumerable: true },
            host: { value: host, enumerable: true },
            window: { value: win, enumerable: true },
            document: { value: win.document, enumerable: true },
            close: { value: () => gone(true) }
        });
        env.whenClosed(id).then(() => gone(false), () => {});
        return surface;
    }

    async function openOneSurface(env, options) {
        // Read when this open's turn comes: the element may have been released while it waited in the queue.
        const slot = options.host === 'slot' ? slotOf(options.target) : null;
        if (options.host === 'slot' && !slot) throw surfaceError('bad_options');
        const id = env.random();
        const token = env.random();
        const args = { id: id, token: token, host: options.host };
        if (options.detent !== undefined) args.detent = options.detent;
        if (options.edge !== undefined) args.edge = options.edge;
        if (slot) args.slot = slot;
        if (options.layer !== undefined) args.layer = options.layer;
        // Android: the app only learns whether a window carries a tap, so it is told what this open will carry.
        // Left out where the engine has no navigator.userActivation: the app then takes the next window.
        const tap = env.platform === 'android' ? env.userActivation() : undefined;
        if (typeof tap === 'boolean') args.gesture = tap;
        try {
            await env.send('surface.expect', args);
        } catch (e) {
            throw surfaceError(e && e.code, e); // nothing is armed: window.open is never called
        }
        let win = null;
        try {
            // Nothing may be awaited between the reply above and this call. On iOS the app has already opened the
            // window and this finds it by name; on Android this call opens it.
            win = env.openWindow('', env.platform === 'ios' ? 'despia-surface-' + id : '_blank');
            if (!win) throw surfaceError('claim_failed');
            win.document.documentElement.dataset.despiaSurface = token;
            await env.send('surface.confirm', { id: id });
        } catch (e) {
            try { if (win) win.close(); } catch (ignored) { /* refused windows may already be closed */ }
            env.send('surface.close', { id: id }).catch(() => {}); // disarm
            if (env.platform === 'android' && surfaceError(e && e.code).code === 'claim_failed') {
                console.warn('despia.surface: claim failed. On Android a window.open from another script or frame that runs ' +
                    'between surface.open and its own window takes the claim; that window is destroyed, never shown.');
            }
            throw surfaceError(e && e.code, e);
        }
        return makeSurface(env, id, options.host, win, options.styles);
    }

    // The channel is looked up at the first open, so importing the package touches nothing (server rendering).
    let surfaceEnv = null;
    let surfaceQueue = Promise.resolve(); // at most one open is pending at a time

    function open(options) {
        if (badSurfaceOptions(options)) return Promise.reject(surfaceError('bad_options'));
        if (!surfaceEnv) {
            const env = surfaceChannel(typeof window !== 'undefined' ? window : {});
            if (env.platform === 'web') return Promise.reject(surfaceError('unsupported'));
            surfaceEnv = env; // one reply listener per page
        }
        const env = surfaceEnv;
        const run = surfaceQueue.then(() => openOneSurface(env, options));
        surfaceQueue = run.catch(() => {}); // a failure does not block the queue
        return run;
    }

    const surfaceApi = { open: open };

    // Up to 1.1, despia.surface read window.surface. A page that has that variable keeps reading it (deprecated).
    const noticed = {};

    function notice(kind, text) {
        if (noticed[kind]) return;
        noticed[kind] = true;
        console.warn('despia-native: ' + text);
    }

    // Adds a hidden `open` to the page's value, so the same object serves the old read and despia.surface.open.
    function carryOpen(value) {
        try {
            if ('open' in value) return value.open === open;
            Object.defineProperty(value, 'open', { value: open, writable: true, configurable: true });
            return true;
        } catch (e) {
            return false; // a primitive or null, a value that takes no new property, or another origin's window
        }
    }

    function readSurface() {
        if (typeof window === 'undefined' || !('surface' in window)) return surfaceApi;
        const value = window.surface;
        if (value === undefined || value === surfaceApi) return surfaceApi;
        if (carryOpen(value)) {
            notice('alias', 'reading window.surface through despia.surface is deprecated; ' +
                "use window.surface or despia.legacy.variable('surface').");
        } else {
            notice('collision', 'despia.surface still reads window.surface (deprecated), so despia.surface.open ' +
                'is not available on this page. Rename window.surface to use it.');
        }
        return value;
    }

    module.exports = { readSurface };
  };

  // ---- src/surfacestyles.js ----
  __modules['./surfacestyles'] = function (module, exports, require) {
    // Style mirroring for portal surfaces (HP9). A surface document starts empty; this keeps the page's styling
    // in it, in order and in sync:
    //   - every <style> and stylesheet <link> of the page, wherever it sits, including ones added later, with the
    //     same rel, title, media and disabled state (an alternate or disabled sheet stays off in the surface);
    //   - rules inserted through the CSSOM (insertRule, deleteRule, replace, replaceSync), which is how
    //     CSS-in-JS libraries (emotion, styled-components, goober) write in production and which leaves no DOM trace;
    //   - document.adoptedStyleSheets (Lit, constructable sheets), including sheets adopted or dropped on their own;
    //   - the attributes of <html> (Tailwind's `class="dark"`, `data-theme`, CSS variables in `style`, `dir`, `lang`).
    //     Attributes the surface sets on its own <html>, and its data-despia-surface marker, are never touched.
    // Mirrored nodes carry data-despia-mirror and sit at the start of the surface <head>, before anything the page
    // adds there itself, so a surface's own styles win over the page's at equal specificity.
    // Changes are batched into one sync per microtask, so they show before the next frame. A push onto
    // document.adoptedStyleSheets, which no hook can see, is picked up at the next animation frame.

    const MIRROR_ATTR = 'data-despia-mirror';
    const KEEP_HTML_ATTRS = ['data-despia-surface']; // the surface's own marker is never overwritten or removed

    function sheetText(sheet, fallback) {
        try {
            const rules = sheet && sheet.cssRules;
            if (!rules) return fallback;
            let text = '';
            for (let i = 0; i < rules.length; i++) text += rules[i].cssText + '\n';
            return text;
        } catch (e) {
            return fallback; // a cross-origin sheet: its rules are not readable, so its source text is used
        }
    }

    function isStyleNode(node) {
        if (!node || node.nodeType !== 1) return false;
        const name = node.localName;
        if (name === 'style') {
            const type = (node.getAttribute('type') || '').trim().toLowerCase();
            return type === '' || type === 'text/css'; // a <style type="text/x-template"> is not CSS
        }
        return name === 'link' && /(^|\s)stylesheet(\s|$)/i.test(node.getAttribute('rel') || '');
    }

    // One page-wide hook on the CSSOM and on document.adoptedStyleSheets, shared by every mirror of that window.
    // Each wrapper calls through to whatever was there before it, so a page that wraps these methods itself, before
    // or after, keeps its wrapper. When the last mirror stops, a wrapper is put back only if it is still the one
    // installed; otherwise it stays as a pass-through with no listeners.
    const pageHooks = new WeakMap(); // window -> { listeners: Set, restore() }

    function hookPage(win, listener) {
        let hook = pageHooks.get(win);
        if (!hook) {
            const listeners = new Set();
            const notify = () => listeners.forEach((fn) => fn());
            const undo = [];
            const proto = win.CSSStyleSheet && win.CSSStyleSheet.prototype;
            if (proto) {
                ['insertRule', 'deleteRule', 'replace', 'replaceSync', 'addRule', 'removeRule'].forEach((name) => {
                    const original = proto[name];
                    if (typeof original !== 'function') return;
                    const wrapper = function () {
                        const result = original.apply(this, arguments);
                        notify();
                        if (result && typeof result.then === 'function') result.then(notify, () => {});
                        return result;
                    };
                    proto[name] = wrapper;
                    undo.push(() => { if (proto[name] === wrapper) proto[name] = original; });
                });
            }
            const docProto = win.Document && win.Document.prototype;
            const desc = docProto && Object.getOwnPropertyDescriptor(docProto, 'adoptedStyleSheets');
            if (desc && desc.set && desc.configurable) {
                const set = function (value) { desc.set.call(this, value); notify(); };
                Object.defineProperty(docProto, 'adoptedStyleSheets', Object.assign({}, desc, { set: set }));
                undo.push(() => {
                    const now = Object.getOwnPropertyDescriptor(docProto, 'adoptedStyleSheets');
                    if (now && now.set === set) Object.defineProperty(docProto, 'adoptedStyleSheets', desc);
                });
            }
            // sheet.disabled = true switches a sheet off with no DOM change.
            const sheetProto = win.StyleSheet && win.StyleSheet.prototype;
            const dis = sheetProto && Object.getOwnPropertyDescriptor(sheetProto, 'disabled');
            if (dis && dis.set && dis.configurable) {
                const setDisabled = function (value) { dis.set.call(this, value); notify(); };
                Object.defineProperty(sheetProto, 'disabled', Object.assign({}, dis, { set: setDisabled }));
                undo.push(() => {
                    const now = Object.getOwnPropertyDescriptor(sheetProto, 'disabled');
                    if (now && now.set === setDisabled) Object.defineProperty(sheetProto, 'disabled', dis);
                });
            }
            hook = { listeners: listeners, restore: () => undo.forEach((fn) => fn()) };
            pageHooks.set(win, hook);
        }
        hook.listeners.add(listener);
        return () => {
            hook.listeners.delete(listener);
            if (hook.listeners.size === 0) {
                hook.restore();
                pageHooks.delete(win);
            }
        };
    }

    function mirrorStyles(srcWin, dstWin) {
        const src = srcWin.document;
        const dst = dstWin.document;
        const clones = new Map();      // page node -> mirrored node
        let adopted = [];              // [page sheet, text, surface sheet]
        const mine = new Set();        // surface sheets this mirror made
        const setAttrs = new Set();    // <html> attribute names this mirror set on the surface
        let scheduled = false;
        let stopped = false;
        let frame = 0;

        function sameLink(clone, node) {
            return clone && clone.localName === 'link' &&
                clone.getAttribute('href') === node.href &&
                clone.getAttribute('rel') === node.getAttribute('rel') &&
                clone.getAttribute('media') === node.getAttribute('media') &&
                clone.getAttribute('title') === node.getAttribute('title');
        }

        function cloneFor(node) {
            let clone = clones.get(node);
            if (node.localName === 'link') {
                if (!sameLink(clone, node)) {
                    clone = dst.createElement('link');
                    clone.setAttribute('rel', node.getAttribute('rel'));
                    ['media', 'title', 'crossorigin', 'referrerpolicy'].forEach((name) => {
                        if (node.hasAttribute(name)) clone.setAttribute(name, node.getAttribute(name));
                    });
                    clone.setAttribute('href', node.href); // absolute, so it resolves the same in the surface
                    clone.addEventListener('load', schedule); // its sheet exists only once loaded
                }
                if (clone.disabled !== node.disabled) clone.disabled = node.disabled;
            } else {
                const text = sheetText(node.sheet, node.textContent);
                if (!clone || clone.localName !== 'style') {
                    clone = dst.createElement('style');
                    if (node.nonce) clone.nonce = node.nonce; // a page under a nonce CSP keeps its styles
                }
                if (clone.textContent !== text) clone.textContent = text;
                ['media', 'title'].forEach((name) => {
                    const v = node.getAttribute(name);
                    if (v === null) { if (clone.hasAttribute(name)) clone.removeAttribute(name); }
                    else if (clone.getAttribute(name) !== v) clone.setAttribute(name, v);
                });
            }
            clone.setAttribute(MIRROR_ATTR, '');
            clones.set(node, clone);
            return clone;
        }

        function syncHtmlAttributes() {
            const from = src.documentElement;
            const to = dst.documentElement;
            if (!from || !to) return;
            setAttrs.forEach((name) => {
                if (!from.hasAttribute(name)) { to.removeAttribute(name); setAttrs.delete(name); }
            });
            for (let i = 0; i < from.attributes.length; i++) {
                const a = from.attributes[i];
                if (KEEP_HTML_ATTRS.indexOf(a.name) >= 0) continue;
                if (!setAttrs.has(a.name) && to.hasAttribute(a.name)) continue; // the surface's own value wins
                if (to.getAttribute(a.name) !== a.value) to.setAttribute(a.name, a.value);
                setAttrs.add(a.name);
            }
        }

        function syncAdopted() {
            let pageSheets;
            try { pageSheets = src.adoptedStyleSheets; } catch (e) { return; }
            if (!pageSheets || !('adoptedStyleSheets' in dst) || !dstWin.CSSStyleSheet) return;
            const next = [];
            let changed = pageSheets.length !== adopted.length;
            for (let i = 0; i < pageSheets.length; i++) {
                const sheet = pageSheets[i];
                const text = sheetText(sheet, '');
                const old = adopted.find((entry) => entry[0] === sheet);
                if (old && old[1] === text) {
                    if (adopted[i] !== old) changed = true;
                    next.push(old);
                    continue;
                }
                const copy = old ? old[2] : new dstWin.CSSStyleSheet();
                copy.replaceSync(text);
                mine.add(copy);
                next.push([sheet, text, copy]);
                changed = true;
            }
            if (!changed) return;
            // The surface's own adopted sheets are the ones this mirror never made: worked out before `mine` is pruned.
            const own = Array.prototype.filter.call(dst.adoptedStyleSheets, (s) => !mine.has(s));
            adopted = next;
            const kept = new Set(next.map((entry) => entry[2]));
            mine.forEach((copy) => { if (!kept.has(copy)) mine.delete(copy); });
            dst.adoptedStyleSheets = next.map((entry) => entry[2]).concat(own);
        }

        function sync() {
            scheduled = false;
            if (stopped) return;
            if (dstWin.closed || !dst.documentElement) { stop(); return; } // the host closed the window first
            let head = dst.head;
            if (!head) {
                head = dst.createElement('head');
                dst.documentElement.insertBefore(head, dst.documentElement.firstChild);
            }
            const nodes = Array.prototype.filter.call(src.querySelectorAll('style, link'), isStyleNode);
            const wanted = nodes.map(cloneFor);
            const live = new Set(nodes);
            clones.forEach((clone, node) => {
                if (live.has(node)) return;
                clones.delete(node);
                if (clone.parentNode) clone.parentNode.removeChild(clone);
            });
            // Place the mirrored nodes, in page order, at the start of the surface head. Nodes already in place are
            // not moved, so a <link> does not reload.
            const wantedSet = new Set(wanted);
            let anchor = head.firstChild;
            wanted.forEach((clone) => {
                while (anchor && anchor.nodeType === 1 && anchor.hasAttribute(MIRROR_ATTR) && !wantedSet.has(anchor)) {
                    const stale = anchor;
                    anchor = anchor.nextSibling;
                    head.removeChild(stale);
                }
                if (clone === anchor) { anchor = anchor.nextSibling; return; }
                head.insertBefore(clone, anchor);
            });
            while (anchor && anchor.nodeType === 1 && anchor.hasAttribute(MIRROR_ATTR) && !wantedSet.has(anchor)) {
                const stale = anchor;
                anchor = anchor.nextSibling;
                head.removeChild(stale);
            }
            // A sheet switched off from script (sheet.disabled) stays off in the surface. Done after placement,
            // because a sheet exists only once its node is in the document (and, for a <link>, loaded).
            nodes.forEach((node, i) => {
                const clone = wanted[i];
                const off = !!(node.sheet && node.sheet.disabled);
                if (clone.sheet && clone.sheet.disabled !== off) clone.sheet.disabled = off;
            });
            syncHtmlAttributes();
            syncAdopted();
        }

        function schedule() {
            if (scheduled || stopped) return;
            scheduled = true;
            Promise.resolve().then(sync);
        }

        // A push or splice on document.adoptedStyleSheets changes the array in place and calls no setter: a cheap
        // identity check each frame catches it.
        function watchAdopted() {
            if (stopped || typeof srcWin.requestAnimationFrame !== 'function') return;
            frame = srcWin.requestAnimationFrame(() => {
                let pageSheets = null;
                try { pageSheets = src.adoptedStyleSheets; } catch (e) { /* not supported */ }
                if (pageSheets && (pageSheets.length !== adopted.length ||
                    pageSheets.some((s, i) => !adopted[i] || adopted[i][0] !== s))) schedule();
                watchAdopted();
            });
        }

        function relevant(records) {
            for (let i = 0; i < records.length; i++) {
                const r = records[i];
                if (r.type === 'attributes') {
                    const t = r.target;
                    if (t.localName === 'style' || t.localName === 'link') return true;
                    continue;
                }
                let t = r.target;
                if (t && t.nodeType !== 1) t = t.parentNode; // text inside a <style>
                if (t && t.localName === 'style') return true;
                const lists = [r.addedNodes, r.removedNodes];
                for (let l = 0; l < 2; l++) {
                    for (let n = 0; n < lists[l].length; n++) {
                        const node = lists[l][n];
                        if (node.nodeType !== 1) continue;
                        if (node.localName === 'style' || node.localName === 'link') return true;
                        if (node.querySelector && node.querySelector('style, link')) return true;
                    }
                }
            }
            return false;
        }

        // Two observers keep the cost low on busy pages: every attribute of <html>, and below it only the
        // structure, text and the attributes that change what a stylesheet node applies.
        const observer = new srcWin.MutationObserver((records) => { if (relevant(records)) schedule(); });
        const htmlObserver = new srcWin.MutationObserver(schedule);
        const onLoad = (event) => { const t = event.target; if (t && t.localName === 'link') schedule(); };
        let unhook = () => {};

        function stop() {
            if (stopped) return;
            stopped = true;
            observer.disconnect();
            htmlObserver.disconnect();
            src.removeEventListener('load', onLoad, true);
            if (frame && typeof srcWin.cancelAnimationFrame === 'function') srcWin.cancelAnimationFrame(frame);
            unhook();
        }

        try {
            observer.observe(src.documentElement, {
                subtree: true, childList: true, characterData: true,
                attributes: true, attributeFilter: ['media', 'href', 'rel', 'disabled', 'title', 'type']
            });
            htmlObserver.observe(src.documentElement, { attributes: true });
            // A <link> that finishes loading changes nothing in the DOM; load events reach the document in capture.
            src.addEventListener('load', onLoad, true);
            unhook = hookPage(srcWin, schedule);
            sync();
            watchAdopted();
        } catch (e) {
            stop(); // never leave observers or hooks behind when the first sync fails
            throw e;
        }
        return stop;
    }

    module.exports = { mirrorStyles, MIRROR_ATTR };
  };

  // ---- src/index.js ----
  __modules['./index'] = function (module, exports, require) {
    const { despiaFunction, observeDespiaVariable } = require('./legacy');
    const { DespiaError } = require('./errors');
    const { createEventHub } = require('./events');
    const { createBridge } = require('./bridge');
    const { createApi } = require('./api');
    const catalog = require('./features');
    const { readSurface } = require('./surface');
    const { createNative } = require('./native');
    const { builtinLayer, isOwn } = require('./builtin');

    let self;   // the proxy below, so a read can tell window.despia is this package and not the native object
    const native = createNative(() => self);

    const LIMITS = Object.freeze({
      maxMessageBytes: 4194304,
      maxDepth: 32,
      maxNodes: 100000,
      maxKeyLength: 128,
      maxInFlight: 64,
      maxPerSecond: 200,
      newStringMaxBytes: 262144
    });

    const hub = createEventHub();
    const bridge = createBridge(hub);
    const api = createApi({
      catalog, bridge, hub, despiaFunction, observeVariable: observeDespiaVariable
    });

    // New members are non-enumerable so the function object looks as it did.
    function define(name, value) {
      Object.defineProperty(despiaFunction, name, {
        value, enumerable: false, writable: false, configurable: true   // configurable: the entry may return the built-in layer's own member of that name
      });
    }

    // Resolution order for despia.<x>: the SDK's own words, then a catalog
    // feature, then (in the proxy below) the old window pass-through.
    Object.keys(api.words).forEach((name) => define(name, api.words[name]));
    Object.keys(api.features).forEach((name) => define(name, api.features[name]));
    define('DespiaError', DespiaError);
    define('LIMITS', LIMITS);
    define('ui', native.ui);
    define('module', native.module);
    Object.defineProperty(despiaFunction, 'isNative', { get: native.isNative, enumerable: false, configurable: false });
    Object.defineProperty(despiaFunction, 'platform', { get: native.platform, enumerable: false, configurable: false });
    native.markWeb();

    // despia.surface is an accessor: despia.surface.open, or the window.surface a page already has.
    // Assigning to it still replaces it, as assigning to any member did.
    Object.defineProperty(despiaFunction, 'surface', {
      enumerable: false,
      configurable: true,
      get: readSurface,
      set(value) {
        Object.defineProperty(despiaFunction, 'surface', { value, enumerable: true, writable: true, configurable: true });
      }
    });

        // Create proxy for window access
        const despia = self = new Proxy(despiaFunction, {
          get(target, prop) {
            // The built-in layer first (SPEC 17): its member is returned as it is, so the page behaves as without this package.
            if (typeof prop === 'string' && prop !== 'then' && !isOwn(prop)) {
              const builtin = builtinLayer(() => self);
              if (builtin) {
                const held = builtin[prop];
                if (held !== undefined) return held;
              }
            }
            if (prop in target || prop === 'then' || typeof prop === 'symbol') {
              return target[prop];
            }
            
            // The merged native object comes before the window: despia.<member> reads what the app put on window.despia.
            const merged = native.nativeObject();
            if (merged && prop in merged) {
              const value = merged[prop];
              return typeof value === 'function' ? value.bind(merged) : value;
            }

            if (typeof window !== 'undefined' && prop in window) {
              return window[prop];
            }
            
            return undefined;
          },
          
          apply(target, thisArg, args) {
            return target(...args);
          }
        });

    // import { despia } from 'despia-native' (SPEC 20): the same object as the default export.
    Object.defineProperty(despiaFunction, 'despia', { value: despia, enumerable: false, writable: false, configurable: true });

    module.exports = despia;
  };

  return __require('./index');
}));
