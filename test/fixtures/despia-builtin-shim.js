/* Despia JSON bridge: page-side shim, contract v1 (BRIDGE-DESIGN-1126 A.7, F.15).
 *
 * This file is byte-identical in d-ios and d-android and is embedded verbatim. It is ONE function
 * expression, not a script. A platform injects it at document start into the main frame as
 *
 *     ( <contents of this file> )( window, <transport adapter expression>, <standard table>, <package scripts> )
 *
 * The last two are optional and described under "Standard web names" below.
 *
 * <transport adapter expression> is evaluated in the page context at document start and yields either
 * null (no transport: the shim installs nothing) or an object:
 *
 *     {
 *       platform: 'ios' | 'android',            required
 *       send(jsonText: string): any,             required; posts one request, never called with anything else.
 *                                                If it returns a thenable, the value it resolves to is the
 *                                                native answer text for that request (iOS: the
 *                                                WKScriptMessageHandlerWithReply reply string). If it rejects
 *                                                or throws, the call answers `internal` at once.
 *       receive(handler: (text) => void): void   optional; Android: registers the one function that gets every
 *                                                string native pushes (replies and events). iOS omits it.
 *     }
 *
 * Reference adapters (the only per-platform code; document start, page world, nothing else is injected):
 *
 *   iOS     (function(){var h=window.webkit&&window.webkit.messageHandlers&&window.webkit.messageHandlers.despiaBridge;
 *            if(!h||typeof h.postMessage!=='function')return null;var p=h.postMessage.bind(h);
 *            return{platform:'ios',send:function(t){return p(t)}}})()
 *   Android (function(){var n=window.__despiaBridgeNative;if(!n||typeof n.postMessage!=='function')return null;
 *            return{platform:'android',send:function(t){n.postMessage(t)},
 *            receive:function(f){n.onmessage=function(e){f(e&&e.data)}}}})()
 *
 * iOS events arrive by native evaluating window.__despiaBridgeDeliver("<packet JSON>") behind its own
 * origin and document guard (A.7). That hook accepts events only, never replies. The document guard compares native's tag
 * with window.__despiaBridgeDoc, the identity this shim read once at document start (own, non-writable, non-configurable).
 *
 * Added to the frozen J.2 signature, backward compatible: call(feature, action, args?, opts?) where
 * opts.timeoutMs (100..600000, default 10000) is the action's native timeoutMs; the local guard fires at
 * timeoutMs + 5000 (A.6). Without it a 60 s action would be cut off at 15 s.
 *
 * Contract v1.1 (4.5, owner item 918): the launch capability `cap`. A `hello` reply (feature "bridge", action "hello",
 * ok) may carry `cap` as an envelope field beside `value`. The shim keeps it in this closure, adds it as `cap` to every
 * later request except `hello` itself, and deletes it from every reply and event before anything else sees it. It is
 * never a property of window or of despiaBridge and never reaches the SDK. A successful `hello` without `cap` (a remote
 * configured origin) clears it. Calls issued before the `hello` reply arrives go out without it and are refused by a
 * local-app native side; the SDK awaits `hello` before any other call.
 *
 * Builtins (JSON.parse, JSON.stringify, Promise, Map, the window timers, the Object property functions) are captured at
 * install, at document start, before any page or package script runs.
 *
 * Standard web names (lock R5.3, `page.standard`). A package may provide standard web names in place of the engine's.
 * The standard table is generated from the ON packages: { names: {feature: [{name, target, frames, admit}]},
 * calls: {feature: {open_by, close_by}} }. The package scripts are [[feature, function (handle) {...}], ...]: one injected
 * source, each script run here, after despiaBridge exists, with the handle of its own feature as the only way to it. No
 * window name holds a handle or the list. `handle.put(name, descriptor)` writes a declared name and `handle.offer(name,
 * value)` registers a value without writing it; each answers {ok:true} or {ok:false, error:{code}} with
 * standard_undeclared, standard_closed, standard_unwritable or bad_args. The names open only when a call of the feature's
 * open_by action answers ok, and close when its close_by action answers ok, which restores every written descriptor in
 * reverse order. An open_by call made while the package scripts run is answered here with opened_by_package and never
 * reaches native. The reply itself drives the write: `handle.opened(fn)` and `handle.closing(fn)` register a function
 * that the shim calls synchronously with (a copy of the reply's value, a copy of the call's args) when an app call of
 * open_by answers ok, after the names open and before the caller's promise resolves, and when an app call of close_by
 * answers ok, before the names are restored. Each answers {ok:true}, or standard_undeclared (no standard table for the
 * feature) or bad_args. A package writes its names from `opened`, never from an event: an event may arrive after the
 * reply, or never. While an open_by call is unanswered, the feature's events still wait for the answer: on ok they reach
 * the listeners after the `opened` functions and before the caller's promise resolves. despiaBridge.standard(feature) is
 * the read-only view: {open, names, original(name), provided(name)}. Where the shim installs nothing, the package
 * scripts still run, with no handle.
 */
