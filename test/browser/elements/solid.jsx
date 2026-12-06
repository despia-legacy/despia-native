// Host cases of the Solid forms (prop: and on:), run in real Chromium by test/browser/elements-solid-preact-alpine.browser.js.
import { Show, createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import 'despia-native/solid';
import { log } from './fake-map.js';

function Page() {
  const [rows, setRows] = createSignal([{ id: 'a', lat: 1, lng: 2 }]);
  const [taps, setTaps] = createSignal(0);
  const [show, setShow] = createSignal(true);
  let map;
  window.__page = { ref: () => map, setRows, setShow, rows };
  return (
    <div>
      <span id="taps">{taps()}</span>
      <Show when={show()}>
        <despia-maps-view
          ref={map} id="m" class="h-64 w-1/2" aria-label="Stops" prop:markers={rows()} prop:mapType="satellite"
          on:maptap={(e) => { log.push('tap ' + e.detail.lat + ',' + e.detail.lng); setTaps((n) => n + 1); }}
        />
      </Show>
      <despia-camera-view id="cam" prop:facing="front" />
    </div>
  );
}

window.__unmount = render(() => <Page />, document.getElementById('root'));
