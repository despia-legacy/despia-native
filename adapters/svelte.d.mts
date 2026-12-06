import type { Component } from 'svelte';
import type { Readable } from 'svelte/store';
import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };

/** A store of the surface, or `null` while closed. It is open while it has a subscriber. */
export function useSurface(
  options: UseSurfaceOptions | null | Readable<UseSurfaceOptions | null>
): Readable<DespiaSurface | null>;

/** Mounts `component` into each surface the store holds. Returns a function that stops. */
export function renderInSurface<Props extends Record<string, any>>(
  surface: Readable<DespiaSurface | null>,
  component: Component<Props, any, any>,
  options?: { props?: Props; context?: Map<any, any> }
): () => void;

export * from './svelte.elements.d.mts';

/** Applies properties written before an element class was defined, once it is. Returns a function that stops. */
export function watchDespiaElements(): () => void;
