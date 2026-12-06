// despia-native/svelte (Svelte 5)
import { mount, unmount } from 'svelte';
import { readable } from 'svelte/store';
import { createSurfaceController } from './core.mjs';
import { watchLateElements } from './elements.upgrade.mjs';

// A store of the surface, or null while closed. It is open while it has a subscriber.
// options: an object, or a store of one.
export function useSurface(options) {
  return readable(null, (set) => {
    const controller = createSurfaceController(set);
    let off = null;
    if (options && typeof options.subscribe === 'function') off = options.subscribe((value) => controller.update(value));
    else controller.update(options);
    return () => {
      if (off) off();
      controller.destroy();
    };
  });
}

// Svelte has no portal: this mounts a component into each surface the store holds, so its event handlers
// are attached there. Pass { context: getAllContexts() } to share the caller's context. Returns stop().
export function renderInSurface(surface, component, options = {}) {
  let instance = null;
  let current = null;
  const remove = () => {
    if (!instance) return;
    const old = instance;
    instance = null;
    unmount(old);
  };
  const off = surface.subscribe((value) => {
    if (value === current) return;
    remove();
    current = value;
    if (value) instance = mount(component, Object.assign({}, options, { target: value.document.body }));
  });
  return () => {
    remove();
    off();
  };
}

// Call once at start. A property that Svelte writes before an element class is defined is applied through the
// class's accessor once the class is defined.
export function watchDespiaElements() {
  return watchLateElements();
}
