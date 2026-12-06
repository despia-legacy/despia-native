// Shared by the React, Preact and Alpine element adapters: write component properties onto an element, once per change,
// and again through the class's accessors when the element class is defined after the element exists.
import { ELEMENTS } from './elements.table.mjs';
import { upgradeOwnProperties, watchLateElements } from './elements.upgrade.mjs';

const BY_TAG = {};
Object.keys(ELEMENTS).forEach((name) => { BY_TAG[ELEMENTS[name].tag] = ELEMENTS[name].props; });

// The property names of a component tag, or null for any other tag.
export function propsOf(tag) { return BY_TAG[tag] || null; }

// An attribute-style name (`maptype`, `map-type`) to the declared property (`mapType`); unknown names stay as they are.
export function propName(tag, name) {
  const wanted = name.toLowerCase().replace(/-/g, '');
  const props = BY_TAG[tag] || [];
  for (let i = 0; i < props.length; i++) if (props[i].toLowerCase() === wanted) return props[i];
  return name;
}

// The names whose value is set (not undefined): pass them as `previous` on the next write.
export function setNames(values) { return Object.keys(values).filter((name) => values[name] !== undefined); }

// Writes `values` (name to value) onto the element, only what changed, so the native side sees one update. A name in
// `previous` (written before) whose value is undefined now is reset to undefined, so the native side drops the old value.
// If the tag is not defined yet, the write is repeated through the class's accessors once it is. Returns a function that
// cancels that pending late write.
export function writeProps(el, tag, values, previous) {
  const names = Object.keys(values);
  const gone = (previous || []).filter((name) => values[name] === undefined);
  const write = () => {
    names.forEach((name) => { if (values[name] !== undefined && el[name] !== values[name]) el[name] = values[name]; });
    gone.forEach((name) => { if (el[name] !== undefined) el[name] = undefined; });
  };
  write();
  if (typeof customElements !== 'undefined' && !customElements.get(tag)) {
    let stale = false;
    customElements.whenDefined(tag).then(() => { if (!stale) { upgradeOwnProperties(el, names); write(); } });
    return () => { stale = true; };
  }
  return () => {};
}

// Solid `prop:` and Alpine `x-effect` write properties themselves; this watcher (from NC21's elements.upgrade.mjs) moves their
// own-property values through the accessors when a tag is defined late.
export { watchLateElements };
