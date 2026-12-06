// despia-native/lit
import { nothing, render } from 'lit';
import { createSurfaceController } from './core.mjs';
import { registerDespiaElements } from './elements.props.mjs';

// Importing despia-native/lit upgrades component elements whose class is defined after a template drew them.
registerDespiaElements();

/** The listener itself, typed for a component's event: `@maptap=${despiaListener('despia-maps-view', 'maptap', (e) => ...)}`. */
export const despiaListener = (tag, type, listener) => listener;

// A reactive controller. options() is read after each update of the host, and template(surface) is rendered
// into the surface then, with the host bound to its event handlers.
export class SurfaceController {
  constructor(host, options, template) {
    this.host = host;
    this.surface = null;
    this._options = options;
    this._template = template;
    this._controller = null;
    host.addController(this);
  }

  hostConnected() {
    this._controller = createSurfaceController((value) => {
      this._clear();
      this.surface = value;
      this.host.requestUpdate();
    });
    this.host.requestUpdate();
  }

  hostUpdated() {
    if (!this._controller) return;
    const options = this._options;
    this._controller.update(typeof options === 'function' ? options.call(this.host) : options);
    if (this.surface && this._template) {
      render(this._template.call(this.host, this.surface), this.surface.document.body, { host: this.host });
    }
  }

  hostDisconnected() {
    if (!this._controller) return;
    const old = this._controller;
    this._controller = null;
    old.destroy();
  }

  _clear() {
    if (this.surface) render(nothing, this.surface.document.body, { host: this.host });
  }
}

export function useSurface(host, options, template) {
  return new SurfaceController(host, options, template);
}
