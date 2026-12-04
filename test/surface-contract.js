// What the app sees of a surface open: every message on its channel, the window calls, the token and the console.
// test/fixtures/surface-contract.json records it for each case. The page module in the convert repository
// (tools/ui-components/surface/surface-open.js) and this package must both produce exactly that.
// This file has no dependencies, so it can be copied next to either implementation.
//
//   node surface-contract.js --check <surface-open.js> [fixture.json]   the page module still produces the fixture
//   node surface-contract.js --write <surface-open.js> <commit>         generate the fixture from the page module
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const FIXTURE = path.join(__dirname, 'fixtures', 'surface-contract.json');
const tick = () => new Promise((resolve) => setImmediate(resolve));

function cases() {
  const list = [];
  const activations = [['no userActivation', null], ['userActivation active', true], ['userActivation inactive', false]];
  for (const platform of ['android', 'ios']) {
    for (const [label, userActivation] of activations) {
      const base = { platform, userActivation, options: { host: 'sheet' } };
      list.push({ name: platform + ', ' + label + ': open', ...base });
      list.push({ name: platform + ', ' + label + ': claim_failed at confirm', ...base,
        refuse: { 'surface.confirm': 'claim_failed' } });
    }
    const plain = { platform, userActivation: true, options: { host: 'sheet', detent: 'half' } };
    list.push({ name: platform + ': claim_failed at expect', ...plain, refuse: { 'surface.expect': 'claim_failed' } });
    list.push({ name: platform + ': no window', ...plain, noWindow: true });
    list.push({ name: platform + ': forbidden_origin', ...plain, refuse: { 'surface.expect': 'forbidden_origin' } });
    list.push({ name: platform + ': closed by the page', ...plain, then: 'close' });
    list.push({ name: platform + ': closed by the host', ...plain, then: 'host-close' });
    list.push({ name: platform + ': drawer with an edge', platform, userActivation: null,
      options: { host: 'drawer', edge: 'end' } });
  }
  return list.concat(hostCases());
}

// Host options. A case's `target` describes the element passed as options.target.
function hostCases() {
  const list = [];
  const mounted = { 'despia-ui-state': 'mounted', 'despia-ui-slot': 'card' };
  for (const platform of ['android', 'ios']) {
    const add = (name, options, extra) =>
      list.push({ name: platform + ': ' + name, platform, userActivation: null, options, ...extra });
    add('drawer without an edge', { host: 'drawer' });
    add('drawer at the start, layer 2', { host: 'drawer', edge: 'start', layer: 2 });
    add('full sheet, layer 0', { host: 'sheet', detent: 'full', layer: 0 });
    add('sheet with an edge it does not use', { host: 'sheet', edge: 'start' });
    add('sheet with a target it does not use', { host: 'sheet' }, { target: { attributes: mounted } });
    add('slot', { host: 'slot' }, { target: { attributes: mounted } });
    add('slot named by the data- alias, layer 1', { host: 'slot', layer: 1 },
      { target: { attributes: { 'despia-ui-state': 'mounted', 'data-despia-ui-slot': 'card' } } });
    add('slot released by the host', { host: 'slot' }, { target: { attributes: mounted }, then: 'host-close' });
    add('slot, element not mounted', { host: 'slot' },
      { target: { attributes: { 'despia-ui-state': 'pending', 'despia-ui-slot': 'card' } } });
    add('slot, element without a slot id', { host: 'slot' }, { target: { attributes: { 'despia-ui-state': 'mounted' } } });
    add('slot, element out of the document', { host: 'slot' }, { target: { attributes: mounted, isConnected: false } });
    add('slot without a target', { host: 'slot' });
    add('unknown detent', { host: 'sheet', detent: 'tall' });
    add('unknown edge', { host: 'drawer', edge: 'left' });
    add('negative layer', { host: 'sheet', layer: -1 });
    add('fractional layer', { host: 'sheet', layer: 1.5 });
    add('limit_reached', { host: 'sheet' }, { refuse: { 'surface.expect': 'limit_reached' } });
  }
  return list;
}

