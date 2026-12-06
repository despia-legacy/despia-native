import type { RefObject } from 'react';
import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';
import type { DespiaElementTagNameMap } from '../elements.js';

export type { DespiaSurface, UseSurfaceOptions };
export * from './react.elements.mjs';

/** The surface for these options, or `null` while closed. Draw into it with `createPortal`. */
export function useSurface(options: UseSurfaceOptions | null): DespiaSurface | null;

/** A ref for a component element. `useDespiaRef<'despia-maps-view'>()` gives a ref typed with that element's properties and methods. */
export function useDespiaRef<K extends keyof DespiaElementTagNameMap = keyof DespiaElementTagNameMap>(tag?: K): RefObject<DespiaElementTagNameMap[K]>;

/** `despia.isNative` without a hydration mismatch: `false` while hydrating, then the real value. */
export function useNative(): boolean;
