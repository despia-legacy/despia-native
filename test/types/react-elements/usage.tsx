// Type test of the generated component types and the React wrapper, imported by their published subpaths.
// Every @ts-expect-error line must fail to compile, or the test fails.
import { DespiaCameraView, DespiaMapsView, useDespiaRef, useNative } from 'despia-native/react';
import type { DespiaElementTagNameMap, DespiaMapsViewElement } from 'despia-native/types';

export function Stops({ rows }: { rows: Array<{ lat: number; lng: number; id?: string }> }) {
  const map = useDespiaRef<'despia-maps-view'>();
  const native: boolean = useNative();
  const lat: number | undefined = map.current?.region.lat;
  return (
    <div>
      <DespiaMapsView
        ref={map}
        className="h-64"
        markers={rows}
        mapType="satellite"
        userLocation
        onMapTap={(e) => { const at: number = e.detail.lat + e.detail.lng; return void at; }}
        onMarkerTap={(e) => { const id: string = e.detail.id; return void id; }}
      />
      {native && lat !== undefined ? <DespiaCameraView facing="front" zoom={2} /> : null}
      {/* @ts-expect-error mapType takes the declared values only */}
      <DespiaMapsView mapType="neon" />
      <DespiaMapsView markers={[{ lat: 1, lng: 2, title: 'x' }]} camera={{ lat: 1, lng: 2, zoom: 3 }} />
      {/* @ts-expect-error a marker needs numbers for lat and lng */}
      <DespiaMapsView markers={[{ lat: 'x', lng: 2 }]} />
      {/* @ts-expect-error a camera needs lng */}
      <DespiaMapsView camera={{ lat: 1 }} />
      <despia-maps-view markers={[{ lat: 1, lng: 2 }]} onmaptap={(e) => { const lat: number = e.detail.lat; return void lat; }} />
      {/* @ts-expect-error the bare tag types its properties too */}
      <despia-maps-view mapType="neon" />
      {/* @ts-expect-error markers is an array */}
      <DespiaMapsView markers="a,b" />
      {/* @ts-expect-error mapTap carries lat and lng, not a name */}
      <DespiaMapsView onMapTap={(e) => e.detail.name} />
      {/* @ts-expect-error a component has no property that its catalog does not declare */}
      <DespiaMapsView torch />
    </div>
  );
}

// The element types and the tag map are importable and augment HTMLElementTagNameMap.
export const tag: keyof DespiaElementTagNameMap = 'despia-maps-view';
export function typed(el: HTMLElementTagNameMap['despia-maps-view']): DespiaMapsViewElement {
  el.addEventListener('maptap', (e) => { const lng: number = e.detail.lng; return void lng; });
  // @ts-expect-error markertap has no lat
  el.addEventListener('markertap', (e) => e.detail.lat);
  return el;
}
