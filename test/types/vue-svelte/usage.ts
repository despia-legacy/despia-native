// Type test of the generated Vue 3 and Svelte 5 component typing, imported by the published subpaths.
// Every @ts-expect-error line must fail to compile, or the test fails.
import type { GlobalComponents } from 'vue';
import type { SvelteHTMLElements } from 'svelte/elements';
import { isDespiaElement } from 'despia-native/vue';
import type { DespiaMapsViewVueProps } from 'despia-native/vue';
import { watchDespiaElements } from 'despia-native/svelte';
import type { DespiaMapsViewSvelteProps } from 'despia-native/svelte';

export const custom: boolean = isDespiaElement('despia-maps-view');
export const stop: () => void = watchDespiaElements();

// Vue: <despia-maps-view :markers="rows" @maptap="..."> in a template is checked against this.
type VueMap = InstanceType<GlobalComponents['DespiaMapsView']>;
type VueMapByTag = InstanceType<GlobalComponents['despia-maps-view']>;
export const vueOk: VueMap['$props'] = {
  class: 'h-64', id: 'm', markers: [{ id: 'a', lat: 1, lng: 2 }], mapType: 'satellite', userLocation: true,
  onMaptap: (e) => { const at: number = e.detail.lat + e.detail.lng; return void at; },
  onMarkertap: (e) => { const id: string = e.detail.id; return void id; }
};
export const vueEl: VueMap['$el'] = document.createElement('despia-maps-view');
export const vueByTag: VueMapByTag['$props'] = { markers: [] };
export const vueProps: DespiaMapsViewVueProps = { mapType: 'hybrid' };
// @ts-expect-error mapType takes the declared values only
export const vueBadEnum: VueMap['$props'] = { mapType: 'neon' };
// @ts-expect-error markers is an array
export const vueBadType: VueMap['$props'] = { markers: 'a,b' };
// @ts-expect-error maptap carries lat and lng, not a name
export const vueBadEvent: VueMap['$props'] = { onMaptap: (e) => e.detail.name };
// @ts-expect-error a component has no property that its catalog does not declare
export const vueUnknown: VueMap['$props'] = { torch: true };

// Svelte: <despia-maps-view bind:this={map} pins={rows} onmaptap={...}> is checked against this.
type SvelteMap = SvelteHTMLElements['despia-maps-view'];
export const svelteOk: SvelteMap = {
  class: 'h-64', id: 'm', markers: [{ id: 'a', lat: 1, lng: 2 }], mapType: 'satellite', userLocation: true,
  onmaptap: (e) => { const at: number = e.detail.lat + e.detail.lng; return void at; },
  onmarkertap: (e) => { const id: string = e.detail.id; return void id; }
};
export const svelteProps: DespiaMapsViewSvelteProps = { mapType: 'hybrid' };
// bind:this gives the element type of the tag.
declare const map: HTMLElementTagNameMap['despia-maps-view'];
export const region: unknown = map.region;
// @ts-expect-error mapType takes the declared values only
export const svelteBadEnum: SvelteMap = { mapType: 'neon' };
// @ts-expect-error markers is an array
export const svelteBadType: SvelteMap = { markers: 'a,b' };
// @ts-expect-error maptap carries lat and lng, not a name
export const svelteBadEvent: SvelteMap = { onmaptap: (e) => e.detail.name };
// @ts-expect-error a component has no property that its catalog does not declare
export const svelteUnknown: SvelteMap = { torch: true };
