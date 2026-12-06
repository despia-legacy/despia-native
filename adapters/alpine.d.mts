import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };

/**
 * The Alpine plugin: `Alpine.plugin(surface)`, then
 * `<template x-surface="{ host: 'sheet', open: show }"><div>...</div></template>`.
 */
declare function surface(Alpine: any): void;
export default surface;
export { surface };

/**
 * `Alpine.plugin(elements)` adds `x-prop:pins="rows"`: it writes the property (an array stays an array), only when the
 * value changed, and again through the element class if that is defined after the element. `x-effect="$el.pins = rows"`
 * works without it when the class is already defined.
 */
export function elements(Alpine: any): void;
