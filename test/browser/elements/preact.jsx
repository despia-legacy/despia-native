/** @jsxImportSource preact */
// Host cases of the Preact form (property names and on<event>), run in real Chromium by test/browser/elements-solid-preact-alpine.browser.js.
import { render } from 'preact';
import { useRef, useState } from 'preact/hooks';
import 'despia-native/preact';
import { log } from './fake-map.js';

function Page() {
  const ref = useRef(null);
  const [rows, setRows] = useState([{ id: 'a', lat: 1, lng: 2 }]);
  const [taps, setTaps] = useState(0);
  const [show, setShow] = useState(true);
  window.__page = { ref: () => ref.current, setRows, setShow, rows: () => rows };
  return (
    <div>
      <span id="taps">{taps}</span>
      {show && (
        <despia-maps-view
          ref={ref} id="m" class="h-64 w-1/2" aria-label="Stops" markers={rows} mapType="satellite"
          onmaptap={(e) => { log.push('tap ' + e.detail.lat + ',' + e.detail.lng); setTaps((n) => n + 1); }}
        />
      )}
      <despia-camera-view id="cam" facing="front" />
    </div>
  );
}

render(<Page />, document.getElementById('root'));
window.__unmount = () => render(null, document.getElementById('root'));
