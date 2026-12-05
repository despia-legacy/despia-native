<script setup>
import { provide, reactive, ref } from 'vue';
import { useSurface } from 'despia-native/vue';
import Content from './Content.vue';

const store = reactive({ count: 0, items: [], name: '', add() { this.count++; this.items.push(this.count); } });
provide('store', store);
const open = ref(false);
const sheet = useSurface(() => ({ host: 'sheet', detent: 'half', open: open.value, onClose: () => { open.value = false; } }));
</script>

<template>
  <button id="toggle" @click="open = !open">toggle</button>
  <button id="add" @click="store.add()">add</button>
  <span id="count">{{ store.count }}</span>
  <span id="name">{{ store.name }}</span>
  <span id="state">{{ sheet ? 'open' : 'closed' }}</span>
  <Teleport v-if="sheet" :to="sheet.document.body">
    <Content />
  </Teleport>
</template>
