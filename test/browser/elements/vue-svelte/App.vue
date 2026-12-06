<script setup>
import { ref } from 'vue';
import { late, log } from './fake-map.js';

const rows = ref([{ id: 'a', lat: 1, lng: 2 }]);
const taps = ref(0);
const show = ref(true);
const map = ref(null);
function onTap(e) { log.push('tap ' + e.detail.lat + ',' + e.detail.lng); taps.value++; }
window.__page = {
  setRows: (v) => { rows.value = v; },
  setShow: (v) => { show.value = v; },
  rows: () => rows.value,
  ref: () => map.value
};
</script>

<template>
  <div>
    <span id="taps">{{ taps }}</span>
    <template v-if="show">
      <despia-maps-view v-if="!late" id="m" ref="map" class="h-64 w-1/2" aria-label="Stops" :markers="rows" mapType="satellite" @maptap="onTap" />
      <despia-maps-view v-else id="m" ref="map" class="h-64 w-1/2" aria-label="Stops" :markers.prop="rows" @maptap="onTap" />
    </template>
  </div>
</template>
