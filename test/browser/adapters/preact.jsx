/** @jsxImportSource preact */
import { createContext, render } from 'preact';
import { useContext, useState } from 'preact/hooks';
import { createPortal, useSyncExternalStore } from 'preact/compat';
import { useSurface } from 'despia-native/preact';
import { createStore } from './store.js';

const Store = createContext(null);
function useShared() {
  const store = useContext(Store);
  return [useSyncExternalStore(store.subscribe, store.get), store];
}

function Content() {
  const [state, store] = useShared();
  return (
    <div>
      <span className="count">{state.count}</span>
      <button className="add" onClick={store.add}>add</button>
      <ul>{state.items.map((i) => <li key={i}>{i}</li>)}</ul>
      <input className="name" value={state.name} onInput={(event) => store.setName(event.target.value)} />
    </div>
  );
}

function Page() {
  const [state, store] = useShared();
  const [open, setOpen] = useState(false);
  // A new options object on every render, as an app would write it.
  const surface = useSurface({ host: 'sheet', detent: 'half', open, onClose: () => setOpen(false) });
  return (
    <div>
      <button id="toggle" onClick={() => setOpen(!open)}>toggle</button>
      <button id="add" onClick={store.add}>add</button>
      <span id="count">{state.count}</span>
      <span id="name">{state.name}</span>
      <span id="state">{surface ? 'open' : 'closed'}</span>
      {surface && createPortal(<Content />, surface.document.body)}
    </div>
  );
}

const shared = createStore();
function App() {
  return <Store.Provider value={shared}><Page /></Store.Provider>;
}

const root = document.getElementById('root');
render(<App />, root);
window.__unmount = () => render(null, root);
