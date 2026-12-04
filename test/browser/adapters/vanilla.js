import despia from 'despia-native';
import { mountSurface } from 'despia-native/vanilla';
import { createStore } from './store.js';

const store = createStore();
const root = document.getElementById('root');
root.innerHTML = '<button id="toggle">toggle</button><button id="add">add</button>' +
  '<span id="count"></span><span id="name"></span><span id="state"></span>';
const $ = (id) => document.getElementById(id);

let open = false;
let sheet;
const options = () => ({ host: 'sheet', detent: 'half', open: open, onClose: () => { open = false; sheet.update(options()); paint(); } });
const paint = () => {
  $('count').textContent = store.get().count;
  $('name').textContent = store.get().name;
  $('state').textContent = sheet && sheet.surface ? 'open' : 'closed';
};

sheet = mountSurface(options(), (surface) => {
  const d = surface.document;
  d.body.innerHTML = '<span class="count"></span><button class="add">add</button><ul></ul><input class="name">';
  d.querySelector('.add').onclick = store.add;
  d.querySelector('.name').oninput = (event) => store.setName(event.target.value);
  const draw = () => {
    d.querySelector('.name').value = store.get().name;
    d.querySelector('.count').textContent = store.get().count;
    d.querySelector('ul').innerHTML = store.get().items.map((i) => '<li>' + i + '</li>').join('');
  };
  draw();
  const off = store.subscribe(draw);
  queueMicrotask(paint);
  return () => { off(); queueMicrotask(paint); };
});
store.subscribe(paint);
paint();
$('toggle').onclick = () => { open = !open; sheet.update(options()); };
$('add').onclick = store.add;
window.__unmount = () => sheet.destroy();

// Lifecycle cases of the shared controller, run once.
window.__lifecycle = async () => {
  const tick = () => new Promise((r) => setTimeout(r, 50));
  const sent = (action) => window.__sent.filter((m) => m.action === action).length;
  const live = () => window.__windows.filter((w) => w && !w.closed).length;
  const out = {};
  let start = sent('surface.expect');
  const handle = mountSurface({ host: 'sheet' });
  handle.update({ host: 'sheet' });
  await tick();
  handle.update({ host: 'sheet' });
  await tick();
  out.sameOptionsOpenOnce = sent('surface.expect') - start;
  const first = handle.surface;
  handle.update({ host: 'sheet', detent: 'full' });
  await tick();
  out.changedOptionsReopen = !!handle.surface && handle.surface !== first && first.window.closed;
  out.liveAfterReopen = live();
  handle.update({ host: 'sheet', open: false });
  await tick();
  // Closed again while the open is still on its way: nothing stays open.
  handle.update({ host: 'sheet' });
  await Promise.resolve();
  handle.update(null);
  await tick();
  out.closedWhileOpening = handle.surface === null && live() === 0;
  // Destroyed in the same task: nothing is sent at all.
  start = sent('surface.expect');
  mountSurface({ host: 'sheet' }).destroy();
  await tick();
  out.destroyedAtOnceSends = sent('surface.expect') - start;
  // A refused open reaches onError and is not retried by the same options.
  const codes = [];
  const bad = { host: 'popup', onError: (e) => codes.push(e.code) };
  const refused = mountSurface(bad);
  await tick();
  refused.update(bad);
  await tick();
  out.errors = codes.join();
  // surface.close() from the surface itself reaches onClose once and stays closed.
  let closes = 0;
  const own = { host: 'sheet', onClose: () => closes++ };
  const self = mountSurface(own);
  await tick();
  self.surface.close();
  self.update(own);
  await tick();
  out.selfClose = closes === 1 && self.surface === null && live() === 0;
  handle.destroy(); refused.destroy(); self.destroy();
  return out;
};
