// Shared by despia-native/vue and /svelte. A property written to a component element before its class is defined
// becomes an own property that hides the class's accessor. When the tag is defined the own value is removed and set
// again through the accessor, for the elements already in the document.
import { ELEMENTS } from './elements.table.mjs';

export function watchLateElements() {
  if (typeof customElements === 'undefined' || typeof document === 'undefined') return () => {};
  let stopped = false;
  Object.values(ELEMENTS).forEach(({ tag, props }) => {
    if (customElements.get(tag)) return;
    customElements.whenDefined(tag).then(() => {
      if (stopped) return;
      document.querySelectorAll(tag).forEach((el) => {
        props.forEach((name) => {
          if (Object.prototype.hasOwnProperty.call(el, name)) {
            const value = el[name];
            delete el[name];
            el[name] = value;
          }
        });
      });
    });
  });
  return () => { stopped = true; };
}
