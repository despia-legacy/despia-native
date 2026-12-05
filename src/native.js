'use strict';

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
