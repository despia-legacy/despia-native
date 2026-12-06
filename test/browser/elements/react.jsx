/** @jsxImportSource react */
// Host cases of the React wrapper, run in real Chromium by test/browser/react-elements.browser.js.
import React, { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DespiaMapsView, DespiaCameraView, useDespiaRef, useNative } from 'despia-native/react';

const log = (window.__log = []);

// A stand-in for what the app's native shim defines: properties with setters, a state property, a method, a DOM event.
class FakeMap extends HTMLElement {
  constructor() { super(); this._writes = 0; }
  set markers(v) { this._markers = v; this._writes++; }
  get markers() { return this._markers; }
  set mapType(v) { this._mapType = v; this._writes++; }
  get mapType() { return this._mapType; }
  tap(lat, lng) { this.dispatchEvent(new CustomEvent('maptap', { detail: { lat, lng } })); }
}

function Page({ lateDefine }) {
  const ref = useDespiaRef('despia-maps-view');
  const native = useNative();
  const [rows, setRows] = useState([{ id: 'a', lat: 1, lng: 2 }]);
  const [taps, setTaps] = useState(0);
  const [show, setShow] = useState(true);
  const [tick, setTick] = useState(0);
  const [useRows, setUseRows] = useState(true);
  window.__page = { ref, setRows, setShow, setTick, setUseRows, cbEl: () => window.__cbEl, rows: () => rows, taps: () => taps };
  return (
    <div>
      <span id="native">{String(native)}</span>
      <span id="taps">{taps}</span>
      {show && (
        <DespiaMapsView
          ref={ref} id="m" className="h-64 w-1/2" aria-label="Stops" markers={useRows ? rows : undefined} mapType="satellite"
          onMapTap={(e) => { log.push('tap ' + e.detail.lat + ',' + e.detail.lng + ' ' + rows[0].id); setTaps((n) => n + 1 + (taps > 100 ? 1 : 0)); }}
        />
      )}
      <span id="tick">{tick}</span>
      <DespiaMapsView id="cb" ref={(el) => { window.__cbEl = el; }} markers={rows} />
      {React.version.startsWith('19.') && <despia-maps-view id="bare" markers={rows} onmaptap={(e) => log.push('bare ' + e.detail.lat)} />}
      <DespiaCameraView id="cam" facing="front" />
    </div>
  );
}

const lateDefine = location.search.includes('late');
if (!lateDefine) { customElements.define('despia-maps-view', FakeMap); }
else { window.__defineLate = () => customElements.define('despia-maps-view', FakeMap); }
createRoot(document.getElementById('root')).render(<StrictMode><Page lateDefine={lateDefine} /></StrictMode>);
