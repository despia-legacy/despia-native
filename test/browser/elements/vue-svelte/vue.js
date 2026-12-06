import { createApp } from 'vue';
import { DespiaElements } from 'despia-native/vue';
import './fake-map.js';
import App from './App.vue';

const app = createApp(App);
app.config.warnHandler = (msg) => console.warn('vue warn: ' + msg);
app.use(DespiaElements);
app.mount('#root');
window.__unmount = () => app.unmount();
