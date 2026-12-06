/** @jsxImportSource @builder.io/qwik */
import { component$, render, useSignal, useVisibleTask$ } from '@builder.io/qwik';
import { setDespiaProps } from 'despia-native/qwik';
import { log } from './fake-map.js';

const Page = component$(() => {
  const map = useSignal<HTMLElement>();
  const rows = useSignal([{ id: 'a', lat: 1, lng: 2 }]);
  const show = useSignal(true);
  const taps = useSignal(0);
  (window as any).__page = {
    el: () => document.getElementById('m'), ref: () => map.value || null, rows: () => rows.value,
    setRows: (v: unknown[]) => { rows.value = v as any; }, setShow: (v: boolean) => { show.value = v; }, taps: () => taps.value
  };
  // Arrays and objects are properties, set in the browser; the write follows the signals and the element.
  useVisibleTask$(({ track }) => {
    const value = track(() => rows.value);
    const el = track(() => map.value);
    if (el) setDespiaProps(el as any, { markers: value, mapType: 'satellite' });
  }, { strategy: 'document-ready' });
  return (
    <div>
      <span id="taps">{taps.value}</span>
      {show.value && (
        <despia-maps-view
          ref={map} id="m" class="h-64 w-1/2" aria-label="Stops"
          on-maptap$={(e: CustomEvent<{ lat: number; lng: number }>) => { log.push('tap ' + e.detail.lat + ',' + e.detail.lng); taps.value++; }}
        />
      )}
    </div>
  );
});

render(document.getElementById('root')!, <Page />);
