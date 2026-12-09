import type { RefObject } from 'react';
import type { DespiaSurface, UseSurfaceOptions } from './core.mjs';
import type { DespiaElementTagNameMap } from '../elements.js';

export type { DespiaSurface, UseSurfaceOptions };
export * from './react.elements.mjs';

/** The surface for these options, or `null` while closed. Draw into it with `createPortal`. */
export function useSurface(options: UseSurfaceOptions | null): DespiaSurface | null;

/** A ref for a component element. `useDespiaRef<'despia-maps-view'>()` gives a ref typed with that element's properties and methods. */
export function useDespiaRef<K extends keyof DespiaElementTagNameMap = keyof DespiaElementTagNameMap>(tag?: K): RefObject<DespiaElementTagNameMap[K]>;

/** `despia.isNative` without a hydration mismatch: `false` while hydrating, then the real value. */
export function useNative(): boolean;

/** Subscribe to a package's page event while mounted (`despia.on(id, name, fn)` of the built-in layer). The handler may change every render. */
export function useDespiaEvent<T = unknown>(id: string, name: string, handler: (value: T) => void): void;

export interface DespiaActionState<R> {
  status: 'idle' | 'pending' | 'done' | 'error';
  value: R | undefined;
  error: unknown;
  /** Calls `despia.<id>.<action>(args, opts)`; resolves with the value and rejects with the error, as the call does. */
  run(args?: unknown, opts?: unknown): Promise<R>;
}

/** One package action of the built-in layer as state. */
export function useDespiaAction<R = unknown>(id: string, action: string): DespiaActionState<R>;
