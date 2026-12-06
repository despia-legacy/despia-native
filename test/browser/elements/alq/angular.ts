import '@angular/compiler';
import { CUSTOM_ELEMENTS_SCHEMA, Component, signal, viewChild } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import 'despia-native/angular';
import type { DespiaMapsViewRef } from 'despia-native/angular';
import { log } from './fake-map.js';

interface Row { id: string; lat: number; lng: number }

@Component({
  selector: 'app-root',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <span id="taps">{{ taps() }}</span>
    @if (show()) {
      <despia-maps-view #map id="m" class="h-64 w-1/2" aria-label="Stops" [markers]="rows()" [mapType]="'satellite'"
        (maptap)="tap($event)"></despia-maps-view>
    }`
})
class App {
  readonly rows = signal<Row[]>([{ id: 'a', lat: 1, lng: 2 }]);
  readonly show = signal(true);
  readonly taps = signal(0);
  readonly map = viewChild<DespiaMapsViewRef>('map');

  tap(event: CustomEvent<{ lat: number; lng: number }>): void {
    log.push('tap ' + event.detail.lat + ',' + event.detail.lng);
    this.taps.update((n) => n + 1);
  }
}

document.getElementById('root')!.appendChild(document.createElement('app-root'));
bootstrapApplication(App).then((app) => {
  const root = app.components[0].instance as App;
  (window as any).__page = {
    el: () => document.getElementById('m'), ref: () => root.map()?.nativeElement ?? null, rows: () => root.rows(),
    setRows: (rows: Row[]) => root.rows.set(rows), setShow: (v: boolean) => root.show.set(v), taps: () => root.taps()
  };
});
