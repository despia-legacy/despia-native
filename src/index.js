'use strict';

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
