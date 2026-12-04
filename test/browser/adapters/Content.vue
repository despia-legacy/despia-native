<script setup>
import { inject } from 'vue';
const store = inject('store');
</script>

<template>
  <div>
    <span class="count">{{ store.count }}</span>
    <button class="add" @click="store.add()">add</button>
    <ul><li v-for="i in store.items" :key="i">{{ i }}</li></ul>
    <input class="name" v-model="store.name">
  </div>
</template>