function element({ attributes, isConnected = true }) {
  return { nodeType: 1, isConnected, getAttribute: (name) => name in attributes ? attributes[name] : null };
}

// Plays one case. `load(window, warn)` returns the implementation's open function for that page.
// Random bytes are fixed: the nth call of crypto.getRandomValues fills with the byte n.
async function play(load, c) {
  const log = [];
  const warnings = [];
  const refuse = c.refuse || {};
  let random = 0;
  let win = null;
  let hostClose = () => {};
  const window = {
    navigator: c.userActivation === null ? {} : { userActivation: { isActive: c.userActivation } },
    crypto: { getRandomValues: (bytes) => bytes.fill(++random) },
    open(url, target) {
      log.push({ 'window.open': [url, target] });
      if (c.noWindow) return null;
      win = { closed: false, close() { this.closed = true; }, document: { documentElement: { dataset: {} } } };
      return win;
    },
  };
  function receive(message, ok, no) {
    if (message.action === 'surface.confirm') {
      log.push({ 'data-despia-surface': win.document.documentElement.dataset.despiaSurface });
    }
    log.push({ message });
    if (message.action === 'surface.watch') hostClose = ok;
    else if (refuse[message.action]) no(refuse[message.action]);
    else ok();
  }
  if (c.platform === 'ios') {
    // messageHandlers.despiaSurface: postMessage(object) resolves, or rejects with the code as its message
    window.webkit = { messageHandlers: { despiaSurface: {
      postMessage: (message) => new Promise((resolve, reject) =>
        receive({ ...message }, () => resolve(true), (code) => reject(new Error(code)))),
    } } };
  } else {
    // __despiaSurfaceNative: postMessage(JSON string); replies arrive on onmessage as JSON {call, ok, code?}
    const channel = {
      postMessage(text) {
        const message = JSON.parse(text);
        const reply = (extra) => setImmediate(() => channel.onmessage({ data: JSON.stringify({ call: message.call, ...extra }) }));
        receive(message, () => reply({ ok: true }), (code) => reply({ ok: false, code }));
      },
    };
    window.__despiaSurfaceNative = channel;
  }

  const open = load(window, (text) => warnings.push(String(text)));
  let result = 'ok';
  let surface = null;
  try {
    surface = await open(c.target ? { ...c.options, target: element(c.target) } : { ...c.options });
  } catch (e) {
    result = e.code;
  }
  let closeEvents = 0;
  if (surface) surface.addEventListener('close', () => closeEvents++);
  if (surface && c.then === 'close') surface.close();
  if (c.then === 'host-close') hostClose();
  for (let i = 0; i < 4; i++) await tick();
  return JSON.parse(JSON.stringify({ log, result, warnings, windowClosed: win ? win.closed : null, closeEvents }));
}

// The page module of the convert repository, as a `load` function.
function pageModule(file) {
  const make = require(path.resolve(file));
  return (window, warn) => {
    console.warn = warn;
    const api = make(make.browserEnv(window));
    return (options) => api.open(options);
  };
}

async function record(load) {
  const out = [];
  for (const c of cases()) out.push({ ...c, expected: await play(load, c) });
  return out;
}

module.exports = { cases, play, FIXTURE };

if (require.main === module) {
  const [mode, file, extra] = process.argv.slice(2);
  const warn = console.warn;
  (async () => {
    assert.ok((mode === '--check' || mode === '--write') && file, 'usage: --check|--write <surface-open.js>');
    const recorded = await record(pageModule(file));
    console.warn = warn;
    if (mode === '--write') {
      assert.ok(extra, '--write needs the commit the page module comes from');
      const source = { file: 'tools/ui-components/surface/surface-open.js', commit: extra };
      fs.writeFileSync(FIXTURE, JSON.stringify({ source, cases: recorded }, null, 1) + '\n');
      console.log('wrote ' + recorded.length + ' cases');
      return;
    }
    const fixture = JSON.parse(fs.readFileSync(extra || FIXTURE, 'utf8'));
    assert.deepStrictEqual(recorded, fixture.cases);
    console.log(recorded.length + ' cases match');
  })().catch((e) => { console.error(e.message || e); process.exit(1); });
}
