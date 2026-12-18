// index.js - despia-native 3.0.1
// Generated from src/ by scripts/build.js. Edit src/, then run `npm run build`.
(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
      define([], factory);
    } else if (typeof module === 'object' && module.exports) {
      module.exports = factory();
    } else {
      // The package keeps the layer it found (src/builtin.js) and answers for it: the callable that becomes window.despia carries the layer.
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

    const PACKAGE_IDS = require('./packages');

    // Members the package keeps for itself: its own words about where the page runs, the element helpers and the pieces of the old form.
    // Everything else the built-in layer holds is read from the built-in layer.
    const OWN = ['isNative', 'platform', 'ui', 'module', 'legacy'];

    function isObjectLike(value) {
      return value !== null && (typeof value === 'object' || typeof value === 'function');
    }

    function isLayer(d) {
      try {
        return isObjectLike(d) && typeof d.version === 'string' && typeof d.on === 'function';
      } catch (e) {
        return false;
      }
    }

    let captured;   // the layer found at load: a script tag then makes this package's function the page's window.despia, and it keeps answering for the layer

    function pageDespia() {
      if (typeof window === 'undefined') return undefined;
      try { return window.despia; } catch (e) { return undefined; }
    }

    // Called once when the package loads.
    function capture(getSelf) {
      const d = pageDespia();
      if (d !== getSelf() && isLayer(d)) captured = d;
    }

    // The built-in layer of this page, or undefined (a browser, an app without it, or window.despia is this package itself).
    function builtinLayer(getSelf) {
      const d = pageDespia();
      if (d !== getSelf() && isLayer(d)) return d;   // self first: reading a member of this package from isLayer would come back here
      return captured;
    }

    function isOwn(prop) {
      return OWN.indexOf(prop) !== -1;
    }

    // A name of the function object itself (call, apply, bind, length, name, arguments, caller, ...): never a layer member.
    const FUNCTION_OWN = new Set(Reflect.ownKeys(function () {}).filter((k) => typeof k === 'string'));
    function isFunctionMember(prop) {
      return prop in Function.prototype || FUNCTION_OWN.has(prop);
    }

    // Whether the layer holds `prop` for a page that reads despia.<prop>. The layer answers any lowercase snake_case name with a package
    // namespace, so a window variable such as despia.onesignalplayerid must not become one: a member of the layer, or a package id its typings
    // declare, is the layer's; a name that is a window variable is the window's; any other name is a package the layer may know (a custom one).
    function layerHolds(layer, prop) {
      try {
        if (prop in layer) return true;
        if (PACKAGE_IDS.indexOf(prop) !== -1) return true;
        return !(typeof window !== 'undefined' && prop in window);
      } catch (e) {
        return false;
      }
    }

    module.exports = { builtinLayer, capture, isOwn, isFunctionMember, layerHolds, OWN, PACKAGE_IDS };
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

  // ---- src/packages.js ----
  __modules['./packages'] = function (module, exports, require) {
    // Generated by scripts/sync-despia-types.js from despia.d.ts (DespiaPackages). Do not edit.

    module.exports = [
      "a2ui",
      "account_deletion",
      "admob",
      "age_assurance",
      "ai",
      "alarms",
      "app_clip",
      "app_icon",
      "app_info",
      "app_lock",
      "apple_signin",
      "appsflyer",
      "appsflyer_purchase",
      "assets_probe",
      "audio",
      "audio_player",
      "audio_resume",
      "autodownloader",
      "background",
      "backgroundupload",
      "badge",
      "biometrics",
      "bluetooth",
      "blur",
      "calendar",
      "camera",
      "cast",
      "clerk",
      "clipboard",
      "company_sso",
      "contacts",
      "controls",
      "downloads",
      "elevenlabs",
      "ffmpeg",
      "files",
      "filesystem",
      "firebase_analytics",
      "fullscreen",
      "google_login",
      "gstreamer",
      "haptics",
      "health",
      "https_only",
      "iap",
      "identity_vault",
      "image_widget",
      "instant_launch",
      "json_kit",
      "keyboard",
      "links",
      "live_activities",
      "livekit",
      "local_server",
      "locale",
      "location",
      "location_purpose",
      "managed_config",
      "maps",
      "media_actions",
      "media_button",
      "media_picker",
      "media_session",
      "mediapicker",
      "mediapipe",
      "meta_glasses",
      "metaads",
      "motion",
      "native_ui",
      "navigation",
      "nfc",
      "notify",
      "oauth",
      "offline",
      "onesignal",
      "opencv",
      "orientation",
      "page",
      "page_loading",
      "passkeys",
      "pay",
      "pip",
      "plaid",
      "posthog",
      "prevent_sleep",
      "privacy",
      "push_core",
      "recorder",
      "revenuecat",
      "rtc",
      "sandbox",
      "screen_guard",
      "share",
      "share_target",
      "sheets",
      "shortcuts",
      "siri",
      "sound_player",
      "speech",
      "speech_recognition",
      "splash_gif",
      "splash_lottie",
      "sqlite",
      "state",
      "store_location",
      "streamcall",
      "stripe",
      "supabase",
      "superwall",
      "system_bars",
      "tap_to_pay",
      "telemetry",
      "terra",
      "tiktokads",
      "ui",
      "updates",
      "vault",
      "video_player",
      "vision_ocr",
      "wallet",
      "wallet_provisioning",
      "watch_car",
      "webrtc",
      "websocket",
      "whisper",
      "widget",
      "widget_core",
      "x_despia_sample_echo"
    ];
  };

  // ---- src/index.js ----
  __modules['./index'] = function (module, exports, require) {
    const { despiaFunction, observeDespiaVariable } = require('./legacy');
    const { DespiaError } = require('./errors');
    const { exposedNameOK } = require('./names');
    const { createNative } = require('./native');
    const { builtinLayer, capture, isOwn, isFunctionMember, layerHolds } = require('./builtin');

    // despia-native 3: a window onto the built-in `despia` layer the app injects (convert SPEC sections 17 and 20). Every call, event and
    // typed package member (despia.<id>.<action>, despia.on, DespiaError) is the layer's own; this package keeps the original
    // `despia(command, watch)` form, `despia.legacy`, the page words (isNative, platform), and the element helpers (ui, module). despia.surface.* is the layer's too (a read of it returns the layer's).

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

        // Members a page assigned (despia.surface = x replaced the member before this package, and still does): they win over the layer's.
        const assigned = new Set();

        // Create proxy for window access
        const despia = self = new Proxy(despiaFunction, {
          set(target, prop, value, receiver) {
            if (typeof prop === 'string') assigned.add(prop);
            return Reflect.set(target, prop, value, receiver);
          },

          get(target, prop) {
            if (typeof prop === 'string' && assigned.has(prop) && prop in target) return target[prop];
            // The built-in layer first (SPEC 17): its member is returned as it is, so the page behaves as without this package.
            if (typeof prop === 'string' && prop !== 'then' && !isOwn(prop) && !isFunctionMember(prop)) {
              const builtin = builtinLayer(() => self);
              if (builtin && layerHolds(builtin, prop)) {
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

    capture(() => self);   // a script tag puts this function where the layer was: it keeps the layer it found

    // import { despia } from 'despia-native' (SPEC 20): the same object as the default export.
    Object.defineProperty(despiaFunction, 'despia', { value: despia, enumerable: false, writable: false, configurable: true });

    module.exports = despia;
  };

  return __require('./index');
}));
