import type { SchemaMetadata, Signal, TemplateRef } from '@angular/core';
import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };
export * from './angular.elements.d.mts';

/**
 * The same value as `CUSTOM_ELEMENTS_SCHEMA`, for code the Angular compiler does not read (TestBed, JIT). In a component's
 * `schemas` write `CUSTOM_ELEMENTS_SCHEMA` from '@angular/core': the ahead-of-time compiler accepts only that symbol.
 * Then bind arrays and objects with `[markers]="rows"` and events with `(maptap)="tap($event)"`.
 */
export const DESPIA_ELEMENTS_SCHEMA: SchemaMetadata;

/** A signal of the surface, or `null` while closed. Call it in an injection context. */
export function injectSurface(
  options: UseSurfaceOptions | null | (() => UseSurfaceOptions | null)
): Signal<DespiaSurface | null>;

/** Draws a template with one root element into the surface. Call it in a component's injection context. */
export function injectSurfacePortal(
  surface: Signal<DespiaSurface | null>,
  template: () => TemplateRef<any> | null | undefined
): void;
