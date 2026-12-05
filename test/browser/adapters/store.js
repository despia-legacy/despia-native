// A plain external store, for the stacks that read one: vanilla, React, Preact and Lit.
export function createStore() {
  let state = { count: 0, items: [], name: '' };
  const listeners = new Set();
  const set = (next) => { state = Object.assign({}, state, next); listeners.forEach((fn) => fn()); };
  return {
    get: () => state,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    add: () => set({ count: state.count + 1, items: state.items.concat(state.count + 1) }),
    setName: (name) => set({ name: name })
  };
}
