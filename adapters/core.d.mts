import type { DespiaSurface, DespiaSurfaceError, DespiaSurfaceOptions } from '../index.js';

export type { DespiaSurface, DespiaSurfaceError, DespiaSurfaceOptions };

/** The options of `despia.surface.open`, plus what an adapter needs to follow the app's state. */
export interface UseSurfaceOptions extends DespiaSurfaceOptions {
  /** `false` closes the surface (or does not open it). Default `true`. */
  open?: boolean;
  /** The surface was closed by the host or by `surface.close()`. It stays closed until the options change. */
  onClose?: () => void;
  /** The open was refused. Without it, every code but `unsupported` is logged. */
  onError?: (error: DespiaSurfaceError) => void;
}
