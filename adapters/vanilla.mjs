// despia-native/vanilla
import { createSurfaceController } from './core.mjs';

export function mountSurface(options, render) {
  let current = null;
  let cleanup = null;
  const controller = createSurfaceController((surface) => {
    if (cleanup) { const done = cleanup; cleanup = null; done(); }
    if (current && !surface) current.document.body.textContent = '';
    current = surface;
    if (surface && render) {
      const result = render(surface);
      if (typeof result === 'function') cleanup = result;
    }
  });
  controller.update(options);
  return {
    get surface() { return current; },
    update: controller.update,
    destroy: controller.destroy
  };
}
