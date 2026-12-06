// A stand-in for what the app's native shim defines (the same class as test/browser/elements/react.jsx): properties with
// setters, a DOM event. The class is defined at once, or by window.__defineLate() when the page URL has ?late.
export class FakeMap extends HTMLElement {
  constructor() { super(); this._writes = 0; }
  set markers(v) { this._markers = v; this._writes++; }
  get markers() { return this._markers; }
  set mapType(v) { this._mapType = v; this._writes++; }
  get mapType() { return this._mapType; }
  tap(lat, lng) { this.dispatchEvent(new CustomEvent('maptap', { detail: { lat, lng } })); }
}

export const log = (window.__log = []);
const define = () => customElements.define('despia-maps-view', FakeMap);
if (location.search.includes('late')) window.__defineLate = define;
else define();
