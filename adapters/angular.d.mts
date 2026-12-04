import type { Signal, TemplateRef } from '@angular/core';
import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };

/** A signal of the surface, or `null` while closed. Call it in an injection context. */
export function injectSurface(
  options: UseSurfaceOptions | null | (() => UseSurfaceOptions | null)
): Signal<DespiaSurface | null>;

/** Draws a template with one root element into the surface. Call it in a component's injection context. */
export function injectSurfacePortal(
  surface: Signal<DespiaSurface | null>,
  template: () => TemplateRef<any> | null | undefined
): void;
