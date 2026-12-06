// Shared by despia-native/angular, /lit and /qwik: component elements get their properties as properties.
// An element whose tag is not defined yet is a plain HTMLElement, so a property written to it becomes an own value
// that hides the class's accessor once the class is defined. When the tag is defined the own value is removed and
// set again through the accessor.
import { ELEMENTS } from './elements.table.mjs';

export function upgradeOwnProperties(el, names) {
  names.forEach((name) => {
    if (Object.prototype.hasOwnProperty.call(el, name)) {
      const value = el[name];
      delete el[name];
      el[name] = value;
    }
  });
}

// Writes the values that differ; undefined means "not given".
export function writeProperties(el, values) {
  Object.keys(values).forEach((name) => {
    if (values[name] !== undefined && el[name] !== values[name]) el[name] = values[name];
  });
}

const defined = (tag) => typeof customElements === 'undefined' || Boolean(customElements.get(tag));

/** Sets properties on a component element from a browser-only place such as useVisibleTask$, also when its class comes later. */
export function setDespiaProps(el, props) {
  writeProperties(el, props);
  const tag = el.localName;
  if (!defined(tag)) {
    customElements.whenDefined(tag).then(() => {
      upgradeOwnProperties(el, Object.keys(props));
      writeProperties(el, props);
    });
  }
}

function upgradeTree(root, tag, names) {
  root.querySelectorAll(tag).forEach((el) => upgradeOwnProperties(el, names));
  root.querySelectorAll('*').forEach((el) => { if (el.shadowRoot) upgradeTree(el.shadowRoot, tag, names); });
}

let registered = false;

/** Once per page: when a component tag gets its class, the elements of that tag already in the page (also inside open shadow roots) are upgraded. */
export function registerDespiaElements() {
  if (registered || typeof customElements === 'undefined' || typeof document === 'undefined') return;
  registered = true;
  Object.keys(ELEMENTS).forEach((name) => {
    const spec = ELEMENTS[name];
    if (!defined(spec.tag)) customElements.whenDefined(spec.tag).then(() => upgradeTree(document, spec.tag, spec.props));
  });
}
