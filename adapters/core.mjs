// Shared lifecycle behind every framework adapter. Not a public entry point.
// A controller keeps one surface in line with the options it is given. It opens in a microtask, so an
// adapter that is set up, torn down and set up again in one task (React StrictMode) opens one surface only.
import despia from 'despia-native';

const NATIVE_OPTIONS = ['host', 'detent', 'edge', 'target', 'layer', 'styles'];

export function createSurfaceController(emit) {
  let wanted = null;
  let attempt = null; // the open that matches the current options: { options, surface, dropped }
  let scheduled = false;
  let destroyed = false;

  const same = (a, b) => NATIVE_OPTIONS.every((name) => Object.is(a[name], b[name]));

  function drop() {
    const old = attempt;
    attempt = null;
    if (!old) return;
    old.dropped = true;
    if (!old.surface) return; // still opening: it is closed as soon as it resolves
    const surface = old.surface;
    old.surface = null;
    emit(null); // the adapter takes its content out first
    surface.close();
  }

  function start(options) {
    const mine = (attempt = { options: options, surface: null, dropped: false });
    const native = {};
    NATIVE_OPTIONS.forEach((name) => { if (options[name] !== undefined) native[name] = options[name]; });
    let opening;
    try {
      opening = despia.surface.open(native);
    } catch (error) {
      opening = Promise.reject(error); // the page's own window.surface hides open
    }
    opening.then((surface) => {
      if (mine.dropped) { surface.close(); return; }
      mine.surface = surface;
      surface.addEventListener('close', () => {
        if (mine.dropped) return;
        // Closed by the host, or by surface.close(). It stays closed until the options change.
        mine.surface = null;
        emit(null);
        if (wanted && wanted.onClose) wanted.onClose();
      });
      emit(surface);
    }).catch((error) => {
      if (mine.dropped) return;
      if (wanted && wanted.onError) wanted.onError(error);
      else if (!error || error.code !== 'unsupported') console.warn(error);
    });
  }

  function reconcile() {
    scheduled = false;
    if (destroyed) return;
    if (!wanted) { drop(); return; }
    if (attempt && same(attempt.options, wanted)) return;
    drop();
    start(wanted);
  }

  return {
    // options: the despia.surface.open options plus open, onClose and onError; null or open: false closes.
    update(options) {
      // Copied at once, so a reactive framework sees every field being read.
      const next = options ? Object.assign({}, options) : null;
      wanted = next && next.open !== false ? next : null;
      // Nothing opens during server rendering.
      if (destroyed || scheduled || typeof window === 'undefined') return;
      scheduled = true;
      queueMicrotask(reconcile);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      wanted = null;
      drop();
    }
  };
}
