import type { Signal } from '@builder.io/qwik';
import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };
export * from './qwik.elements.d.mts';
export { setDespiaProps } from './elements.props.d.mts';
/** A signal of the surface, or `null` while closed. `onClose` and `onError` must be QRLs, written with `$()`. */
export function useSurface(options: UseSurfaceOptions): Readonly<Signal<DespiaSurface | null>>;

/** Moves the element in `ref` into the surface while it is open, and back afterwards. */
export function useSurfacePortal(
  surface: Readonly<Signal<DespiaSurface | null>>,
  ref: Signal<Element | undefined>
): void;
