'use strict';

// A just-enough React for the hook tests: one mounted component at a time, hooks kept in slots, effects run on mount and
// whenever their dependencies change, cleanups on change and unmount. Not React; it only drives the DCA8 hooks without a DOM.

let current = null;

function slot() {
  const c = current;
  const i = c.index++;
  return { c, i };
}

function useState(initial) {
  const { c, i } = slot();
  if (!(i in c.slots)) c.slots[i] = { value: typeof initial === 'function' ? initial() : initial };
  const s = c.slots[i];
  return [s.value, (next) => { s.value = typeof next === 'function' ? next(s.value) : next; c.dirty = true; }];
}

function useRef(initial) {
  const { c, i } = slot();
  if (!(i in c.slots)) c.slots[i] = { current: initial };
  return c.slots[i];
}

function same(a, b) {
  return a && b && a.length === b.length && a.every((x, n) => Object.is(x, b[n]));
}

function useEffect(fn, deps) {
  const { c, i } = slot();
  const s = c.slots[i] || (c.slots[i] = { deps: undefined, cleanup: null, ran: false });
  if (!s.ran || !deps || !same(deps, s.deps)) {
    c.effects.push(() => {
      if (typeof s.cleanup === 'function') s.cleanup();
      s.cleanup = fn() || null;
    });
    s.deps = deps;
    s.ran = true;
  }
}

function useCallback(fn, deps) {
  const { c, i } = slot();
  const s = c.slots[i];
  if (s && same(deps, s.deps)) return s.fn;
  c.slots[i] = { fn, deps };
  return fn;
}

function mount(component) {
  const c = { slots: {}, index: 0, effects: [], dirty: false, result: undefined, props: undefined };
  function render(props) {
    c.props = props;
    do {
      c.dirty = false;
      c.index = 0;
      current = c;
      try { c.result = component(c.props); } finally { current = null; }
    } while (c.dirty && false);
    const effects = c.effects.splice(0);
    effects.forEach((e) => e());
    return c.result;
  }
  return {
    render,
    rerender: (props) => render(props),
    // Re-render after state changes the way React would, until no state is dirty.
    settle() { let n = 0; while (c.dirty && n++ < 10) render(c.props); return c.result; },
    unmount() { Object.keys(c.slots).forEach((k) => { const s = c.slots[k]; if (s && typeof s.cleanup === 'function') s.cleanup(); }); }
  };
}

module.exports = { useState, useRef, useEffect, useCallback, mount, createElement: () => null, forwardRef: (f) => f, useLayoutEffect: useEffect, useSyncExternalStore: (sub, get) => get() };
