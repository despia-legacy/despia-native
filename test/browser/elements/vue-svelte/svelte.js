import { mount, unmount } from 'svelte';
import { watchDespiaElements } from 'despia-native/svelte';
import './fake-map.js';
import App from './App.svelte';

watchDespiaElements();
const app = mount(App, { target: document.getElementById('root') });
window.__unmount = () => unmount(app);
