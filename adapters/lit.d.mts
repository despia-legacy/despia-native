import type { ReactiveController, ReactiveControllerHost } from 'lit';
import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';

export type { DespiaSurface, UseSurfaceOptions };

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
