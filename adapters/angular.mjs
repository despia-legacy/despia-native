// despia-native/angular
// Plain functions with no decorators, to be called in an injection context (a field or the constructor).
import { CUSTOM_ELEMENTS_SCHEMA, DestroyRef, ViewContainerRef, effect, inject, signal, untracked } from '@angular/core';
import { createSurfaceController } from './core.mjs';
import { registerDespiaElements } from './elements.props.mjs';

// Component elements are custom elements: the component or module lists CUSTOM_ELEMENTS_SCHEMA in `schemas`, so `[markers]` and
// `(maptap)` bind to them. The ahead-of-time compiler reads `schemas` statically and accepts only the symbol imported from
// '@angular/core' there; DESPIA_ELEMENTS_SCHEMA is the same value for code the compiler does not read (TestBed, JIT).
// Importing this module also upgrades elements whose class is defined after they were drawn.
export const DESPIA_ELEMENTS_SCHEMA = CUSTOM_ELEMENTS_SCHEMA;
registerDespiaElements();

// A signal of the surface, or null while closed. options: an object, or a function of signals.
export function injectSurface(options) {
  const surface = signal(null);
  const controller = createSurfaceController((value) => surface.set(value));
  effect(() => controller.update(typeof options === 'function' ? options() : options));
  inject(DestroyRef).onDestroy(() => controller.destroy());
  return surface.asReadonly();
}

// Draws a template into the surface. It stays a view of this component: same injector, same change detection.
// The template needs one root element. template: a signal such as viewChild('sheet').
export function injectSurfacePortal(surface, template) {
  const container = inject(ViewContainerRef);
  let view = null;
  const remove = () => {
    if (!view) return;
    const old = view;
    view = null;
    old.destroy();
  };
  effect(() => {
    const target = surface();
    const ref = template();
    untracked(() => {
      remove();
      if (!target || !ref) return;
      view = container.createEmbeddedView(ref, { $implicit: target });
      const nodes = view.rootNodes;
      // Angular places later root-level nodes by the component's own DOM, so only one element can be moved.
      if (nodes.length !== 1 || nodes[0].nodeType !== 1) {
        remove();
        throw new Error('injectSurfacePortal: the template needs one root element.');
      }
      target.document.body.appendChild(nodes[0]);
      view.markForCheck();
    });
  });
  inject(DestroyRef).onDestroy(remove);
}
