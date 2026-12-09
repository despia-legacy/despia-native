// Compile check of the adapter types, imported by their published subpaths.
import type { TemplateRef } from '@angular/core';
import { signal } from '@angular/core';
import { LitElement, html } from 'lit';
import type { Component as SvelteComponent } from 'svelte';
import { writable } from 'svelte/store';
import { ref } from 'vue';
import surfacePlugin, { surface as namedPlugin } from 'despia-native/alpine';
import { injectSurface, injectSurfacePortal } from 'despia-native/angular';
import { SurfaceController, useSurface as useLitSurface } from 'despia-native/lit';
import { useSurface as usePreact } from 'despia-native/preact';
import { useSurface as useQwik, useSurfacePortal } from 'despia-native/qwik';
import { useDespiaAction, useDespiaEvent, useSurface as useReact } from 'despia-native/react';
import { despia } from 'despia-native';
import type { Despia, Despia_haptics } from 'despia-native/despia';
import { useSurface as useSolid } from 'despia-native/solid';
import { renderInSurface, useSurface as useSvelte } from 'despia-native/svelte';
import { mountSurface } from 'despia-native/vanilla';
import { useSurface as useVue } from 'despia-native/vue';

export function check(component: SvelteComponent<{ title: string }>): void {
  const options = { host: 'sheet' as const, detent: 'half' as const, open: true, onClose: () => {} };

  const body: HTMLElement | undefined = useReact(options)?.document.body;
  usePreact(null)?.close();
  useVue(() => options).value?.close();
  useVue(ref(options));
  useSolid(() => options)()?.close();
  const store = useSvelte(writable(options));
  const stop: () => void = renderInSurface(store, component, { props: { title: 'x' } });
  mountSurface(options, (s) => { s.document.body.textContent = 'x'; return () => {}; }).update(null);
  surfacePlugin({});
  namedPlugin({});
  const angular = injectSurface(() => options);
  injectSurfacePortal(angular, signal<TemplateRef<unknown> | undefined>(undefined));
  class Host extends LitElement {
    sheet = new SurfaceController(this, function () { return options; }, (s) => html`${s.id}`);
    other = useLitSurface(this, options);
  }
  const qwik = useQwik(options);
  useSurfacePortal(qwik, { value: undefined as Element | undefined });

  // @ts-expect-error host is required
  useReact({ open: true });
  // @ts-expect-error unknown host
  useVue({ host: 'popup' });
  // @ts-expect-error the surface can be null
  useReact(options).close();
  // @ts-expect-error wrong prop type
  renderInSurface(store, component, { props: { title: 1 } });
  void [body, stop, Host];
}

// DCA8: the named entry, the generated typings of the built-in layer and the hooks over it.
export function builtinCheck(layer: Despia): void {
  const haptics: Despia_haptics = layer.haptics;
  void haptics.impact({ style: 'light' }).then((r) => r.requested);
  const off: () => void = layer.on('haptics', 'x', () => {});
  off();
  void despia.isNative;
  useDespiaEvent<{ keys: string[] }>('state', 'change', (v) => v.keys.length);
  const action = useDespiaAction<{ requested: boolean }>('haptics', 'impact');
  void action.run({ style: 'light' }).then((r) => r.requested);
  const status: 'idle' | 'pending' | 'done' | 'error' = action.status;
  void status;
}
