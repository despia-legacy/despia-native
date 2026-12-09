'use strict';

// The built-in despia layer for the tests: test/fixtures/despia-builtin-shim.js (convert's shim.js, commit in the .SOURCE file) run in a
// vm context the way the app injects it, before the package is loaded. SURFACE_SHIM points at another copy (test/mutants.js uses it).

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SHIM = process.env.SURFACE_SHIM || path.join(__dirname, 'despia-builtin-shim.js');

// Contextifies `sandbox` (a fresh one per page) and injects the layer into `sandbox.window`; returns the context.
function withLayer(sandbox) {
  const context = vm.createContext(sandbox);
  const win = sandbox.window;
  // What a page window has and the layer reads at install: its top, the document's time origin and the timers.
  if (!win.top) win.top = win;
  if (!win.performance) win.performance = { timeOrigin: 1700000000000.5 };
  if (!win.setTimeout) { win.setTimeout = setTimeout; win.clearTimeout = clearTimeout; }
  const transport = { platform: win && win.webkit ? 'ios' : 'android', send: () => Promise.reject(new Error('no native in tests')) };
  const inject = vm.runInContext('(' + fs.readFileSync(SHIM, 'utf8') + ')', context, { filename: SHIM });
  inject(win, transport);
  return context;
}

module.exports = { withLayer, SHIM };
