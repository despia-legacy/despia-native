import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };

export interface MountedSurface {
  /** The open surface, or `null`. */
  readonly surface: DespiaSurface | null;
  update(options: UseSurfaceOptions | null): void;
  destroy(): void;
}

/** `render` draws into each surface that opens; the function it returns runs when that surface goes. */
export function mountSurface(
  options: UseSurfaceOptions | null,
  render?: (surface: DespiaSurface) => void | (() => void)
): MountedSurface;
