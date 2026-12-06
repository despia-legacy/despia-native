// despia-native/elements: the web behaviour classes of the native components (section 11.8 of the component design).
//
// A browser has no native side, so a component that declares a web behaviour gets a class here: the drawer runs open, close and
// setDetent, fires open, close and detentchange, and shows the content of a modal drawer's <template slot> and src. The
// classes are registered only for a tag nothing has defined yet: in the app the shim defines the tags it owns at document start,
// so the shim's native class stays and this package never replaces it.
//
//   import 'despia-native/elements.css';                  // the sheet: a closed drawer is hidden, an open one is a bottom or side sheet
//   import 'despia-native/elements';                      // registers every behaviour that has no class yet, in this window
//   import { register } from 'despia-native/elements';
//   register(window, { surfaces });                       // surfaces: { open(options) } like despia.surface (default: despia.surface)
import defineDrawer from './elements.drawer.mjs';

// behavior name (the `web.behavior` of a component's JSON) to its tag and its definer.
export const BEHAVIORS = {
  drawer: { tag: 'despia-ui-drawer', define: defineDrawer }
};

// Defines each behaviour whose tag is empty in `win` and returns { registered, skipped } (tags). A tag that already has a class,
// from the shim or from the page, is left alone.
export function register(win, options) {
  const w = win || (typeof window !== 'undefined' ? window : null);
  const out = { registered: [], skipped: [] };
  if (!w || !w.customElements || !w.document) return out;
  Object.keys(BEHAVIORS).forEach((name) => {
    const { tag, define } = BEHAVIORS[name];
    if (w.customElements.get(tag)) { out.skipped.push(tag); return; }
    define(w, options);
    out.registered.push(tag);
  });
  return out;
}

register();
