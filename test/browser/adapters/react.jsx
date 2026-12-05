/** @jsxImportSource react */
import React, { StrictMode, createContext, useContext, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { useSurface } from 'despia-native/react';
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
      <input className="name" value={state.name} onChange={(event) => store.setName(event.target.value)} />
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

const root = createRoot(document.getElementById('root'));
root.render(<StrictMode><App /></StrictMode>);
window.__unmount = () => root.unmount();
window.__version = React.version;

// Mounted with the surface already wanted: StrictMode's mount, unmount, mount must still open only once.
function AlreadyOpen() {
  const surface = useSurface({ host: 'sheet', open: true });
  return surface && createPortal(<span className="ready">ready</span>, surface.document.body);
}
window.__mountOpen = () => {
  root.unmount();
  const again = createRoot(document.getElementById('root'));
  again.render(<StrictMode><AlreadyOpen /></StrictMode>);
  window.__unmount = () => again.unmount();
};
