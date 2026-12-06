// A stand-in for what the app's native shim defines: properties with setters, a method that raises a DOM event.
// `?late` in the page address defines the class only when window.__defineLate() is called.
export class FakeMap extends HTMLElement {
  constructor() { super(); this._writes = 0; }
  set markers(v) { this._markers = v; this._writes++; }
  get markers() { return this._markers; }
  set mapType(v) { this._mapType = v; this._writes++; }
  get mapType() { return this._mapType; }
  tap(lat, lng) { this.dispatchEvent(new CustomEvent('maptap', { detail: { lat, lng } })); }
}

export class FakeCamera extends HTMLElement {
  set facing(v) { this._facing = v; }
  get facing() { return this._facing; }
}

const define = () => { customElements.define('despia-maps-view', FakeMap); customElements.define('despia-camera-view', FakeCamera); };
if (location.search.includes('late')) window.__defineLate = define;
else define();
export const log = (window.__log = []);
