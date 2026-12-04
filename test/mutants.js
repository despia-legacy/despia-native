// Removes each rule of despia.surface from a copy of index.js and requires test/surface.test.js to fail.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');

// [rule, text in index.js, replacement]
const rules = [
  ['options must be an object', "if (!o || typeof o !== 'object') return true;", 'if (!o) return true;'],
  ['host is one of three', "if (o.host !== 'sheet' && o.host !== 'drawer' && o.host !== 'slot') return true;", ''],
  ['slot needs a target', "if (o.host === 'slot' && !o.target) return true;", ''],
  ['detent is a string', "if (o.detent !== undefined && typeof o.detent !== 'string') return true;", ''],
  ['edge is start or end', "return o.edge !== undefined && o.edge !== 'start' && o.edge !== 'end';", 'return false;'],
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
  ['close fires the event', "surface.dispatchEvent(new Event('close'));", ''],
  ['the gesture is sent', "if (typeof tap === 'boolean') args.gesture = tap;", ''],
  ['no gesture where the engine cannot tell', 'return activation ? !!activation.isActive : undefined;', 'return !!(activation && activation.isActive);'],
  ['no gesture on iOS', "const tap = env.platform === 'android' ? env.userActivation() : undefined;", 'const tap = env.userActivation();'],
  ['the gesture is read right before the send', 'const run = surfaceQueue.then(() => openOneSurface(env, options));',
    'const early = env.userActivation(); const run = surfaceQueue.then(() => openOneSurface({ ...env, userActivation: () => early }, options));'],
  ['a failed claim is named', "console.warn('despia.surface: claim failed.", "String('despia.surface: claim failed."],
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
  ['assignment still works', "Object.defineProperty(despiaFunction, 'surface', { value, enumerable: true, writable: true, configurable: true });", ''],
];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'despia-surface-'));
const copy = path.join(dir, 'index.js');
const problems = [];
try {
  for (const [rule, text, replacement] of rules) {
    if (source.split(text).length !== 2) {
      problems.push(rule + ': its text is not in index.js exactly once');
      continue;
    }
    fs.writeFileSync(copy, source.replace(text, () => replacement));
    const run = spawnSync(process.execPath, ['--test-reporter=tap', path.join(__dirname, 'surface.test.js')],
      { env: { ...process.env, SURFACE_TARGET: copy, NODE_TEST_CONTEXT: undefined }, encoding: 'utf8', timeout: 60000 });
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
