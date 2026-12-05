import { LitElement, html } from 'lit';
import { SurfaceController } from 'despia-native/lit';
import { createStore } from './store.js';

const shared = createStore();

class App extends LitElement {
  static properties = { open: { state: true } };

  constructor() {
    super();
    this.open = false;
    this.sheet = new SurfaceController(
      this,
      () => ({ host: 'sheet', detent: 'half', open: this.open, onClose: () => { this.open = false; } }),
      this.content
    );
  }

  createRenderRoot() { return this; }

  connectedCallback() {
    super.connectedCallback();
    this.off = shared.subscribe(() => this.requestUpdate());
  }

  disconnectedCallback() {
    this.off();
    super.disconnectedCallback();
  }

  // Event handlers are bound to this element, though they are drawn in the surface.
  content() {
    const state = shared.get();
    return html`<div>
      <span class="count">${state.count}</span>
      <button class="add" @click=${this.add}>add</button>
      <ul>${state.items.map((i) => html`<li>${i}</li>`)}</ul>
      <input class="name" .value=${state.name} @input=${this.rename}>
    </div>`;
  }

  add() {
    if (!(this instanceof App)) throw new Error('handler lost its host');
    shared.add();
  }

  rename(event) { shared.setName(event.target.value); }

  render() {
    return html`
      <button id="toggle" @click=${() => { this.open = !this.open; }}>toggle</button>
      <button id="add" @click=${this.add}>add</button>
      <span id="count">${shared.get().count}</span>
      <span id="name">${shared.get().name}</span>
      <span id="state">${this.sheet.surface ? 'open' : 'closed'}</span>`;
  }
}

customElements.define('app-root', App);
const app = document.createElement('app-root');
document.getElementById('root').appendChild(app);
window.__unmount = () => app.remove();
