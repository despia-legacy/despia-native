// despia-native/alpine
// Alpine.plugin(surface), then: <template x-surface="{ host: 'sheet', open: show }"><div>...</div></template>
// The template's single element is moved into the surface and keeps the scope around the template.
import { createSurfaceController } from './core.mjs';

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
