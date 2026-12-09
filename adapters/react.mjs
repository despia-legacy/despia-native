// despia-native/react
import { useCallback, useEffect, useRef, useState } from 'react';
import despia from 'despia-native';
import { createSurfaceController } from './core.mjs';

export * from './react.elements.mjs';
export * from './react.components.mjs';

// The surface for these options, or null while closed. Draw into it with createPortal(..., surface.document.body).
export function useSurface(options) {
  const [surface, setSurface] = useState(null);
  const controller = useRef(null);
  useEffect(() => {
    const mine = createSurfaceController(setSurface);
    controller.current = mine;
    return () => { controller.current = null; mine.destroy(); };
  }, []);
  useEffect(() => { controller.current.update(options); });
  return surface;
}

// Hooks over the built-in `despia` layer (convert SPEC section 17). They call despia.on and despia.<id>.<action>, the
// members the app injects, and nothing else: no transport, no message channel, no call of their own.

// Subscribe to a package's page event for as long as the component is mounted: despia.on(id, name, fn).
// The handler may change on every render without resubscribing.
export function useDespiaEvent(id, name, handler) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const off = despia.on(id, name, (value) => latest.current(value));
    return () => { if (typeof off === 'function') off(); };
  }, [id, name]);
}

// One package action as state: `run(args, opts)` calls despia.<id>.<action>(args, opts) and settles `{ status, value, error }`.
// `run` rejects as the call does, so a caller can also await it.
export function useDespiaAction(id, action) {
  const [state, setState] = useState({ status: 'idle', value: undefined, error: undefined });
  const mounted = useRef(true);
  const serial = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const run = useCallback((args, opts) => {
    const mine = ++serial.current;
    const settle = (next) => { if (mounted.current && serial.current === mine) setState(next); };
    setState({ status: 'pending', value: undefined, error: undefined });
    const space = despia[id];
    const call = space && space[action];
    if (typeof call !== 'function') {
      const error = new despia.DespiaError('unsupported_platform', 'despia.' + id + '.' + action + ' is not there: the page is not in the app, or the app lacks the package');
      settle({ status: 'error', value: undefined, error });
      return Promise.reject(error);
    }
    return Promise.resolve(call.call(space, args, opts)).then(
      (value) => { settle({ status: 'done', value, error: undefined }); return value; },
      (error) => { settle({ status: 'error', value: undefined, error }); throw error; }
    );
  }, [id, action]);
  return Object.assign({ run }, state);
}
