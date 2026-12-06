// Compiled on its own, and must NOT compile: the handler asks for a detail that maptap does not carry.
import '@angular/compiler';
import { CUSTOM_ELEMENTS_SCHEMA, Component } from '@angular/core';
import 'despia-native/angular';

@Component({
  selector: 'app-bad',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: '<despia-maps-view (maptap)="tap($event)"></despia-maps-view>'
})
export class Bad {
  tap(event: CustomEvent<{ name: string }>): void { void event; }
}
