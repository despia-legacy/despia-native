// Type test of the Angular typing of the component elements. Every @ts-expect-error line must fail to compile.
import { Component, viewChild } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DESPIA_ELEMENTS_SCHEMA } from 'despia-native/angular';
import type { DespiaElementRef, DespiaMapsViewRef } from 'despia-native/angular';

@Component({
  selector: 'stops-map',
  standalone: true,
  schemas: [DESPIA_ELEMENTS_SCHEMA],
  template: '<despia-maps-view #map [markers]="rows" (maptap)="tap($event)"></despia-maps-view>'
})
export class StopsMap {
  rows = [{ id: 'a', lat: 1, lng: 2 }];
  // The typed refs: a named alias, the tag-keyed helper, and HTMLElementTagNameMap itself.
  readonly map = viewChild<DespiaMapsViewRef>('map');
  readonly byTag = viewChild<DespiaElementRef<'despia-maps-view'>>('map');
  readonly byMap = viewChild<ElementRef<HTMLElementTagNameMap['despia-maps-view']>>('map');

  tap(event: CustomEvent<{ lat: number; lng: number }>): void { void event; }

  use(): void {
    const el = this.map()?.nativeElement;
    if (!el) return;
    el.markers = this.rows;
    el.mapType = 'satellite';
    const type: 'standard' | 'satellite' | 'hybrid' | 'terrain' = el.mapType;
    void type;
    el.addEventListener('maptap', (e) => { const sum: number = e.detail.lat + e.detail.lng; void sum; });
    // @ts-expect-error markers is an array
    el.markers = 'a,b';
    // @ts-expect-error mapType takes the declared values only
    el.mapType = 'neon';
    // @ts-expect-error maptap carries lat and lng, not a name
    el.addEventListener('maptap', (e) => e.detail.name);
    // @ts-expect-error a component has no property that its catalog does not declare
    el.torch = true;
    // @ts-expect-error a tag that is not a component has no ref type
    const none: DespiaElementRef<'despia-nope'> | undefined = undefined;
    void none;
    const sameType: DespiaMapsViewRef | undefined = this.byTag() ?? this.byMap();
    void sameType;
  }
}
