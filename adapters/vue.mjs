// despia-native/vue
import { onScopeDispose, shallowRef, toValue, watchEffect } from 'vue';
import { createSurfaceController } from './core.mjs';
import { watchLateElements } from './elements.upgrade.mjs';

// A ref holding the surface, or null while closed. Draw into it with <Teleport :to="surface.document.body">.
// options: an object (plain or reactive), a ref or a getter.
export function useSurface(options) {
  const surface = shallowRef(null);
  const controller = createSurfaceController((value) => { surface.value = value; });
  watchEffect(() => controller.update(toValue(options)));
  onScopeDispose(() => controller.destroy());
  return surface;
}

// For `compilerOptions.isCustomElement` in the Vue compiler or the Vite plugin.
export function isDespiaElement(tag) {
  return typeof tag === 'string' && tag.startsWith('despia-');
}

// app.use(DespiaElements). An array or object bound with `.prop` before the element class is defined (`:markers.prop="rows"`)
// is applied through the class's accessor once the class is defined.
export const DespiaElements = {
  install() { watchLateElements(); }
};
