// despia-native/vue
import { onScopeDispose, shallowRef, toValue, watchEffect } from 'vue';
import { createSurfaceController } from './core.mjs';

// A ref holding the surface, or null while closed. Draw into it with <Teleport :to="surface.document.body">.
// options: an object (plain or reactive), a ref or a getter.
export function useSurface(options) {
  const surface = shallowRef(null);
  const controller = createSurfaceController((value) => { surface.value = value; });
  watchEffect(() => controller.update(toValue(options)));
  onScopeDispose(() => controller.destroy());
  return surface;
}
