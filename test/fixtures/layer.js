'use strict';

// The built-in despia layer for the tests: test/fixtures/despia-builtin-shim.js (convert's shim.js, commit in the .SOURCE file) run the way the app
// injects it, before the package is loaded. SURFACE_SHIM points at another copy (test/mutants.js uses it).

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SHIM = process.env.SURFACE_SHIM || path.join(__dirname, 'despia-builtin-shim.js');

// What a page window has and the layer reads at install: its top, the document's time origin and the timers.
function preparePage(win) {
  if (!win.top) win.top = win;
  if (!win.performance) win.performance = { timeOrigin: 1700000000000.5 };
  if (!win.setTimeout) { win.setTimeout = setTimeout; win.clearTimeout = clearTimeout; }
}

function defaultTransport(win) {
  return { platform: win && win.webkit ? 'ios' : 'android', send: () => Promise.reject(new Error('no native in tests')) };
}

// Contextifies `sandbox` (a fresh one per page) and injects the layer into `sandbox.window`; returns the context.
function withLayer(sandbox, transport) {
  const context = vm.createContext(sandbox);
  const win = sandbox.window;
  preparePage(win);
  const inject = vm.runInContext('(' + fs.readFileSync(SHIM, 'utf8') + ')', context, { filename: SHIM });
  inject(win, transport || defaultTransport(win));
  return context;
}

// The same in this realm (for require and import of the package, which run here, not in a vm context).
function layerHere(win, transport) {
  preparePage(win);
  const inject = vm.runInThisContext('(' + fs.readFileSync(SHIM, 'utf8') + ')', { filename: SHIM });
  inject(win, transport || defaultTransport(win));
}

// A fake app on the iOS transport: answers every request ok, haptics.impact by its style, and keeps a log of the requests.
function fakeApp() {
  const requests = [];
  const transport = {
    platform: 'ios',
    send(text) {
      const req = JSON.parse(text);
      requests.push({ feature: req.feature, action: req.action, args: req.args });
      let reply;
      if (req.feature === 'haptics' && req.action === 'impact') {
        reply = req.args && req.args.style === 'light'
          ? { ok: true, value: { requested: true } }
          : { ok: false, error: { code: 'bad_args', message: 'style' } };
      } else {
        reply = { ok: true, value: {} };
      }
      return Promise.resolve(JSON.stringify(Object.assign({ v: 1, t: 'reply', id: req.id }, reply)));
    }
  };
  return { transport, requests };
}

module.exports = { withLayer, layerHere, fakeApp, SHIM };
