import type { Signal } from '@builder.io/qwik';
import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };
export * from './qwik.elements.d.mts';

/** The writable, non-HTMLElement members of a component element: what `setDespiaProps` takes. */
export type DespiaWritable<E extends HTMLElement> = {
  [P in Exclude<keyof E, keyof HTMLElement> as E[P] extends (...args: never[]) => unknown ? never : P]?: E[P];
};

/**
 * Sets properties on a component element from a browser-only place such as `useVisibleTask$`, only what changed. A name in
 * `previous` (written before) that is `undefined` now is reset. If the tag's class is defined later, the values are applied
 * through its accessors then. Returns a function that cancels that pending late write.
 */
export function setDespiaProps<E extends HTMLElement>(el: E, props: DespiaWritable<E>, previous?: readonly string[]): () => void;

/** A signal of the surface, or `null` while closed. `onClose` and `onError` must be QRLs, written with `$()`. */
export function useSurface(options: UseSurfaceOptions): Readonly<Signal<DespiaSurface | null>>;

/** Moves the element in `ref` into the surface while it is open, and back afterwards. */
export function useSurfacePortal(
  surface: Readonly<Signal<DespiaSurface | null>>,
  ref: Signal<Element | undefined>
): void;
