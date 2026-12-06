// despia-native/solid
import { createEffect, createSignal, onCleanup } from 'solid-js';
import * as web from 'solid-js/web';
import { createSurfaceController } from './core.mjs';
import { upgradeWhenDefined } from './elements.write.mjs';

// Component elements need no runtime in Solid: <despia-maps-view prop:markers={rows} on:maptap={fn} /> is plain Solid.
// The types come from solid.d.mts. A tag defined after its elements were written still gets their values (see elements.write.mjs).
upgradeWhenDefined();

// An accessor of the surface, or null while closed. Draw into it with <Portal mount={surface.document.body}>.
// options: an object, or an accessor of one.
export function useSurface(options) {
  const [surface, setSurface] = createSignal(null);
  const controller = createSurfaceController((value) => {
    // Solid listens for onClick and the like on the page's document only; the surface needs its own.
    if (value) web.delegateEvents(Array.from(web.DelegatedEvents), value.document);
    setSurface(() => value);
  });
  createEffect(() => controller.update(typeof options === 'function' ? options() : options));
  onCleanup(() => controller.destroy());
  return surface;
}
