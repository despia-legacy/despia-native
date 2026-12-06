import './solid.elements.d.mts'; // registers the JSX types of the component elements (`prop:` and `on:` forms)
import type { Accessor } from 'solid-js';
import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };

/** An accessor of the surface, or `null` while closed. Draw into it with `<Portal mount={...}>`. */
export function useSurface(
  options: UseSurfaceOptions | null | Accessor<UseSurfaceOptions | null>
): Accessor<DespiaSurface | null>;
