import type { MaybeRefOrGetter, ShallowRef } from 'vue';
import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };

/** A ref holding the surface, or `null` while closed. Draw into it with `<Teleport>`. */
export function useSurface(options: MaybeRefOrGetter<UseSurfaceOptions | null>): Readonly<ShallowRef<DespiaSurface | null>>;