(function (win, transport, standard, packages) {
  'use strict';
  var setT = win.setTimeout, clearT = win.clearTimeout;

  function later(e) { setT.call(win, function () { throw e; }, 0); }

  // One package's script never stops another: its error is thrown again on its own turn, where the console shows it.
  function runScript(fn, handle) {
    try { fn(handle); } catch (e) { later(e); }
  }

  function without() {                                          // no bridge here: the scripts run, with no handle
    for (var i = 0; packages && i < packages.length; i++) runScript(packages[i][1]);
  }

  if (win.top !== win) return without();                         // main frame only (F.1)
  if (!transport || typeof transport.send !== 'function') return without();
  var platform = transport.platform;
  if (platform !== 'ios' && platform !== 'android') return without();
  var own = Object.prototype.hasOwnProperty;
  if (own.call(win, 'despiaBridge') || own.call(win, '__despiaBridgeDeliver') || own.call(win, '__despiaBridgeDoc')) return without();   // injected twice

  var parse = JSON.parse, stringify = JSON.stringify, P = Promise, M = Map, define = Object.defineProperty, freeze = Object.freeze;
  var ownDescriptor = Object.getOwnPropertyDescriptor, prototypeOf = Object.getPrototypeOf, keys = Object.keys;
  var MAX_TEXT = 4194304;                                        // A.3, in UTF-16 units here: a lower bound of the UTF-8 size, so only certain violations are refused locally
  var DEFAULT_TIMEOUT = 10000, GUARD = 5000;

  // The document's identity, read once, here, at document start, and never read again. Every request carries it, native
  // keeps it as the document's tag, and native's delivery guard compares the tag with window.__despiaBridgeDoc below, never
  // with a later read of performance.timeOrigin: an engine may recompute timeOrigin from its clocks on each read (WebKit
  // converts its monotonic time origin to wall time every time), so a later read in the same document can differ.
  var doc = String(win.performance.timeOrigin);
  if (!/^[0-9]{1,16}(\.[0-9]{1,6})?$/.test(doc)) return without();   // native would refuse every call (A.2); stay legacy-only instead

  if (platform === 'ios' && typeof transport.bindDocument === 'function') transport.bindDocument(doc);

  var CAP = /^[A-Za-z0-9_-]{1,128}$/;
  var cap;                                                       // v1.1 4.5: closure only
  var seq = 0;
  var pending = new M();
  var subs = [];
  var states = new M();                                          // feature -> its standard names, of the ON packages only
  var injecting = false;                                         // true while the package scripts of this source run
  var greeted = false;                                           // a `hello` answered ok in this document (the contract layer waits for one)

  (function () {
    var names = (standard && standard.names) || {}, calls = (standard && standard.calls) || {};
    var features = keys(names);
    for (var i = 0; i < features.length; i++) {
      var feature = features[i], rows = new M();
      for (var j = 0; j < names[feature].length; j++) rows.set(names[feature][j].name, names[feature][j].target);
      states.set(feature, { rows: rows, openBy: calls[feature].open_by, closeBy: calls[feature].close_by,
        open: false, waiting: 0, held: [], written: [], provided: new M(), opened: [], closing: [] });
    }
  })();

  function refusal(code) { return { ok: false, error: { code: code } }; }

  // Where a declared name lives now: {target, key}, or null when the engine has no such object.
  function place(kind, name) {
    var dot = name.indexOf('.'), face = dot < 0 ? name : name.slice(0, dot), key = dot < 0 ? name : name.slice(dot + 1), target;
    try {
      if (kind === 'window') target = win;
      else if (kind === 'navigator') target = win.navigator;
      else {
        target = win[face];
        if (kind === 'prototype' && target) target = target.prototype;
      }
    } catch (e) { return null; }
    return target !== null && (typeof target === 'object' || typeof target === 'function') ? { target: target, key: key } : null;
  }

  function inherited(target, key) {
    for (var o = target; o !== null && o !== undefined; o = prototypeOf(o)) {
      var d = ownDescriptor(o, key);
      if (d) return d;
    }
  }

  function copyOf(descriptor) {
    var out = {}, fields = ['value', 'writable', 'get', 'set', 'enumerable', 'configurable'];
    for (var i = 0; i < fields.length; i++) if (own.call(descriptor, fields[i])) out[fields[i]] = descriptor[fields[i]];
    return out;
  }

  function put(state, name, descriptor) {
    var kind = state && state.rows.get(name);
    if (!kind) return refusal('standard_undeclared');
    if (!state.open) return refusal('standard_closed');
    if (!descriptor || typeof descriptor !== 'object') return refusal('bad_args');
    var at = place(kind, name);
    if (!at) return refusal('standard_unwritable');
    try {
      var had = ownDescriptor(at.target, at.key);
      if (had && !had.configurable) return refusal('standard_unwritable');
      var next = copyOf(descriptor);
      next.configurable = true;                                  // what core writes, core can restore
      var found = had || inherited(at.target, at.key);
      define(at.target, at.key, next);
      var first = true;
      for (var i = 0; i < state.written.length; i++) {
        if (state.written[i].target === at.target && state.written[i].key === at.key) first = false;   // the first original stays
      }
      if (first) state.written.push({ name: name, target: at.target, key: at.key, own: had, found: found });
      state.provided.set(name, own.call(next, 'get') || own.call(next, 'set') ? freeze(next) : next.value);
      return { ok: true };
    } catch (e) { return refusal('standard_unwritable'); }
  }

  function offer(state, name, value) {
    if (!state || !state.rows.get(name)) return refusal('standard_undeclared');
    if (!state.open) return refusal('standard_closed');
    state.provided.set(name, value);
    return { ok: true };
  }

  function restore(state) {
    for (var i = state.written.length - 1; i >= 0; i--) {
      var w = state.written[i];
      try {
        if (w.own) define(w.target, w.key, w.own);
        else delete w.target[w.key];                             // it was absent or inherited
      } catch (e) { /* one name the page locked does not keep the others */ }
    }
    state.written = [];
    state.provided = new M();
    state.open = false;
  }

  // Where a member of an interface that a package replaced is on the engine's own interface object, else nothing.
  function enginePlace(kind, name) {
    var dot = name.indexOf('.');
    if (dot < 0 || (kind !== 'static' && kind !== 'prototype')) return;
    var face = name.slice(0, dot), engine;
    states.forEach(function (other) {
      for (var i = 0; i < other.written.length; i++) {
        var w = other.written[i];
        if (w.name === face && w.found && own.call(w.found, 'value')) engine = w.found.value;
      }
    });
    if (engine && kind === 'prototype') engine = engine.prototype;
    if (engine) return { target: engine, key: name.slice(dot + 1) };
  }

  // The engine's value of a name as it was before the write. An accessor with a setter is given as its descriptor.
  function original(state, name) {
    var kind = state && state.rows.get(name);
    if (!kind) return;
    var at = enginePlace(kind, name), target, found, i = state.written.length - 1;
    if (!at) while (i >= 0 && state.written[i].name !== name) i--;
    if (!at && i >= 0) {
      target = state.written[i].target;
      found = state.written[i].found;
    } else {
      at = at || place(kind, name);
      if (!at) return;
      target = at.target;
      found = inherited(target, at.key);
    }
    if (!found) return;
    if (own.call(found, 'value')) return found.value;
    if (!found.set && found.get) {
      try { return found.get.call(target); } catch (e) { /* a prototype getter needs an instance */ }
    }
    return freeze(copyOf(found));
  }

  function view(feature) {
    var state = states.get(feature), names = [];
    for (var i = 0; state && i < state.written.length; i++) {
      if (names.indexOf(state.written[i].name) < 0) names.push(state.written[i].name);
    }
    return freeze({
      open: !!(state && state.open),
      names: freeze(names),
      original: freeze(function (name) { return original(state, name); }),
      provided: freeze(function (name) { return state ? state.provided.get(name) : undefined; })
    });
  }

  function emit(p) {
    var list = subs.slice();
    for (var i = 0; i < list.length; i++) {
      if (list[i].on) { try { list[i].fn(p); } catch (e) { /* a listener cannot break delivery */ } }
    }
  }

  // A package's `opened` or `closing` functions, in the order they were given, each with its own copies of the reply's
  // value and the call's args, so none can change what the caller or another function sees. One that throws stops no
  // other and not the answer.
  function hooks(list, rep, entry) {
    for (var i = 0; i < list.length; i++) {
      try { list[i](parse(stringify(rep.value)), parse(entry.text).args); } catch (e) { later(e); }
    }
  }

  // The answer of an open_by or close_by call, applied before its caller hears it.
  function answered(entry, rep) {
    var state = entry.state, ok = rep.ok === true;
    if (entry.opens) {
      state.waiting--;
      if (ok) {
        state.open = true;
        hooks(state.opened, rep, entry);                          // the reply writes the names, not an event
      }
      if (ok || !state.waiting) {
        var held = state.held;
        state.held = [];
        for (var i = 0; i < held.length; i++) emit(held[i]);
      }
    }
    if (entry.closes && ok) {
      if (state.open) hooks(state.closing, rep, entry);           // the names are still open here
      restore(state);
    }
  }

  function fail(id, code, message) {
    return { v: 1, t: 'reply', id: id, ok: false, error: { code: code, message: message } };
  }

  function settle(id, rep) {
    var e = pending.get(id);
    if (!e) return;
    pending.delete(id);
    clearT.call(win, e.timer);
    if (e.state) answered(e, rep);
    e.resolve(rep);
  }

  // `ownId` is the id of the call whose thenable answer this is (iOS). Native refuses a message it could not match
  // to a request (trust, flood, parse) with `id: ""`; that answer can only be for the call that posted it.
  function inbound(text, eventsOnly, ownId) {
    var p;
    try {
      if (typeof text !== 'string' || text.length > MAX_TEXT) return;
      p = parse(text);
    } catch (e) { return; }
    if (!p || typeof p !== 'object' || p.v !== 1) return;
    if (p.doc !== undefined && p.doc !== doc) return;            // another document's packet (A.6, F.4)
    if (p.t === 'reply' && p.id === '' && typeof ownId === 'string' && p.ok === false) p.id = ownId;
    if (p.t === 'reply') {
      if (eventsOnly || typeof p.id !== 'string' || !pending.has(p.id)) return;
      if (p.ok === true) { if (!own.call(p, 'value')) return; }
      else if (p.ok === false) { if (!p.error || typeof p.error !== 'object' || typeof p.error.code !== 'string') return; }
      else return;
      if (p.ok === true && pending.get(p.id).hello) cap = typeof p.cap === 'string' && CAP.test(p.cap) ? p.cap : undefined;
      if (p.ok === true && pending.get(p.id).hello) greeted = true;
      delete p.cap;
      settle(p.id, p);
    } else if (p.t === 'event') {
      delete p.cap;
      if (typeof p.feature !== 'string' || typeof p.event !== 'string' || !p.data || typeof p.data !== 'object') return;
      var state = states.get(p.feature);
      if (state && state.waiting && !state.open) state.held.push(p);   // waits for the open_by answer
      else emit(p);
      return true;                                         // The admitted packet is independent of callback mutations.
    }
  }

  function call(feature, action, args, opts) {
    return new P(function (resolve) {
      var id = 'c' + (++seq).toString(36);
      try {
        if (typeof feature !== 'string' || typeof action !== 'string') {
          return resolve(fail(id, 'bad_request', 'feature and action must be strings'));
        }
        if (args === undefined) args = {};
        if (args === null || typeof args !== 'object' || Array.isArray(args)) {
          return resolve(fail(id, 'bad_request', 'args must be an object'));
        }
        var hello = feature === 'bridge' && action === 'hello';
        var state = states.get(feature);
        var opens = !!state && action === state.openBy, closes = !!state && action === state.closeBy;
        if (opens && injecting) return resolve(fail(id, 'opened_by_package', 'only the app calls this action'));
        var req = { v: 1, id: id, doc: doc, feature: feature, action: action, args: args };
        if (cap !== undefined && !hello) req.cap = cap;
        var text = stringify(req);
        if (typeof text !== 'string') return resolve(fail(id, 'bad_args', 'args are not JSON'));
        if (text.length > MAX_TEXT) return resolve(fail(id, 'too_large', 'message over 4 MiB'));
        var ms = opts && typeof opts === 'object' ? opts.timeoutMs : undefined;
        ms = typeof ms === 'number' && ms >= 100 && ms <= 600000 ? Math.floor(ms) : DEFAULT_TIMEOUT;
        pending.set(id, {
          resolve: resolve,
          hello: hello,
          state: opens || closes ? state : null,
          opens: opens,
          closes: closes,
          text: opens || closes ? text : null,                     // the args the `opened` and `closing` functions get
          timer: setT.call(win, function () {
            settle(id, fail(id, 'timeout', 'no answer from native'));
          }, ms + GUARD)
        });
        if (opens) state.waiting++;
        var r = transport.send(text);
        if (r && typeof r.then === 'function') {
          r.then(function (answer) {
            inbound(answer, false, id);
            if (pending.has(id)) settle(id, fail(id, 'internal', 'malformed or mismatched answer'));
          }, function () {
            settle(id, fail(id, 'internal', 'transport failure'));
          });
        }
      } catch (e) {
        if (pending.has(id)) settle(id, fail(id, 'internal', 'transport failure'));
        else resolve(fail(id, 'bad_args', 'args are not JSON'));
      }
    });
  }

  function listen(fn) {
    if (typeof fn !== 'function') return function () {};
    var entry = { fn: fn, on: true };
    subs.push(entry);
    return function () {
      if (!entry.on) return;
      entry.on = false;
      var i = subs.indexOf(entry);
      if (i >= 0) subs.splice(i, 1);
    };
  }

  function deliver(text) { return inbound(text, true) === true; }

  if (typeof transport.receive === 'function') transport.receive(function (text) { inbound(text, false); });

  freeze(call); freeze(listen); freeze(deliver); freeze(view);
  define(win, '__despiaBridgeDeliver', { value: deliver, writable: false, configurable: false, enumerable: false });
  define(win, '__despiaBridgeDoc', { value: doc, writable: false, configurable: false, enumerable: false });   // own, fixed before any page script
  define(win, 'despiaBridge', {
    value: freeze({ v: 1, platform: platform, call: call, listen: listen, standard: view }),
    writable: false, configurable: false, enumerable: false
  });

  // ---- The `despia` contract v1, web side (HANDOFF/despia-contract/SPEC.md sections 3, 4 and 17) ----
  // On every engine that runs this shim (WKWebView, Android System WebView, GeckoView), over despiaBridge above; nothing changes on the wire.
  //   despia.version                                   "1.0.0"
  //   despia.on(id, name, fn), despia.<id>.on(name, fn) subscribe to a package's page event; both return the unsubscribe function
  //   await despia.<id>.<action>(args, opts)            opts {onEvent(name, value), signal, timeoutMs}; resolves with the returned value
  //                                                    or rejects with a DespiaError {code, message, data}. A job action (its reply is
  //                                                    {jobId}) settles with its `done` event; its other events go to onEvent.
  //   despia.DespiaError                               the error type
  // Ids and action names are the manifests' snake_case names, unchanged. The names are merged into whatever window.despia is, never
  // replacing it: the V3 setters keep the page's object in window._despia, so this shim makes _despia an accessor that merges each object
  // stored there. A plain object gets the names through its prototype (it stays the same object, and its own members win, so an SDK's
  // typed calls are untouched); any other holder (a function) gets version, on and DespiaError as own members when it has none.
  //   despia.global.get(path), .set(path, value), .watch(path, fn)   app-wide shared state in dot paths (SPEC section 8), backed by the app's native store
  //   despia.surface.open(options)                     a native sheet, drawer or slot drawn from this page (SPEC section 19)
  var VERSION = '1.0.0';
  var ID = /^[a-z][a-z0-9_]{0,63}$/;
  var NOT_NAMES = { then: 1, catch: 1, 'finally': 1, toJSON: 1, constructor: 1, prototype: 1, ui: 1, surface: 1, global: 1, module: 1, on: 1 };
  var setProto = Object.setPrototypeOf, create = Object.create, extensible = Object.isExtensible, ObjectProto = Object.prototype;
  var Px = typeof Proxy === 'function' && typeof Reflect === 'object' ? Proxy : null, reflectGet = Px ? Reflect.get : null, ErrorCtor = Error;
  var EARLY_MAX = 256;

  function DespiaError(code, message, data) {
    var e = new ErrorCtor(typeof message === 'string' && message ? message : String(code));
    setProto(e, DespiaError.prototype);
    define(e, 'name', { value: 'DespiaError', writable: true, configurable: true });
    e.code = String(code);
    e.data = data === undefined ? null : data;
    return e;
  }
  DespiaError.prototype = create(ErrorCtor.prototype, {
    constructor: { value: DespiaError, writable: true, configurable: true },
    name: { value: 'DespiaError', writable: true, configurable: true }
  });
  freeze(DespiaError.prototype); freeze(DespiaError);

  function errorOf(err) {
    err = err && typeof err === 'object' ? err : {};
    var data = null;
    if (own.call(err, 'data')) data = err.data;
    else {
      var ks = keys(err);
      for (var i = 0; i < ks.length; i++) {
        if (ks[i] === 'code' || ks[i] === 'message') continue;
        if (!data) data = {};
        data[ks[i]] = err[ks[i]];
      }
    }
    return DespiaError(typeof err.code === 'string' ? err.code : 'internal', err.message, data);
  }

  // A local-app document refuses calls made before `hello` (v1.1 4.5): the first contract call says hello once unless the SDK already has.
  var greeting = null;
  function greet() {
    if (greeted) return P.resolve();
    if (!greeting) {
      greeting = call('bridge', 'hello', {}).then(function (rep) {
        greeting = null;
        if (rep.ok !== true) throw errorOf(rep.error);
      });
    }
    return greeting;
  }

  function invoke(id, action, args, opts) {
    opts = opts && typeof opts === 'object' ? opts : {};
    var onEvent = typeof opts.onEvent === 'function' ? opts.onEvent : null, signal = opts.signal;
    var timeout = typeof opts.timeoutMs === 'number' ? { timeoutMs: opts.timeoutMs } : undefined;
    return new P(function (resolve, reject) {
      var done = false, job = null, early = [], off = null;
      function settle(fn, v) {
        if (done) return;
        done = true;
        if (off) { off(); off = null; }
        fn(v);
      }
      function abort() {
        if (job) call('bridge', 'cancel', { jobId: job });
        settle(reject, DespiaError('cancelled', 'the call was aborted'));
      }
      function packet(p) {
        if (done || p.feature !== id || typeof p.jobId !== 'string') return;
        if (job === null) { if (early.length < EARLY_MAX) early.push(p); return; }
        if (p.jobId !== job) return;
        var data = parse(stringify(p.data));
        if (p.event === 'done') {
          if (data.ok === false) return settle(reject, errorOf(data.error));
          delete data.ok; delete data.jobId;
          return settle(resolve, data);
        }
        if (onEvent) { try { onEvent(p.event, data); } catch (e) { later(e); } }
      }
      if (signal && typeof signal === 'object') {
        if (signal.aborted) return abort();
        if (typeof signal.addEventListener === 'function') signal.addEventListener('abort', abort);
      }
      off = listen(packet);
      greet().then(function () {
        if (done) return;
        return call(id, action, args === undefined ? {} : args, timeout).then(function (rep) {
          if (done) return;
          if (rep.ok !== true) return settle(reject, errorOf(rep.error));
          var v = rep.value;
          if (v && typeof v === 'object' && typeof v.jobId === 'string') {
            job = v.jobId;
            var held = early;
            early = [];
            for (var i = 0; i < held.length; i++) packet(held[i]);
            return;
          }
          settle(resolve, v);
        });
      }).then(null, function (e) { settle(reject, e && e.code ? e : DespiaError('internal', 'transport failure')); });
    });
  }

  // despia.on(id, name, fn): native sends a package's page events only to a document that subscribed (documentDidSubscribe stays the gate),
  // so the first listener of a name subscribes and the last one to leave unsubscribes.
  var counts = new M();
  function on(id, name, fn) {
    if (typeof id !== 'string' || !ID.test(id) || typeof name !== 'string' || !name || typeof fn !== 'function') {
      throw DespiaError('bad_args', 'despia.on(id, name, fn): id and name are strings, fn is a function');
    }
    var key = id + '\n' + name, live = true;
    var stop = listen(function (p) {
      if (live && p.feature === id && p.event === name && p.jobId === undefined) fn(parse(stringify(p.data)));
    });
    var n = counts.get(key) || 0;
    counts.set(key, n + 1);
    if (!n) greet().then(function () { return call('bridge', 'subscribe', { feature: id, events: [name] }); }).then(null, function () {});
    return function () {
      if (!live) return;
      live = false;
      stop();
      var left = (counts.get(key) || 1) - 1;
      if (left) counts.set(key, left);
      else {
        counts.delete(key);
        greet().then(function () { return call('bridge', 'unsubscribe', { feature: id, events: [name] }); }).then(null, function () {});
      }
    };
  }

  var spaces = new M();
  function space(id) {
    var s = spaces.get(id);
    if (s) return s;
    var actions = new M();
    var base = create(null);
    define(base, 'on', { value: freeze(function (name, fn) { return on(id, name, fn); }) });
    s = Px ? new Px(base, {
      get: function (t, k) {
        if (k === 'on') return t.on;
        if (typeof k !== 'string' || !ID.test(k) || own.call(NOT_NAMES, k)) return undefined;
        var f = actions.get(k);
        if (!f) { f = freeze(function (args, opts) { return invoke(id, k, args, opts); }); actions.set(k, f); }
        return f;
      },
      set: function () { return false; },
      defineProperty: function () { return false; },
      deleteProperty: function () { return false; }
    }) : freeze(base);
    spaces.set(id, s);
    return s;
  }

  // ---- despia.global (SPEC section 8): app-wide shared state in dot paths, native-backed (bridge built-ins global_get, global_set; the `bridge` event `global`) ----
  var GPATH = /^[A-Za-z0-9_-]{1,64}(\.[A-Za-z0-9_-]{1,64}){0,7}$/;
  function gpath(path) {
    if (typeof path !== 'string' || !GPATH.test(path)) throw DespiaError('bad_args', 'despia.global: a path is dot-separated names of letters, digits, _ or -');
    return path;
  }
  function gcall(action, args) {
    return greet().then(function () { return call('bridge', action, args); }).then(function (rep) {
      if (rep.ok !== true) throw errorOf(rep.error);
      return rep.value;
    });
  }
  var globalApi = freeze({
    get: freeze(function (path) {
      try { gpath(path); } catch (e) { return P.reject(e); }
      return gcall('global_get', { path: path }).then(function (v) { return v && v.value !== undefined ? v.value : null; });
    }),
    set: freeze(function (path, value) {
      try { gpath(path); } catch (e) { return P.reject(e); }
      return gcall('global_set', { path: path, value: value === undefined ? null : value }).then(function () {});
    }),
    watch: freeze(function (path, fn) {
      gpath(path);
      if (typeof fn !== 'function') throw DespiaError('bad_args', 'despia.global.watch(path, fn): fn is a function');
      return on('bridge', 'global', function (d) {
        var w = d && typeof d.path === 'string' ? d.path : '';
        if (w === path || w.indexOf(path + '.') === 0 || path.indexOf(w + '.') === 0) fn(d.value === undefined ? null : d.value, w);
      });
    })
  });

  // ---- despia.surface (SPEC section 19): ported from despia-native src/surface.js and src/surfacestyles.js (that package keeps only types) ----
  // A same-origin blank child window the app shows in a native host (sheet, drawer, slot); the page keeps its state and draws into surface.document.
  // Channels the app provides: iOS window.webkit.messageHandlers.despiaSurface, Android window.__despiaSurfaceNative. Without either, open rejects `unsupported`.
  var readSurface = (function () {
    var pageWin = win;                       // makeSurface and mirrorStyles name the surface's window `win`
    function surfaceWarn(text) { if (win.console && typeof win.console.warn === 'function') win.console.warn(text); }
    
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
            P.resolve().then(sync);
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
        const surface = new pageWin.EventTarget();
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
            surface.dispatchEvent(new pageWin.Event('close'));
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
                surfaceWarn('despia.surface: claim failed. On Android a window.open from another script or frame that runs ' +
                    'between surface.open and its own window takes the claim; that window is destroyed, never shown.');
            }
            throw surfaceError(e && e.code, e);
        }
        return makeSurface(env, id, options.host, win, options.styles);
    }
    
    // The channel is looked up at the first open, so importing the package touches nothing (server rendering).
    let surfaceEnv = null;
    let surfaceQueue = P.resolve(); // at most one open is pending at a time
    
    function open(options) {
        if (badSurfaceOptions(options)) return Promise.reject(surfaceError('bad_options'));
        if (!surfaceEnv) {
            const env = surfaceChannel(win);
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
        surfaceWarn('despia-native: ' + text);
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
        if (!('surface' in win)) return surfaceApi;
        const value = win.surface;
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
    
    
    return readSurface;
  })();

  freeze(on);
  var members = { version: VERSION, on: on, DespiaError: DespiaError, global: globalApi };
  var proto = create(ObjectProto);
  var names = keys(members);
  for (var mi = 0; mi < names.length; mi++) define(proto, names[mi], { value: members[names[mi]], configurable: true });
  define(proto, 'surface', { get: readSurface, configurable: true });   // a getter: a page's own window.surface keeps reading (SPEC 19)
  if (Px) {
    proto = new Px(proto, {
      get: function (t, k, r) {
        if (k in t || typeof k !== 'string' || !ID.test(k) || own.call(NOT_NAMES, k)) return reflectGet(t, k, r);
        return space(k);
      }
    });
  }

  function merge(v) {
    if (v === null || (typeof v !== 'object' && typeof v !== 'function')) return v;
    try {
      var pr = prototypeOf(v);                                   // a plain object of any realm (an SDK from another frame too)
      if (pr && prototypeOf(pr) === null && own.call(pr, 'hasOwnProperty') && extensible(v)) { setProto(v, proto); return v; }
      for (var i = 0; i < names.length; i++) {
        if (!(names[i] in v)) define(v, names[i], { value: members[names[i]], configurable: true, writable: true });
      }
      if (!('surface' in v)) define(v, 'surface', { get: readSurface, configurable: true });
    } catch (e) { /* a frozen or exotic holder keeps what it has */ }
    return v;
  }

  (function install() {
    var holder = create(proto);
    var d = ownDescriptor(win, 'despia');
    if (!d) win.despia = holder;                                 // no V3 setter yet: the plain holder, which slots-shim adds despia.ui to
    else if (!d.get && !d.set) {
      if (d.value == null && d.writable) win.despia = holder;
      else merge(d.value);
    }
    var u = ownDescriptor(win, '_despia');
    var current = u ? (u.get ? u.get.call(win) : u.value) : undefined;
    if (u && !u.configurable) { merge(current); return; }
    var plain = d && !d.get && !d.set ? win.despia : undefined;  // a page's own object stays the one a V3 getter hands back later
    var stored = current != null ? merge(current) : plain != null ? plain : holder;
    define(win, '_despia', {
      get: function () { return stored; },
      set: function (v) { stored = merge(v); },
      enumerable: false, configurable: true
    });
  })();
  define(win, '__despiaContract', { value: freeze({ version: VERSION, merge: freeze(merge) }), writable: false, configurable: false, enumerable: false });

  function hook(state, list, fn) {
    if (!state) return refusal('standard_undeclared');
    if (typeof fn !== 'function') return refusal('bad_args');
    state[list].push(fn);
    return { ok: true };
  }

  function handleOf(feature) {
    var state = states.get(feature);
    return freeze({
      put: freeze(function (name, descriptor) { return put(state, name, descriptor); }),
      offer: freeze(function (name, value) { return offer(state, name, value); }),
      opened: freeze(function (fn) { return hook(state, 'opened', fn); }),
      closing: freeze(function (fn) { return hook(state, 'closing', fn); })
    });
  }

  if (!packages) return;
  injecting = true;
  for (var i = 0; i < packages.length; i++) runScript(packages[i][1], handleOf(packages[i][0]));   // each row its own feature's
  injecting = false;
})
