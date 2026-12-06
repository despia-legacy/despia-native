import type { MaybeRefOrGetter, ShallowRef } from 'vue';
import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };

/** A ref holding the surface, or `null` while closed. Draw into it with `<Teleport>`. */
export function useSurface(options: MaybeRefOrGetter<UseSurfaceOptions | null>): Readonly<ShallowRef<DespiaSurface | null>>;

export * from './vue.elements.d.mts';

/** `compilerOptions.isCustomElement` for the component elements: true for every `despia-` tag. */
export function isDespiaElement(tag: string): boolean;

/** App plugin: `app.use(DespiaElements)`. Properties written before an element class is defined are applied once it is. */
export const DespiaElements: { install(app: unknown): void };
