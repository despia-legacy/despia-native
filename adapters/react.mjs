// despia-native/react
import { useEffect, useRef, useState } from 'react';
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
