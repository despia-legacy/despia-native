'use strict';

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
