<script>
  import { getContext } from 'svelte';
  const { store, add } = getContext('store');
</script>

<div>
  <span class="count">{$store.count}</span>
  <button class="add" onclick={add}>add</button>
  <ul>{#each $store.items as i (i)}<li>{i}</li>{/each}</ul>
  <input class="name" value={$store.name} oninput={(event) => store.update((s) => ({ ...s, name: event.currentTarget.value }))}>
</div>
