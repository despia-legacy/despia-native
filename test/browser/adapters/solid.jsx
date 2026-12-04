import { For, Show, createContext, createSignal, useContext } from 'solid-js';
import { createStore } from 'solid-js/store';
import { Portal, render } from 'solid-js/web';
import { useSurface } from 'despia-native/solid';

const Store = createContext();

function Content() {
  const [state, setState] = useContext(Store);
  const add = () => setState({ count: state.count + 1, items: [...state.items, state.count + 1] });
  return (
    <div>
      <span class="count">{state.count}</span>
      <button class="add" onClick={add}>add</button>
      <ul><For each={state.items}>{(i) => <li>{i}</li>}</For></ul>
      <input class="name" value={state.name} onInput={(event) => setState('name', event.currentTarget.value)} />
    </div>
  );
}

function Page() {
  const [state, setState] = useContext(Store);
  const add = () => setState({ count: state.count + 1, items: [...state.items, state.count + 1] });
  const [open, setOpen] = createSignal(false);
  const sheet = useSurface(() => ({ host: 'sheet', detent: 'half', open: open(), onClose: () => setOpen(false) }));
  return (
    <div>
      <button id="toggle" onClick={() => setOpen(!open())}>toggle</button>
      <button id="add" onClick={add}>add</button>
      <span id="count">{state.count}</span>
      <span id="name">{state.name}</span>
      <span id="state">{sheet() ? 'open' : 'closed'}</span>
      <Show when={sheet()} keyed>
        {(surface) => <Portal mount={surface.document.body}><Content /></Portal>}
      </Show>
    </div>
  );
}

function App() {
  const store = createStore({ count: 0, items: [], name: '' });
  return <Store.Provider value={store}><Page /></Store.Provider>;
}

window.__unmount = render(() => <App />, document.getElementById('root'));
