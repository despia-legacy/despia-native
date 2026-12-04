import '@angular/compiler';
import { Component, Injectable, TemplateRef, inject, signal, viewChild } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { injectSurface, injectSurfacePortal } from 'despia-native/angular';

@Injectable()
class Store {
  readonly count = signal(0);
  readonly items = signal<number[]>([]);
  readonly name = signal('');
  add(): void {
    this.count.update((c) => c + 1);
    this.items.update((i) => [...i, this.count()]);
  }
}

@Component({
  selector: 'app-root',
  providers: [Store],
  template: `
    <button id="toggle" (click)="open.set(!open())">toggle</button>
    <button id="add" (click)="store.add()">add</button>
    <span id="count">{{ store.count() }}</span>
    <span id="name">{{ store.name() }}</span>
    <span id="state">{{ surface() ? 'open' : 'closed' }}</span>
    <ng-template #sheet>
      <div>
        <span class="count">{{ store.count() }}</span>
        <button class="add" (click)="store.add()">add</button>
        <ul>@for (i of store.items(); track i) {<li>{{ i }}</li>}</ul>
        <input class="name" [value]="store.name()" (input)="rename($event)">
      </div>
    </ng-template>
  `
})
class App {
  readonly store = inject(Store);
  readonly open = signal(false);
  readonly surface = injectSurface(() => ({
    host: 'sheet' as const, detent: 'half' as const, open: this.open(), onClose: () => this.open.set(false)
  }));
  readonly sheet = viewChild<TemplateRef<unknown>>('sheet');
  constructor() {
    injectSurfacePortal(this.surface, this.sheet);
  }
  rename(event: Event): void {
    this.store.name.set((event.target as HTMLInputElement).value);
  }
}

const root = document.getElementById('root')!;
root.appendChild(document.createElement('app-root'));
bootstrapApplication(App).then((app) => {
  (window as unknown as { __unmount: () => void }).__unmount = () => app.destroy();
});
