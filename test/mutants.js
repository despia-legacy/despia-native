// Removes each rule of despia.surface from a copy of the built-in layer (test/fixtures/despia-builtin-shim.js, where surface lives)
// and requires test/surface.test.js to fail.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const source = fs.readFileSync(path.join(__dirname, 'fixtures', 'despia-builtin-shim.js'), 'utf8');
const indexSource = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');

// [rule, text in the layer's shim, replacement]
const rules = [
  ['options must be an object', "if (!o || typeof o !== 'object') return true;", 'if (!o) return true;'],
  ['host is one of three', "if (o.host !== 'sheet' && o.host !== 'drawer' && o.host !== 'slot') return true;", ''],
  ['slot needs a target', "if (o.host === 'slot' && !o.target) return true;", ''],
  ['detent is half or full', "if (o.detent !== undefined && o.detent !== 'half' && o.detent !== 'full') return true;", ''],
  ['full is a detent', "&& o.detent !== 'full') return true;", ') return true;'],
  ['edge is start or end', "if (o.edge !== undefined && o.edge !== 'start' && o.edge !== 'end') return true;", ''],
  ['layer is checked', 'return o.layer !== undefined && !(Number.isInteger(o.layer) && o.layer >= 0);', 'return false;'],
  ['layer is an integer', 'Number.isInteger(o.layer) && o.layer >= 0', 'o.layer >= 0'],
  ['layer is not negative', 'Number.isInteger(o.layer) && o.layer >= 0', 'Number.isInteger(o.layer)'],
  ['layer 0 is allowed', 'Number.isInteger(o.layer) && o.layer >= 0', 'Number.isInteger(o.layer) && o.layer > 0'],
  ['layer is sent', 'if (options.layer !== undefined) args.layer = options.layer;', ''],
  ['styles is a boolean', "if (o.styles !== undefined && typeof o.styles !== 'boolean') return true;", ''],
  ['styles false opts out', 'if (styles !== false && env.page) {', 'if (env.page) {'],
  ['styles are on by default', 'if (styles !== false && env.page) {', 'if (styles === true && env.page) {'],
  ['styles true mirrors', 'if (styles !== false && env.page) {', 'if (styles === undefined && env.page) {'],
  ['the styles option is read', 'return makeSurface(env, id, options.host, win, options.styles);',
    'return makeSurface(env, id, options.host, win);'],
  ['styles is not sent', 'if (slot) args.slot = slot;',
    'if (slot) args.slot = slot; if (options.styles !== undefined) args.styles = options.styles;'],
  ['limit_reached reaches the page', "'claim_failed', 'limit_reached'];", "'claim_failed'];"],
  ['the slot id is sent', 'if (slot) args.slot = slot;', ''],
  ['only the slot host reads a slot', "const slot = options.host === 'slot' ? slotOf(options.target) : null;",
    'const slot = options.target ? slotOf(options.target) : null;'],
  ['a slot without an id is refused', "if (options.host === 'slot' && !slot) throw surfaceError('bad_options');", ''],
  ['the target is an element', 'el.nodeType !== 1 || ', ''],
  ['the target has attributes', "typeof el.getAttribute !== 'function' || ", ''],
  ['the target is in the document', ' || el.isConnected === false', ''],
  ['the target is mounted', "if (el.getAttribute('despia-ui-state') !== 'mounted') return null;", ''],
  ['the plain slot attribute wins', "let id = el.getAttribute('despia-ui-slot');", 'let id = null;'],
  ['the data- alias names a slot', "if (id === null) id = el.getAttribute('data-despia-ui-slot');", ''],
  ['the target is read in turn', 'const run = surfaceQueue.then(() => openOneSurface(env, options));',
    'const now = { ...options }; const t = now.target; if (t && t.getAttribute) { const kept = {}; for (const n of '
    + "['despia-ui-state', 'despia-ui-slot', 'data-despia-ui-slot']) kept[n] = t.getAttribute(n); now.target = { nodeType: t.nodeType, "
    + 'isConnected: t.isConnected, getAttribute: (n) => kept[n] }; } const run = surfaceQueue.then(() => openOneSurface(env, now));'],
  ['bad options are refused', 'if (badSurfaceOptions(options)) return', 'if (false) return'],
  ['outside the app is unsupported', "if (env.platform === 'web') return Promise.reject(surfaceError('unsupported'));", ''],
  ['unknown codes become claim_failed', "SURFACE_CODES.indexOf(code) >= 0 ? code : 'claim_failed'", 'code'],
  ['android codes reach the page', 'call.reject(surfaceError(reply.code));', 'call.reject(surfaceError());'],
  ['ios codes reach the page', 'throw surfaceError(e && e.message, e);', 'throw e;'],
  ['android refusals reject', 'if (reply.ok) call.resolve({});', 'if (true) call.resolve({});'],
  ['detent is sent', 'if (options.detent !== undefined) args.detent = options.detent;', ''],
  ['edge is sent', 'if (options.edge !== undefined) args.edge = options.edge;', ''],
  ['token differs from id', 'const token = env.random();', 'const token = id;'],
  ['ids are long enough', 'new Uint8Array(16)', 'new Uint8Array(4)'],
  ['expect comes first', "await env.send('surface.expect', args);", "env.send('surface.expect', args).catch(() => {});"],
  ['nothing is awaited before window.open', 'let win = null;', 'let win = null; await new Promise((r) => setTimeout(r, 0));'],
  ['ios finds the window by name', "env.platform === 'ios' ? 'despia-surface-' + id : '_blank'", "'_blank'"],
  ['no window is a failure', "if (!win) throw surfaceError('claim_failed');", 'if (!win) return null;'],
  ['the token is written', 'win.document.documentElement.dataset.despiaSurface = token;', ''],
  ['the app confirms before resolve', "await env.send('surface.confirm', { id: id });", "env.send('surface.confirm', { id: id }).catch(() => {});"],
  ['a failed window is closed', 'try { if (win) win.close(); }', 'try { }'],
  ['a failed open disarms', "env.send('surface.close', { id: id }).catch(() => {}); // disarm", ''],
  ['one open at a time', 'const run = surfaceQueue.then(() => openOneSurface(env, options));', 'const run = openOneSurface(env, options);'],
  ['a failure does not block', 'surfaceQueue = run.catch(() => {});', 'surfaceQueue = run;'],
  ['one channel per page', 'surfaceEnv = env; // one reply listener per page', 'return openOneSurface(env, options);'],
  ['close fires once', 'if (closed) return;', ''],
  ['close tells the app', "if (tellNative) env.send('surface.close', { id: id }).catch(() => {});", ''],
  ['a host close does not tell the app', 'then(() => gone(false)', 'then(() => gone(true)'],
  ['a host close is watched', 'env.whenClosed(id).then(() => gone(false), () => {});', ''],
  ['close closes the window', 'try { win.close(); }', 'try { }'],
  ['close fires the event', "surface.dispatchEvent(new pageWin.Event('close'));", ''],
  ['the gesture is sent', "if (typeof tap === 'boolean') args.gesture = tap;", ''],
  ['no gesture where the engine cannot tell', 'return activation ? !!activation.isActive : undefined;', 'return !!(activation && activation.isActive);'],
  ['no gesture on iOS', "const tap = env.platform === 'android' ? env.userActivation() : undefined;", 'const tap = env.userActivation();'],
  ['the gesture is read right before the send', 'const run = surfaceQueue.then(() => openOneSurface(env, options));',
    'const early = env.userActivation(); const run = surfaceQueue.then(() => openOneSurface({ ...env, userActivation: () => early }, options));'],
  ['a failed claim is named', "surfaceWarn('despia.surface: claim failed.", "String('despia.surface: claim failed."],
  ['named on Android only', "if (env.platform === 'android' && surfaceError(e && e.code).code === 'claim_failed') {", "if (surfaceError(e && e.code).code === 'claim_failed') {"],
  ['only a claim failure is named', "if (env.platform === 'android' && surfaceError(e && e.code).code === 'claim_failed') {", "if (env.platform === 'android') {"],
  ['a page window.surface is still read', "if (value === undefined || value === surfaceApi) return surfaceApi;", 'return surfaceApi;'],
  ['an unset window.surface gives the API', "if (value === undefined || value === surfaceApi) return surfaceApi;", 'if (value === surfaceApi) return surfaceApi;'],
  ['the API itself is not a page value', "if (value === undefined || value === surfaceApi) return surfaceApi;", 'if (value === undefined) return surfaceApi;'],
  ['open is carried', "Object.defineProperty(value, 'open', { value: open, writable: true, configurable: true });", ''],
  ['the carried open is hidden', "{ value: open, writable: true, configurable: true }", '{ value: open, writable: true, configurable: true, enumerable: true }'],
  ['the page can reuse the name', "{ value: open, writable: true, configurable: true }", '{ value: open, configurable: true }'],
  ['a page open is not replaced', "if ('open' in value) return value.open === open;", ''],
  ['a refusing value does not throw', "return false; // a primitive or null, a value that takes no new property, or another origin's window", 'throw e;'],
  ['the alias has a notice', "notice('alias', ", "String('alias', "],
  ['a collision has a notice', "notice('collision', ", "String('collision', "],
  ['each notice once', 'if (noticed[kind]) return;', ''],
  // in the package's own entry (index.js, built), not the layer
  ['assignment still works', 'if (typeof prop === \'string\') assigned.add(prop);', '', 'index'],
];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'despia-surface-'));
const copy = path.join(dir, 'shim.js');
const indexCopy = path.join(dir, 'index.js');
const problems = [];
try {
  for (const [rule, text, replacement, where] of rules) {
    const from = where === 'index' ? indexSource : source;
    if (from.split(text).length !== 2) {
      problems.push(rule + ': its text is not in ' + (where === 'index' ? 'index.js' : 'the shim') + ' exactly once');
      continue;
    }
    fs.writeFileSync(where === 'index' ? indexCopy : copy, from.replace(text, () => replacement));
    const env = { ...process.env, NODE_TEST_CONTEXT: undefined };
    if (where === 'index') env.SURFACE_TARGET = indexCopy; else env.SURFACE_SHIM = copy;
    const run = spawnSync(process.execPath, ['--test-reporter=tap', path.join(__dirname, 'surface.test.js')],
      { env, encoding: 'utf8', timeout: 60000 });
    if (run.status === 0) problems.push(rule + ': removed, and the tests still pass');
    else if (!/^not ok /m.test(run.stdout || '')) problems.push(rule + ': the run broke without a failing test');
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(rules.length + ' rules removed one at a time, each caught');
