// A stand-in for what the app's native shim defines: properties with setters, a method, a DOM event.
export class FakeMap extends HTMLElement {
  constructor() { super(); this._writes = 0; }
  set markers(v) { this._markers = v; this._writes++; }
  get markers() { return this._markers; }
  set mapType(v) { this._mapType = v; this._writes++; }
  get mapType() { return this._mapType; }
  tap(lat, lng) { this.dispatchEvent(new CustomEvent('maptap', { detail: { lat, lng } })); }
}

export const late = location.search.includes('late');
export const log = (window.__log = []);
if (!late) customElements.define('despia-maps-view', FakeMap);
else window.__defineLate = () => customElements.define('despia-maps-view', FakeMap);
