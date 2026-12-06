<script>
  import { log } from './fake-map.js';

  let rows = $state.raw([{ id: 'a', lat: 1, lng: 2 }]);
  let taps = $state(0);
  let show = $state(true);
  let map = $state();
  function onTap(e) { log.push('tap ' + e.detail.lat + ',' + e.detail.lng); taps++; }
  window.__page = {
    setRows: (v) => { rows = v; },
    setShow: (v) => { show = v; },
    rows: () => rows,
    ref: () => map
  };
</script>

<span id="taps">{taps}</span>
{#if show}
  <despia-maps-view id="m" bind:this={map} class="h-64 w-1/2" aria-label="Stops" markers={rows} mapType="satellite" onmaptap={onTap}></despia-maps-view>
{/if}
