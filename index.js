// index.js - despia-native 3.0.0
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

  // ---- src/builtin.js ----
  __modules['./builtin'] = function (module, exports, require) {
    // The built-in layer: the `despia` object the app injects into every page (convert SPEC section 17, 20). When it is there,
    // this package is a window onto it: a read of a member the built-in layer holds returns that member itself, so a call, an
    // event subscription or a DespiaError behaves exactly as on a page that never imported the package. This module never calls
    // native code and never reads a transport; it only hands back the injected object.

    // Members the package keeps for itself: its own words about where the page runs, the element helpers, the surface helper
    // and the pieces of the old form. Everything else the built-in layer holds is read from the built-in layer.
    const OWN = ['isNative', 'platform', 'ui', 'module', 'surface', 'legacy'];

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
    const { exposedNameOK } = require('./names');
    const { readSurface } = require('./surface');
    const { createNative } = require('./native');
    const { builtinLayer, isOwn } = require('./builtin');

    // despia-native 3: a window onto the built-in `despia` layer the app injects (convert SPEC sections 17 and 20). Every call, event and
    // typed package member (despia.<id>.<action>, despia.on, DespiaError) is the layer's own; this package keeps the original
    // `despia(command, watch)` form, `despia.legacy`, the page words (isNative, platform), the element helpers (ui, module) and surface.

    let self;   // the proxy below, so a read can tell window.despia is this package and not the native object
    const native = createNative(() => self);

    // New members are non-enumerable so the function object looks as it did.
    function define(name, value) {
      Object.defineProperty(despiaFunction, name, {
        value, enumerable: false, writable: false, configurable: true   // configurable: the entry may return the built-in layer's own member of that name
      });
    }

    const legacy = {
      // despia.legacy.variable(name)            -> window[name] now
      // despia.legacy.variable(name, { wait })  -> resolves when it changes
      variable(name, opts) {
        if (!exposedNameOK(name)) throw new TypeError('Despia: "' + String(name) + '" is not a valid window variable name');
        if (opts && opts.wait === true) {
          return new Promise((resolve) => {
            const timeout = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : undefined;
            observeDespiaVariable(name, resolve, timeout);
          });
        }
        return typeof window !== 'undefined' ? window[name] : undefined;
      },
      // Same as despia(command, watch).
      call(command, watch) {
        return despiaFunction(command, watch);
      }
    };

    define('legacy', Object.freeze(legacy));
    define('DespiaError', DespiaError);   // only seen where there is no built-in layer; with one, the layer's class is returned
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
