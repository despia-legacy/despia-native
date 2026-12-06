// Type test of the Lit typing of the component elements. Every @ts-expect-error line must fail to compile.
import { LitElement, html } from 'lit';
import 'despia-native/lit';
import { despiaListener } from 'despia-native/lit';
import type { DespiaEventMaps, DespiaMapsViewProps, DespiaPropsMap } from 'despia-native/lit';

export class StopsMap extends LitElement {
  rows = [{ id: 'a', lat: 1, lng: 2 }];
  props: DespiaMapsViewProps = { markers: this.rows, mapType: 'satellite' };

  render() {
    const onTap = despiaListener('despia-maps-view', 'maptap', (e) => { const sum: number = e.detail.lat + e.detail.lng; void sum; });
    return html`<despia-maps-view class="h-64" .markers=${this.rows} @maptap=${onTap}></despia-maps-view>`;
  }

  firstMap() {
    const map = this.renderRoot.querySelector('despia-maps-view');
    if (map) { map.markers = this.rows; const lat: number = map.region.lat as number; void lat; }
    return map;
  }
}

export const map: DespiaPropsMap['despia-maps-view'] = { userLocation: true };
export const tap: DespiaEventMaps['despia-maps-view']['maptap'] | undefined = undefined;
// @ts-expect-error mapType takes the declared values only
export const badType: DespiaMapsViewProps = { mapType: 'neon' };
// @ts-expect-error markers is an array
export const badArray: DespiaMapsViewProps = { markers: 'a,b' };
// @ts-expect-error a component has no property that its catalog does not declare
export const unknown: DespiaMapsViewProps = { torch: true };
// @ts-expect-error maptap carries lat and lng, not a name
despiaListener('despia-maps-view', 'maptap', (e) => e.detail.name);
// @ts-expect-error a component has no event that its catalog does not declare
despiaListener('despia-maps-view', 'pintap', () => {});
// @ts-expect-error a tag that is not a component
despiaListener('despia-nope', 'maptap', () => {});
