// despia-native/preact
import { useEffect, useRef, useState } from 'preact/hooks';
import { createSurfaceController } from './core.mjs';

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

// ---- component elements (<despia-maps-view pins={rows} onmaptap={fn} />) ----
// Preact sets a property when the name is `in` the element and an attribute otherwise, so an array given before the
// element class is defined would become the text "[object Object]". For the despia- tags the declared properties are
// taken out of the vnode and written onto the element after it is created, then again through the class's accessors
// if the class is defined later. This does not depend on when the class is defined (the native shim defines it, and
// it must stay free to). A property that was set and is later removed or undefined is reset, as in the React wrapper. Events need nothing: `onmaptap` is a DOM listener for `maptap`.
import { options } from 'preact';
import { propsOf, setNames, writeProps } from './elements.write.mjs';

const written = new WeakMap(); // element to the names set on it by the last render

if (!options.__despiaElements) {
  options.__despiaElements = true;
  const previous = options.vnode;
  options.vnode = (vnode) => {
    const names = typeof vnode.type === 'string' ? propsOf(vnode.type) : null;
    if (names && vnode.props) {
      const values = {};
      names.forEach((name) => {
        if (name in vnode.props) values[name] = vnode.props[name];
        delete vnode.props[name];
      });
      const user = vnode.ref;
      const tag = vnode.type;
      let cancel = () => {};
      // Every render of a despia- tag writes through the ref, so a property that is gone from the props is reset.
      vnode.ref = (el) => {
        cancel();
        if (el) {
          cancel = writeProps(el, tag, values, written.get(el));
          written.set(el, setNames(values));
        } else cancel = () => {};
        if (typeof user === 'function') user(el);
        else if (user) user.current = el;
      };
    }
    if (previous) previous(vnode);
  };
}
