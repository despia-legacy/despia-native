// Host cases of the Alpine forms (x-effect, x-prop, x-on), run in real Chromium by test/browser/elements-solid-preact-alpine.browser.js.
import Alpine from 'alpinejs';
import { elements } from 'despia-native/alpine';
import { log } from './fake-map.js';

const root = document.getElementById('root');
root.innerHTML = `
  <div x-data="page">
    <span id="taps" x-text="taps"></span>
    <template x-if="show">
      <despia-maps-view id="m" class="h-64 w-1/2" aria-label="Stops" x-ref="map" x-effect="$el.markers = rows" x-prop:maptype="'satellite'"
        x-on:maptap="pick($event)"></despia-maps-view>
    </template>
    <despia-camera-view id="cam" x-prop:facing="'front'"></despia-camera-view>
  </div>`;

Alpine.plugin(elements);
Alpine.data('page', () => ({
  rows: [{ id: 'a', lat: 1, lng: 2 }], taps: 0, show: true,
  pick(e) { log.push('tap ' + e.detail.lat + ',' + e.detail.lng); this.taps++; },
  init() { window.__page = { ref: () => this.$refs.map, setRows: (v) => { this.rows = v; }, setShow: (v) => { this.show = v; }, rows: () => this.rows }; }
}));
Alpine.start();
window.__unmount = () => { Alpine.destroyTree(root.firstElementChild); root.innerHTML = ''; };
