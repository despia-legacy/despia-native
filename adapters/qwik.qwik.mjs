// despia-native/qwik (Qwik 1)
// Written in the form the Qwik optimizer produces for libraries, so this file needs no build step.
import { inlinedQrl, noSerialize, useLexicalScope, useSignal, useVisibleTaskQrl } from '@builder.io/qwik';
import { createSurfaceController } from './core.mjs';
import { watchLateElements } from './elements.upgrade.mjs';
import { writeProps } from './elements.write.mjs';

// Importing despia-native/qwik upgrades component elements whose class is defined after they were drawn. In a
// useVisibleTask$, setDespiaProps(el, { markers: rows }) sets arrays and objects as properties.
watchLateElements();
export function setDespiaProps(el, props, previous) {
  return writeProps(el, el.localName, props, previous);
}

const READY = { strategy: 'document-ready' };

function controllerTask({ cleanup }) {
  const [holder, surface] = useLexicalScope();
  const controller = createSurfaceController((value) => { surface.value = value ? noSerialize(value) : null; });
  holder.value = noSerialize(controller);
  cleanup(() => controller.destroy());
}

function optionsTask({ track }) {
  const [holder, options] = useLexicalScope();
  const controller = track(() => holder.value);
  // Every field is read inside track, so a change to any of them is seen.
  const next = track(() => Object.assign({}, options));
  if (controller) controller.update(next);
}

function portalTask({ track, cleanup }) {
  const [surface, ref] = useLexicalScope();
  const target = track(() => surface.value);
  const node = track(() => ref.value);
  if (!target || !node) return;
  const home = node.parentNode;
  const doc = target.document;
  // Qwik's loader listens per document: it is told about this one.
  (window.qwikevents || (window.qwikevents = [])).push(doc);
  doc.body.appendChild(node);
  cleanup(() => {
    if (window.qwikevents && window.qwikevents.roots) window.qwikevents.roots.delete(doc);
    home.appendChild(node);
  });
}

// A signal of the surface, or null while closed. options: a store (or a plain object); onClose and onError
// must be QRLs, written with $().
export function useSurface(options) {
  const surface = useSignal(null);
  const holder = useSignal(null);
  useVisibleTaskQrl(inlinedQrl(controllerTask, 's_despiaSurfaceController', [holder, surface]), READY);
  useVisibleTaskQrl(inlinedQrl(optionsTask, 's_despiaSurfaceOptions', [holder, options]), READY);
  return surface;
}

// Qwik has no portal: the element in ref is moved into the surface while it is open, and back afterwards.
// Make it the only child of a hidden wrapper, so Qwik has no sibling to place next to it.
export function useSurfacePortal(surface, ref) {
  useVisibleTaskQrl(inlinedQrl(portalTask, 's_despiaSurfacePortal', [surface, ref]), READY);
}
