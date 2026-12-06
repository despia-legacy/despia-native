// despia-native/alpine
// Alpine.plugin(surface), then: <template x-surface="{ host: 'sheet', open: show }"><div>...</div></template>
// The template's single element is moved into the surface and keeps the scope around the template.
import { createSurfaceController } from './core.mjs';
import { propName, upgradeWhenDefined, writeProps } from './elements.write.mjs';

upgradeWhenDefined(); // x-effect="$el.markers = rows" keeps working when the tag is defined after the element

export default function surface(Alpine) {
  Alpine.directive('surface', (el, { expression }, { effect, evaluateLater, cleanup }) => {
    if (el.tagName.toLowerCase() !== 'template' || el.content.children.length !== 1) {
      console.warn('x-surface needs a <template> with one root element.', el);
      return;
    }
    const evaluate = evaluateLater(expression);
    let node = null;
    const remove = () => {
      if (!node) return;
      const old = node;
      node = null;
      Alpine.mutateDom(() => {
        Alpine.destroyTree(old);
        old.remove();
      });
    };
    const controller = createSurfaceController((value) => {
      remove();
      if (!value) return;
      node = el.content.cloneNode(true).firstElementChild;
      node._x_teleportBack = el; // scope, $refs and $root resolve through the template, as with x-teleport
      el._x_teleport = node;
      Alpine.addScopeToNode(node, { $surface: value }, el);
      Alpine.mutateDom(() => {
        value.document.body.appendChild(node);
        Alpine.initTree(node);
      });
    });
    effect(() => evaluate((value) => controller.update(value)));
    cleanup(() => {
      controller.destroy();
      remove();
    });
  });
}

export { surface };

// Alpine.plugin(elements), then <despia-maps-view x-prop:markers="rows" x-on:maptap="pick($event.detail)">.
// The documented form `x-effect="$el.markers = rows"` needs no plugin; x-prop is the same write, once per change and
// safe when the element class is defined after the element.
export function elements(Alpine) {
  Alpine.directive('prop', (el, { value, expression }, { effect, evaluateLater, cleanup }) => {
    if (!value) { console.warn('x-prop needs a property name: x-prop:markers="rows".', el); return; }
    const name = propName(el.localName, value);
    const evaluate = evaluateLater(expression);
    let cancel = () => {};
    let was = [];
    effect(() => evaluate((next) => {
      cancel();
      cancel = writeProps(el, el.localName, { [name]: next }, was); // undefined after a value resets it
      was = next === undefined ? [] : [name];
    }));
    cleanup(() => cancel());
  });
}
