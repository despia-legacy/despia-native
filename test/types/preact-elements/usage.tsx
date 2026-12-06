// Type test of the generated Preact JSX types: `import 'despia-native/preact'` registers every despia- tag, with the
// property names and the `on<event>` handlers. Every @ts-expect-error line must fail to compile, or the test fails.
import 'despia-native/preact';
import type { DespiaMapsViewElement } from 'despia-native/types';
import { useRef } from 'preact/hooks';

export function Stops({ rows }: { rows: { lat: number; lng: number; id?: string }[] }) {
  const map = useRef<DespiaMapsViewElement>(null);
  return (
    <div>
      <despia-maps-view
        ref={map}
        class="block h-64 w-1/2"
        markers={rows}
        mapType="satellite"
        onmaptap={(e) => { const at: number = e.detail.lat + e.detail.lng; return void at; }}
        onmarkertap={(e) => { const id: string = e.detail.id; return void id; }}
      />
      <despia-camera-view facing="front" />
      {/* @ts-expect-error mapType takes the declared values only */}
      <despia-maps-view mapType="neon" />
      {/* @ts-expect-error markers is an array */}
      <despia-maps-view markers="a,b" />
      {/* @ts-expect-error maptap carries lat and lng, not a name */}
      <despia-maps-view onmaptap={(e) => e.detail.name} />
      {/* @ts-expect-error a component has no property that its catalog does not declare */}
      <despia-maps-view torch />
      {/* @ts-expect-error nor an event */}
      <despia-maps-view ontorchtap={() => {}} />
    </div>
  );
}
