import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };

/**
 * The Alpine plugin: `Alpine.plugin(surface)`, then
 * `<template x-surface="{ host: 'sheet', open: show }"><div>...</div></template>`.
 */
declare function surface(Alpine: any): void;
export default surface;
export { surface };
