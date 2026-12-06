// Type test of the Qwik typing of the component elements. Every @ts-expect-error line must fail to compile.
import { component$, useSignal, useVisibleTask$ } from '@builder.io/qwik';
import { setDespiaProps } from 'despia-native/qwik';
import type { DespiaMapsViewElement } from 'despia-native/types';

export default component$(({ rows }: { rows: DespiaMapsViewElement['markers'] }) => {
  const map = useSignal<DespiaMapsViewElement>();
  useVisibleTask$(({ track }) => {
    track(() => rows);
    if (!map.value) return;
    setDespiaProps(map.value, { markers: rows, mapType: 'satellite' });
    // @ts-expect-error markers is an array
    setDespiaProps(map.value, { markers: 'a,b' });
    // @ts-expect-error a component has no property that its catalog does not declare
    setDespiaProps(map.value, { torch: true });
  });
  return (
    <div>
      <despia-maps-view
        ref={map} class="h-64" aria-label="Stops" mapType="satellite" userLocation
        on-maptap$={(e) => { const sum: number = e.detail.lat + e.detail.lng; return void sum; }}
        on-markertap$={(e) => { const id: string = e.detail.id; return void id; }}
      />
      {/* @ts-expect-error mapType takes the declared values only */}
      <despia-maps-view mapType="neon" />
      {/* @ts-expect-error arrays and objects are set with setDespiaProps, not as attributes */}
      <despia-maps-view markers={[]} />
      {/* @ts-expect-error maptap carries lat and lng, not a name */}
      <despia-maps-view on-maptap$={(e) => e.detail.name} />
      {/* @ts-expect-error a component has no property that its catalog does not declare */}
      <despia-camera-view mapType="standard" />
    </div>
  );
});
