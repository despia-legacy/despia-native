<script>
  import { getAllContexts, onDestroy, setContext } from 'svelte';
  import { derived, writable } from 'svelte/store';
  import { renderInSurface, useSurface } from 'despia-native/svelte';
  import Content from './Content.svelte';

  const store = writable({ count: 0, items: [], name: '' });
  const add = () => store.update((s) => ({ ...s, count: s.count + 1, items: [...s.items, s.count + 1] }));
  setContext('store', { store, add });
  const open = writable(false);
  const sheet = useSurface(derived(open, (value) => ({ host: 'sheet', detent: 'half', open: value, onClose: () => open.set(false) })));
  onDestroy(renderInSurface(sheet, Content, { context: getAllContexts() }));
</script>

<button id="toggle" onclick={() => open.update((v) => !v)}>toggle</button>
<button id="add" onclick={add}>add</button>
<span id="count">{$store.count}</span>
<span id="name">{$store.name}</span>
<span id="state">{$sheet ? 'open' : 'closed'}</span>
