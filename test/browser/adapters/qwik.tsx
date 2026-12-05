/** @jsxImportSource @builder.io/qwik */
import {
  $, component$, createContextId, render, useContext, useContextProvider, useSignal, useStore, useTask$
} from '@builder.io/qwik';
import { useSurface, useSurfacePortal } from 'despia-native/qwik';

interface Shared { count: number; items: number[]; name: string }
const Shared = createContextId<Shared>('shared');

const Content = component$(() => {
  const store = useContext(Shared);
  return (
    <div>
      <span class="count">{store.count}</span>
      <button class="add" onClick$={() => { store.count++; store.items = [...store.items, store.count]; }}>add</button>
      <ul>{store.items.map((i) => <li key={i}>{i}</li>)}</ul>
      <input class="name" value={store.name} onInput$={(event, el) => { store.name = el.value; }} />
    </div>
  );
});

const Page = component$(() => {
  const store = useContext(Shared);
  const options = useStore<any>({ host: 'sheet', detent: 'half', open: false });
  useTask$(() => { options.onClose = $(() => { options.open = false; }); });
  const surface = useSurface(options);
  const body = useSignal<Element>();
  useSurfacePortal(surface, body);
  return (
    <div>
      <button id="toggle" onClick$={() => { options.open = !options.open; }}>toggle</button>
      <button id="add" onClick$={() => { store.count++; store.items = [...store.items, store.count]; }}>add</button>
      <span id="count">{store.count}</span>
      <span id="name">{store.name}</span>
      <span id="state">{surface.value ? 'open' : 'closed'}</span>
      <div hidden>
        <div ref={body}>{surface.value ? <Content /> : null}</div>
      </div>
    </div>
  );
});

const App = component$(() => {
  useContextProvider(Shared, useStore<Shared>({ count: 0, items: [], name: '' }));
  return <Page />;
});

render(document.getElementById('root')!, <App />).then((result) => {
  (window as any).__unmount = () => result.cleanup();
});
