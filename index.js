// index.js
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
  
    // Portal surfaces: despia.surface.open(options) -> Promise<DespiaSurface>.
    // A surface is a same-origin blank child window that the app shows in a native host. The page keeps all
    // state and draws into surface.document. The app provides only the message channel used here:
    //   iOS:     window.webkit.messageHandlers.despiaSurface (postMessage returns a Promise)
    //   Android: window.__despiaSurfaceNative (JSON strings, replies matched by `call`)
    // Without either channel, open rejects with code "unsupported".
    const SURFACE_CODES = ['bad_options', 'unsupported', 'forbidden_frame', 'forbidden_origin', 'claim_failed'];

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
        if (o.detent !== undefined && typeof o.detent !== 'string') return true;
        return o.edge !== undefined && o.edge !== 'start' && o.edge !== 'end';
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
            send: send,
            openWindow: (url, target) => w.open(url, target),
            random: () => Array.from(w.crypto.getRandomValues(new Uint8Array(16)),
                (b) => (256 + b).toString(16).slice(1)).join(''),
            whenClosed: (id) => send('surface.watch', { id: id })
        };
    }

    function makeSurface(env, id, host, win) {
        const surface = new EventTarget();
        let closed = false;
        function gone(tellNative) {
            if (closed) return;
            closed = true;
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
        const id = env.random();
        const token = env.random();
        const args = { id: id, token: token, host: options.host };
        if (options.detent !== undefined) args.detent = options.detent;
        if (options.edge !== undefined) args.edge = options.edge;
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
            throw surfaceError(e && e.code, e);
        }
        return makeSurface(env, id, options.host, win);
    }

    // The channel is looked up at the first open, so importing the package touches nothing (server rendering).
    let surfaceEnv = null;
    let surfaceQueue = Promise.resolve(); // at most one open is pending at a time

    despiaFunction.surface = {
        open(options) {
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
    };

    // Create proxy for window access
    const despia = new Proxy(despiaFunction, {
      get(target, prop) {
        if (prop in target || prop === 'then' || typeof prop === 'symbol') {
          return target[prop];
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
  
    return despia;
  }));