import './preact.elements.d.mts'; // registers the JSX types of the component elements
import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };

/** The surface for these options, or `null` while closed. Draw into it with `createPortal`. */
export function useSurface(options: UseSurfaceOptions | null): DespiaSurface | null;
