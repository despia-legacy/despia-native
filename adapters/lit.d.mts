import type { ReactiveController, ReactiveControllerHost } from 'lit';
import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };
export * from './lit.elements.d.mts';
import type { DespiaEventMaps } from './lit.elements.d.mts';

/** The listener itself, typed for a component's event, for `@maptap=${...}` in a template. */
export function despiaListener<K extends keyof DespiaEventMaps, T extends keyof DespiaEventMaps[K]>(
  tag: K, type: T, listener: (event: DespiaEventMaps[K][T]) => unknown
): (event: DespiaEventMaps[K][T]) => unknown;

export class SurfaceController<Host extends ReactiveControllerHost = ReactiveControllerHost> implements ReactiveController {
  constructor(
    host: Host,
    options: UseSurfaceOptions | null | ((this: Host) => UseSurfaceOptions | null),
    template?: (this: Host, surface: DespiaSurface) => unknown
  );
  /** The open surface, or `null`. */
  readonly surface: DespiaSurface | null;
  hostConnected(): void;
  hostUpdated(): void;
  hostDisconnected(): void;
}

export function useSurface<Host extends ReactiveControllerHost>(
  host: Host,
  options: UseSurfaceOptions | null | ((this: Host) => UseSurfaceOptions | null),
  template?: (this: Host, surface: DespiaSurface) => unknown
): SurfaceController<Host>;
