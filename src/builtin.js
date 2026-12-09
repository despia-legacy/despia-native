'use strict';

// The built-in layer: the `despia` object the app injects into every page (convert SPEC section 17, 20). When it is there,
// this package is a window onto it: a read of a member the built-in layer holds returns that member itself, so a call, an
// event subscription or a DespiaError behaves exactly as on a page that never imported the package. This module never calls
// native code and never reads a transport; it only hands back the injected object.

// Members the package keeps for itself: its own words about where the page runs, the element helpers, the surface helper
// and the pieces of the old form. Everything else the built-in layer holds is read from the built-in layer.
const OWN = ['isNative', 'platform', 'ui', 'module', 'surface', 'LIMITS', 'legacy', 'jobs', 'bridge', 'ready'];

function isObjectLike(value) {
  return value !== null && (typeof value === 'object' || typeof value === 'function');
}

// The built-in layer of this page, or undefined (a browser, an app without it, or window.despia is this package itself).
function builtinLayer(getSelf) {
  if (typeof window === 'undefined') return undefined;
  let d;
  try { d = window.despia; } catch (e) { return undefined; }
  if (!isObjectLike(d) || d === getSelf()) return undefined;
  try {
    if (typeof d.version !== 'string' || typeof d.on !== 'function') return undefined;
  } catch (e) {
    return undefined;
  }
  return d;
}

function isOwn(prop) {
  return OWN.indexOf(prop) !== -1;
}

module.exports = { builtinLayer, isOwn, OWN };
