// Shared by the React, Preact and Alpine element adapters: write component properties onto an element, once per change,
// and again through the class's accessors when the element class is defined after the element exists.
import { ELEMENTS } from './elements.table.mjs';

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

// A property set before the element class is defined becomes an own property that hides the class's accessor.
// Once the tag is defined the own value is removed and set again through the accessor.
export function upgradeOwnProperties(el, names) {
  names.forEach((name) => {
    if (Object.prototype.hasOwnProperty.call(el, name)) {
      const value = el[name];
      delete el[name];
      el[name] = value;
    }
  });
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

// For frameworks that write properties themselves (Solid `prop:`, Alpine `x-effect`): when a tag is defined after
// elements of it were written, the values sit as own properties that hide the class's accessors. Once the tag is
// defined, move them through the accessors on every such element in the document (not inside a shadow root, and not
// one that is detached at that moment). Waits passively; defines nothing.
let watching = false;
export function upgradeWhenDefined() {
  if (watching || typeof customElements === 'undefined' || typeof document === 'undefined') return;
  watching = true;
  Object.keys(BY_TAG).forEach((tag) => {
    if (customElements.get(tag)) return;
    customElements.whenDefined(tag).then(() => {
      document.querySelectorAll(tag).forEach((el) => upgradeOwnProperties(el, BY_TAG[tag]));
    });
  });
}
