// Shared by despia-native/vue and /svelte. A property written to a component element before its class is defined
// becomes an own property that hides the class's accessor. When the tag is defined the own value is removed and set
// again through the accessor, for the elements in the document and inside its open shadow roots when the class is defined (not for
// elements detached then, such as a <KeepAlive> cache, or inside a closed shadow root).
import { ELEMENTS } from './elements.table.mjs';

// A property set before the element class is defined becomes an own property that hides the class's accessor.
// Once the tag is defined the own value is removed and set again through the accessor. Shared by the React wrapper.
export function upgradeOwnProperties(el, props) {
  props.forEach((name) => {
    if (Object.prototype.hasOwnProperty.call(el, name)) {
      const value = el[name];
      delete el[name];
      el[name] = value;
    }
  });
}

function upgradeTree(root, tag, props) {
  root.querySelectorAll(tag).forEach((el) => upgradeOwnProperties(el, props));
  root.querySelectorAll('*').forEach((el) => { if (el.shadowRoot) upgradeTree(el.shadowRoot, tag, props); });
}

export function watchLateElements() {
  if (typeof customElements === 'undefined' || typeof document === 'undefined') return () => {};
  let stopped = false;
  Object.values(ELEMENTS).forEach(({ tag, props }) => {
    if (customElements.get(tag)) return;
    customElements.whenDefined(tag).then(() => {
      if (stopped) return;
      upgradeTree(document, tag, props);
    });
  });
  return () => { stopped = true; };
}
