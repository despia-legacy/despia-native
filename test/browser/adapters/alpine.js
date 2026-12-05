import Alpine from 'alpinejs';
import surface from 'despia-native/alpine';

const root = document.getElementById('root');
root.innerHTML = `
  <div x-data="{ open: false, shown: false }">
    <button id="toggle" @click="open = !open">toggle</button>
    <button id="add" @click="$store.shared.add()">add</button>
    <span id="count" x-text="$store.shared.count"></span>
    <span id="name" x-text="$store.shared.name"></span>
    <span id="state" x-text="shown ? 'open' : 'closed'"></span>
    <template x-surface="{ host: 'sheet', detent: 'half', open: open, onClose: () => open = false }">
      <div x-data="{ init() { this.shown = true }, destroy() { this.shown = false } }">
        <span class="count" x-text="$store.shared.count"></span>
        <i class="host" x-text="$surface.host"></i>
        <button class="add" @click="$store.shared.add()">add</button>
        <ul><template x-for="i in $store.shared.items" :key="i"><li x-text="i"></li></template></ul>
        <input class="name" x-model="$store.shared.name">
      </div>
    </template>
  </div>`;

Alpine.plugin(surface);
Alpine.store('shared', { count: 0, items: [], name: '', add() { this.count++; this.items.push(this.count); } });
Alpine.start();
window.__unmount = () => { Alpine.destroyTree(root.firstElementChild); root.innerHTML = ''; };
