'use strict';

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
