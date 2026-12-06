// Type test of the generated Solid JSX types: `import 'despia-native/solid'` registers every despia- tag, with the
// `prop:` and `on:` forms. Every @ts-expect-error line must fail to compile, or the test fails.
import 'despia-native/solid';
import type { DespiaMapsViewElement } from 'despia-native/types';

export function Stops(props: { rows: { lat: number; lng: number; id?: string }[] }) {
  let map: DespiaMapsViewElement | undefined;
  return (
    <>
      <despia-maps-view
        ref={map}
        class="block h-64 w-1/2"
        prop:markers={props.rows}
        prop:mapType="satellite"
        on:maptap={(e) => { const at: number = e.detail.lat + e.detail.lng; return void at; }}
        on:markertap={(e) => { const id: string = e.detail.id; return void id; }}
      />
      <despia-camera-view prop:facing="front" />
      {/* @ts-expect-error mapType takes the declared values only */}
      <despia-maps-view prop:mapType="neon" />
      {/* @ts-expect-error markers is an array */}
      <despia-maps-view prop:markers="a,b" />
      {/* @ts-expect-error maptap carries lat and lng, not a name */}
      <despia-maps-view on:maptap={(e) => e.detail.name} />
      {/* @ts-expect-error a component has no property that its catalog does not declare */}
      <despia-maps-view prop:torch />
      {/* @ts-expect-error nor an event */}
      <despia-maps-view on:torchtap={() => {}} />
      {/* @ts-expect-error an unknown despia- tag is not declared */}
      <despia-nothing />
    </>
  );
}
