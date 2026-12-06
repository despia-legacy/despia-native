import { LitElement, html, nothing } from 'lit';
import { createRef, ref } from 'lit/directives/ref.js';
import 'despia-native/lit';
import { despiaListener } from 'despia-native/lit';
import { log } from './fake-map.js';

// The element has a shadow root (the default), so the map is found through it.
class StopsPage extends LitElement {
  static properties = { rows: { state: true }, show: { state: true }, taps: { state: true } };

  constructor() {
    super();
    this.rows = [{ id: 'a', lat: 1, lng: 2 }];
    this.show = true;
    this.taps = 0;
    this.map = createRef();
    this.onTap = despiaListener('despia-maps-view', 'maptap', (e) => {
      log.push('tap ' + e.detail.lat + ',' + e.detail.lng);
      this.taps++;
    });
  }

  render() {
    return html`<span id="taps">${this.taps}</span>
      ${this.show ? html`<despia-maps-view ${ref(this.map)} id="m" class="h-64 w-1/2" aria-label="Stops"
        .markers=${this.rows} .mapType=${'satellite'} @maptap=${this.onTap}></despia-maps-view>` : nothing}`;
  }
}

customElements.define('app-root', StopsPage);
const app = document.createElement('app-root');
document.getElementById('root').appendChild(app);
window.__page = {
  el: () => app.renderRoot.querySelector('#m'), ref: () => app.map.value || null, rows: () => app.rows,
  setRows: (rows) => { app.rows = rows; }, setShow: (v) => { app.show = v; }, taps: () => app.taps
};
