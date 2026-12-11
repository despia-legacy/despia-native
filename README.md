# [Despia Native](https://despia.com)

> **3.0.0 (breaking).** `despia-native` is the types and conveniences of the built-in `despia` object the app injects into every page. The package carries no catalog, bridge, job, event or surface code of its own: `despia.<id>.<action>(args, opts)`, `despia.on(id, name, fn)`, `despia.surface.open(options)` and `despia.DespiaError` are the app's own members, returned as they are, and a page works the same with and without this package. What the package adds: the `despia` import, the types (`despia-native/despia`, generated from the package manifests), React hooks (`useDespiaEvent`, `useDespiaAction`), the original `despia(command, watch)` form, `despia.legacy`, `isNative`, `platform`, `ui`, `module` and the framework adapters. Upgrading from 2.x: see [Upgrading from 2.x](#upgrading-from-2x).

> ### Part of Despia Convert
>
> This repository supports **Despia Convert** and Despia V4 WebView applications. Despia Convert is the fastest way to turn an existing web application into an iOS or Android app while keeping the existing web codebase.
>
> This project is actively supported for Convert and WebView-based applications.
>
> For projects that require fully native UI and native rendering, use **DSX Native**, Despia's native-first platform (SwiftUI on iOS, Jetpack Compose on Android). Convert applications can migrate to DSX Native later if deeper native UI or performance is required. Despia does not charge a migration fee.
>
> Current documentation: [docs.despia.com](https://docs.despia.com)

Add 50+ native iOS and Android capabilities to any web app (React, Vue, Angular, Svelte, Next.js, vanilla JS) through one typed `despia` object: real JSON arguments in, promises and events out. Plus native offline support, a local SQLite database, and an on-device streaming CDN, solving 15 years of hybrid-app problems with modern runtime architecture.

[![npm](https://img.shields.io/npm/v/despia-native)](https://www.npmjs.com/package/despia-native)

**[Full documentation](https://setup.despia.com)**

---

## Installation

```bash
npm install despia-native
# pnpm add despia-native
# yarn add despia-native
```

```js
import despia from 'despia-native';
```

Or via CDN:

```html
<!-- UMD -->
<script src="https://cdn.jsdelivr.net/npm/despia-native/index.min.js"></script>
```

```html
<!-- ESM -->
<script type="module">
  import despia from 'https://cdn.jsdelivr.net/npm/despia-native/+esm';
</script>
```

---

## Quick Start

```js
import { despia } from 'despia-native';   // the app's own `despia`, typed (the default export is the same object)

// Store a session token behind Face ID / Touch ID (survives reinstall)
await despia.vault.write({ key: 'sessionToken', value: 'abc123', locked: true });

// Read it back later (prompts biometric)
const { value } = await despia.vault.read({ key: 'sessionToken' });

// Listen for a package's event; the return value unsubscribes
const off = despia.on('state', 'change', (change) => console.log(change.keys));
```

No initialization. Open your app in the Despia runtime and it works; the app injects `despia` before your scripts. Every call is typed: TypeScript checks package ids, action names, arguments and results at compile time (the types come from the package manifests, so a package the app does not include is simply absent from a build's typings).

---

## Why Despia

Despia is a hybrid app runtime built on the web platform. The web handles what it's good at (logic, UI, routing, state, storage); everything else (biometrics, push, in-app purchases, background GPS, system pickers) is handed to a native engine through the `despia` object.

Works with any web codebase. Bring an existing app or start fresh with any framework, any build tool, any host. No framework lock-in, no proprietary hosting, nothing to migrate.

Full native offline support. [`@despia/local`](https://www.npmjs.com/package/@despia/local) serves your web build from `http://localhost`, and the [Local CDN](https://setup.despia.com/local-cdn) streams cached media from device storage. For on-device database options, see the [current Despia documentation](https://docs.despia.com). File transfers stream between native storage and the web layer without loading into the JS heap.

Push, monetization, ads, and attribution are built in: OneSignal, RevenueCat, AdMob, AppsFlyer. Pre-wired into the runtime, configured from the Despia dashboard, called from web code. Builds, signing, and store submission run from the browser. No Xcode, no Android Studio.

---

## Contents

- [Why Despia](#why-despia)
- [Environment Detection](#environment-detection)
- [For AI Coding](#for-ai-coding)
- [API Reference](#api-reference)
- [Instant Launch manifest (CLI)](#instant-launch-manifest-cli)
- [Deployment Models](#deployment-models)
- [Features](#features)
- [Capability Reference](#capability-reference)
- [Safe Area](#safe-area)
- [Extending the Runtime](#extending-the-runtime)
- [Web Native vs React Native](#web-native-vs-react-native)
- [Publishing](#publishing)
- [MCP Server](#mcp-server)
- [How It Works](#how-it-works)
- [Support](#support)

---

## Environment Detection

The built-in `despia` exists only inside the Despia runtime. In a plain browser `despia.isNative` is `false` and the package members (`despia.haptics`, `despia.on`, ...) are `undefined`, so gate native calls in one place:

```js
if (despia.isNative) {
  await despia.haptics.impact({ style: 'light' });
} else {
  window.location.href = webCheckoutUrl;
}
```

To check up front, read the user agent:

```js
const isDespia = navigator.userAgent.toLowerCase().includes('despia');

const isDespiaIOS = isDespia && (
  navigator.userAgent.toLowerCase().includes('iphone') ||
  navigator.userAgent.toLowerCase().includes('ipad')
);

const isDespiaAndroid = isDespia && navigator.userAgent.toLowerCase().includes('android');

if (isDespia) despia.haptics.impact({ style: 'light' });
```

---

## For AI Coding

Full API context: [`llms.txt`](https://setup.despia.com/llms.txt).

- Import the named export: `import { despia } from 'despia-native'` (the default export is the same object). It is the app's built-in `window.despia`; do not reimplement it
- Use `despia.<id>.<action>({ ...args })` with the snake_case ids and action names of the manifests; it returns a Promise and rejects with `despia.DespiaError`
- Pass plain JSON objects as arguments; do not build query strings or URL-encode values
- Subscribe with `despia.on(id, name, fn)` or `despia.<id>.on(name, fn)` and call the returned function to unsubscribe
- Never write `window.despia` directly; the original `despia(command, watch)` form is the only supported way to send a protocol URL
- There is no `.init()`, `.ready()`, or `.setup()`; nothing needs initialization
- Do not mock or reimplement the SDK; mock implementations will not trigger the native runtime on real devices
- Gate native calls with the environment check above (`despia.isNative`)
- For Local Server apps, install via a package manager so the SDK ships with the build
- Do not `await` `localcdn://write` with a watch key; use `window.contentServerChange`
- For the upload API, read `window.location.host`; don't hardcode ports

---

## API Reference

Everything in this section except `despia.legacy`, `isNative`, `platform`, `ui` and `module` is the built-in `despia` of the app (the package returns it as it is). The types are in `despia-native/despia`, generated from the package manifests: one interface per package with each action's arguments and result and each event's payload.

### `despia.<id>.<action>(args?, opts?)`

Calls a package's action with a plain JSON object and returns a `Promise` of its result. Package ids and action names are the manifests' snake_case names, unchanged. It rejects with a `DespiaError` (`code`, `message`, `data`). `opts` is `{ onEvent(name, value), signal, timeoutMs }`: `onEvent` hears the events of that call (a job reports `progress`, `log` and `done` through it), `signal` stops the wait locally, and `timeoutMs` bounds it.

```ts
const { value } = await despia.vault.read({ key: 'sessionToken' });
await despia.haptics.impact({ style: 'light' });
const job = await despia.ffmpeg.run({ input: file }, { onEvent: (name, v) => name === 'progress' && bar.set(v.percent) });
```

A call to an action the app does not export to pages (a native-only action, or one that does not exist) rejects with `unknown_action`, the same reply for both.

### `despia.on(id, name, listener)` and `despia.<id>.on(name, listener)`

Subscribes to one page event of a package. Both return an `off()` function.

```ts
const off = despia.on('state', 'change', (change) => render(change));
const offToo = despia.state.on('change', (change) => render(change));
off();
```

In React, the hooks do the subscription for the life of a component:

```tsx
import { useDespiaEvent, useDespiaAction } from 'despia-native/react';

useDespiaEvent('state', 'change', (change) => setKeys(change.keys));          // despia.on, unsubscribed on unmount
const impact = useDespiaAction('haptics', 'impact');                           // { run, status, value, error }
<button onClick={() => impact.run({ style: 'light' })}>Tap</button>
```

`useDespiaAction(id, action).run(args, opts)` calls `despia.<id>.<action>(args, opts)`, settles `status` (`'idle' | 'pending' | 'done' | 'error'`), and rejects as the call does. The hooks call the built-in layer and nothing else; a test fails the package if any of its code touches the app's transport directly.

### `despia.surface.open(options)`

Opens a surface: a second area of the same page, shown in a native host. `despia.surface` is a member of the app's built-in `despia`; the package returns it as it is. It shares the page's JavaScript runtime and state, so there is nothing to sync. It needs an app build that supports surfaces.

```js
try {
  const sheet = await despia.surface.open({ host: 'sheet', detent: 'half' });
  sheet.document.body.textContent = 'Hello';       // draw into it from the page
  sheet.addEventListener('close', () => {});       // fires once, however it closes
  sheet.close();
} catch (error) {
  if (error.code !== 'unsupported') throw error;   // for example: not in the app
}
```

| Option   | Type                               | Description |
| -------- | ---------------------------------- | ----------- |
| `host`   | `'sheet'`, `'drawer'` or `'slot'`  | Required. Which hosts work depends on the app build; one it lacks answers `unsupported` |
| `detent` | `'half'` or `'full'`               | Sheet height |
| `edge`   | `'start'` or `'end'`               | Drawer side; the app's default is `'end'` |
| `target` | `Element`                          | Required for `'slot'`: a mounted despia element |
| `layer`  | integer, 0 or more                 | A higher layer draws above; the app's default is 0 |
| `styles` | boolean                            | Copy the page's styles into the surface; default `true` |

A field the host does not use is ignored. Any other `detent`, `edge` or `layer` value is `bad_options` on every host. For `'slot'`, the target must be in the document, with `despia-ui-state="mounted"` and a slot id in `despia-ui-slot` or `data-despia-ui-slot` when the open's turn comes; the id is sent to the app, never the element. A slot the app releases closes its surface and fires `close`.

The surface has `id`, `host`, `window`, `document` and `close()`. Its document starts empty, and the page's styles are copied into it and kept in sync: `<style>` and stylesheet `<link>` elements, rules added through the CSSOM, `document.adoptedStyleSheets` and the attributes of `<html>`. Pass `styles: false` to copy nothing. Do not load scripts into it, and do not navigate it. A reload of the page closes every surface.

Rejections carry `error.code`: `bad_options`, `unsupported`, `forbidden_frame` (not the top frame), `forbidden_origin` (not an https page of your own domain, so Local Server pages are refused), `claim_failed` or `limit_reached` (the app limits how many surfaces are open at once and refused one more).

**If your page already has a `window.surface`:** up to 1.1, `despia.surface` read that variable, and it still does (deprecated, with one console notice). Read `window.surface` or `despia.legacy.variable('surface')` instead. When the variable is an object or function without an `open` of its own, the SDK adds a hidden `open` to it, so `despia.surface.open` works too. When it is a string, number, boolean, `null`, has its own `open` (a `<dialog id="surface">`, for example) or cannot take a property, `despia.surface.open` is not available on that page until the variable is renamed. A page element with `id="surface"` counts as `window.surface`.

### Framework adapters

One subpath per framework. Each opens a surface, closes it, and gives you the framework's own way to draw into it, so one store drives the page and the surface. The surface follows `open`; it also takes every option of `despia.surface.open`, plus `onClose` (the host or `surface.close()` closed it) and `onError` (the open was refused). Set your `open` flag back to `false` in `onClose` (with `mountSurface`, also pass it to `update`): a closed or refused surface is not opened again until the options change. The frameworks are optional peer dependencies; install the one you use.

| Subpath | Use | Draw with | Tested with |
| ------- | --- | --------- | ----------- |
| `despia-native/vanilla` | `mountSurface(options, render)` | the DOM, in `render(surface)` | |
| `despia-native/react` | `useSurface(options)` | `createPortal` | React 18.3, 19.3 |
| `despia-native/preact` | `useSurface(options)` | `createPortal` from `preact/compat` | Preact 10.29 |
| `despia-native/vue` | `useSurface(options)` | `<Teleport>` | Vue 3.5 (needs 3.3 or later) |
| `despia-native/svelte` | `useSurface(options)` and `renderInSurface(store, Component)` | a component | Svelte 5.59 (Svelte 5 only) |
| `despia-native/solid` | `useSurface(options)` | `<Portal mount>` | Solid 1.9 |
| `despia-native/alpine` | `Alpine.plugin(surface)` | `<template x-surface="options">` | Alpine 3.17 |
| `despia-native/angular` | `injectSurface(options)` and `injectSurfacePortal(surface, template)` | an `<ng-template>` | Angular 21.2 |
| `despia-native/lit` | `new SurfaceController(host, options, template)` | the template | Lit 3.3 |
| `despia-native/qwik` | `useSurface(options)` and `useSurfacePortal(surface, ref)` | the element in `ref` | Qwik 1.20 |

```jsx
// React
const surface = useSurface({ host: 'sheet', open, onClose: () => setOpen(false) });
return surface && createPortal(<Cart />, surface.document.body);
```

```vue
<!-- Vue -->
<script setup>
const open = ref(false);
const sheet = useSurface(() => ({ host: 'sheet', open: open.value, onClose: () => { open.value = false; } }));
</script>
<template>
  <Teleport v-if="sheet" :to="sheet.document.body"><Cart /></Teleport>
</template>
```

```svelte
<!-- Svelte: call in the component, so the context is shared -->
<script>
  const sheet = useSurface(derived(open, (value) => ({ host: 'sheet', open: value, onClose: () => open.set(false) })));
  onDestroy(renderInSurface(sheet, Cart, { context: getAllContexts() }));
</script>
```

```html
<!-- Alpine: one root element in the template; $surface is the surface -->
<template x-surface="{ host: 'sheet', open: show, onClose: () => show = false }">
  <div x-text="$store.cart.count"></div>
</template>
```

```ts
// Angular: the template needs one root element
readonly surface = injectSurface(() => ({ host: 'sheet', open: this.open(), onClose: () => this.open.set(false) }));
readonly sheet = viewChild<TemplateRef<unknown>>('sheet');
constructor() { injectSurfacePortal(this.surface, this.sheet); }
```

```js
// Lit
sheet = new SurfaceController(this,
  () => ({ host: 'sheet', open: this.open, onClose: () => { this.open = false; } }),
  () => html`<button @click=${this.add}>Add</button>`);
```

```tsx
// Qwik: onClose and onError are QRLs; the element in `ref` is the only child of a hidden wrapper
const surface = useSurface(options);            // a useStore: { host: 'sheet', open: false }
const body = useSignal<Element>();
useSurfacePortal(surface, body);
return <div hidden><div ref={body}>{surface.value ? <Cart /> : null}</div></div>;
```

Limits: a component's own scoped or shadow-root styles are not part of the page's styles (Lit `static styles` do not reach the surface). Code that listens on the page's `document` or `window` does not hear events from a surface.

### `despia.legacy`

```ts
despia.legacy.variable('appsFlyerUID');                                  // window value now
await despia.legacy.variable('pushToken', { wait: true, timeoutMs: 5000 }); // when it changes
await despia.legacy.call('getappversion://', ['versionNumber']);         // same as despia(command, watch)
```

`name` must be a plain identifier (letters, digits, `_`, `$`, up to 64 characters) or the call throws a `TypeError`. Names the browser or the SDK's own channels use are refused too, as is every name that begins with `__`. These rules are for `despia.legacy.variable` only; they do not apply to vault keys.

`despia.<name>` resolves in this order: a member a page assigned (`despia.surface = x`, and after `despia.call = x`, `despia.call` returns `x`); the function's own members (`call`, `apply`, `bind`, `length`, `name`, ...); the package's own words (`legacy`, `isNative`, `platform`, `ui`, `module`); the built-in layer's members (`on`, `surface`, `version`, `DespiaError`) and its packages, that is the ids `despia-native/despia` declares (so `despia.location` is the layer's package although `window.location` exists); then a window variable the app injected (`despia.onesignalplayerid` is `window.onesignalplayerid`, not an empty namespace); and last any other name, which the layer answers with a package namespace (a custom package). A custom (undeclared) package whose id is also a window variable on the page resolves to the window value through `despia.<id>`; it stays reachable through `window.despia.<id>`.

### Upgrading from 2.x

2.x shipped its own catalog and bridge client. 3.0 removes them; the built-in layer does the work.

| 2.x | 3.0 |
| --- | --- |
| `despia.vault.get({ key })`, `despia.haptics.success()` (the package's catalog) | `despia.vault.read({ key })`, `despia.haptics.notification({ style: 'success' })`: the app's package names, typed by `despia-native/despia` |
| camelCase aliases (`appVersion`) | snake_case action names only (`app_version`) |
| `despia.<feature>.run(args, callbacks)` returning a `Job` with `job.result`, `job.cancel()` | `await despia.<id>.<action>(args, { onEvent, signal })`; the job events arrive through `onEvent` |
| `{ status, ...payload }` outcomes | the value the action returns |
| `despia.on(listener)` (every packet) | `despia.on(id, name, fn)` (one event of one package) |
| `despia.jobs`, `despia.bridge`, `despia.ready()`, `despia.LIMITS` | removed |
| `not_in_app` and the SDK-made codes | none: in a browser `despia.isNative` is `false` and the members are `undefined` |
| a script tag (`<script src="…/despia-native">`) set `window.despia` to the package | the same, and the function keeps the layer it found: `window.despia` stays callable (`despia('scheme://…')` works) and carries `version`, `on`, `DespiaError` and the packages |
| a call over a protocol URL when the app lacks the action | `despia(command, watch)` and `despia.legacy.call`, unchanged |
| `features.d.ts`, `npm run generate` for features | `despia.d.ts`, regenerated from the app's manifests (`node scripts/sync-despia-types.js <convert checkout>`) |

### Errors

Rejections are `despia.DespiaError` instances (the app's class) with a `code`, a `message` and `data`. The codes are the app's: `bad_args`, `unknown_action`, `permission_denied`, `timeout`, `cancelled`, and the codes a package defines. `despia.module` (the element methods, below) rejects with this package's own `DespiaError` where there is no built-in layer.

### TypeScript

Types ship with the package. `import { despia } from 'despia-native'` is typed by `despia-native/despia`, so an action's arguments and result and an event's payload are checked at compile time:

```ts
import { despia } from 'despia-native';
import type { Despia, Despia_vault } from 'despia-native/despia';

const read: Despia_vault['read'] = despia.vault.read;
```

`despia.d.ts` lists every package of the app's catalog (a build's own typings carry only the packages it includes). It is generated, never edited: `node scripts/sync-despia-types.js [--check] <convert checkout>` copies it from the convert repository's generator, and `catalog/DESPIA-TYPES-SOURCE` names the commit.

---

## Instant Launch manifest (CLI)

Publish `/.well-known/despia/instant-launch.json` (schema `despia.convert.instant-launch/1`) from your build folder, so the app saves exactly your files and checks each one against its SHA-256 and size:

```sh
despia instant-launch generate dist            # every file hashed, version one above the last published
despia instant-launch revoke <generation id>   # devices drop that version now
despia instant-launch min-version 12           # devices drop any saved version below 12
despia instant-launch rollback --dir dist      # the previous version's files again, with a higher version; the current one is revoked
```

Until the `despia` command ships, run the same file directly: `node node_modules/despia-native/cli/instant-launch.js generate dist`. Every manifest is checked with the app's own rules before it is written (a device would drop anything else), and each published version is kept in `.despia/instant-launch/` (commit it or keep it in CI cache), which `rollback` reads and which keeps versions rising after the build folder is wiped. `--json` prints a machine-readable result, `--dry-run` writes nothing, `--help` lists every option.

---

## Deployment Models

**Remote hydration (default).** Binary ships without web assets; Despia fetches the current build on launch. Web updates do not require store resubmission.

**Local Server.** Build is cached on-device and served from `http://localhost`. See [Local Server](#local-server).

**Version gating.** Use [`despia-version-guard`](https://www.npmjs.com/package/despia-version-guard) to gate features by minimum runtime version:

```jsx
import { VersionGuard } from 'despia-version-guard';

<VersionGuard min_version="21.0.3">
  <NewFeature />
</VersionGuard>
```

---

## Features

Examples that call `despia.<id>.<action>` use the app's built-in layer: they work in an app build that includes the package (see `despia-native/despia` for every name, argument and result). The other features below are called with a protocol URL, `despia('feature://action?…')`, which keeps working.

### RevenueCat In-App Purchases

```js
// Direct purchase
await despia('revenuecat://purchase?external_id=' + userId + '&product=monthly_premium_ios');
```

The built-in layer exposes the full RevenueCat surface as `despia.revenuecat.*` (`present_paywall`, `purchase`, `customer_info`, `restore`, `offerings`, ... all typed in `despia-native/despia`), and a `customer_info` event when the customer changes. Verify entitlement before unlocking (via your backend webhook, or by reading the store directly):

```js
despia.on('revenuecat', 'customer_info', ({ customer }) => {
  if (customer.active_subscriptions.includes('monthly_premium_ios')) unlockPremium();
});
```

In the browser, fall back to a RevenueCat Web Purchase Link.

[Intro](https://setup.despia.com/native-features/revenuecat/introduction) · [Reference](https://setup.despia.com/native-features/revenuecat/reference)

---

### Push Notifications

Permission and OneSignal registration happen automatically at launch. Link the device to your user on every authenticated load:

```js
despia(`setonesignalplayerid://?user_id=${userId}`);

// Check permission
const { nativePushEnabled } = await despia('checkNativePushPermissions://', ['nativePushEnabled']);
if (!nativePushEnabled) despia('settingsapp://');

// Local scheduled notification
despia('sendlocalpushmsg://push.send?s=60&msg=Hello&!#Title&!#https://myapp.com');
```

Configure OneSignal with **Native iOS** and **Native Android** as platforms, then send remote pushes from your backend with the OneSignal REST API.

[Intro](https://setup.despia.com/native-features/onesignal/introduction) · [Reference](https://setup.despia.com/native-features/onesignal/reference)

---

### Identity Vault

Encrypted key-value storage backed by iCloud KV (iOS) and Android App Backup. Values survive uninstall and sync across a user's own devices. Set `locked=true` to require Face ID, Touch ID, or fingerprint on read.

```js
// Write
await despia.vault.write({ key: 'sessionToken', value: 'abc123', locked: true });

// Read (prompts biometric if locked)
const { value: sessionToken } = await despia.vault.read({ key: 'sessionToken' });
```

`vault.read` rejects if the key doesn't exist. Wrap in try/catch.

[Docs](https://setup.despia.com/native-features/storage-vault)

---

### OAuth Authentication

Opens a secure browser session (`ASWebAuthenticationSession` / Chrome Custom Tabs). A deeplink with the `oauth/` prefix closes the session and returns to your WebView.

```js
const redirectUri = isDespia
  ? 'https://yourapp.com/native-callback.html'
  : 'https://yourapp.com/auth/callback';

const authUrl = `https://provider.com/oauth/authorize?client_id=xxx&redirect_uri=${encodeURIComponent(redirectUri)}`;

if (isDespia) {
  despia(`oauth://?url=${encodeURIComponent(authUrl)}`);
} else {
  window.location.href = authUrl;
}
```

In `public/native-callback.html` (plain HTML, not a framework route, so the hash isn't stripped on navigation):

```html
<script>
  var hash  = new URLSearchParams(window.location.hash.substring(1));
  var token = hash.get('access_token');
  if (token) window.location.href = '{yourscheme}://oauth/auth?access_token=' + encodeURIComponent(token);
</script>
```

Deeplink format: `{yourscheme}://oauth/{path}?params`. Without the `oauth/` prefix the browser session stays open.

[Docs](https://setup.despia.com/native-features/oauth/introduction)

---

### AppsFlyer Attribution

iOS today, Android soon. Enable in **Despia > App > Settings > Integrations > AppsFlyer** with your dev key.

```js
// Attribution available on every launch
despia.legacy.variable('appsFlyerAttribution')
despia.legacy.variable('appsFlyerReferrer')
despia.legacy.variable('appsFlyerUID')

// After login
despia('appsflyer://set_user_id?customer_user_id=' + encodeURIComponent(userId));

// Log an event (af_-prefixed events map to Meta and TikTok automatically)
const values = { af_revenue: 9.99, af_currency: 'USD' };
despia('appsflyer://log_event?event_name=af_purchase&event_values=' + encodeURIComponent(JSON.stringify(values)));
```

[Intro](https://setup.despia.com/analytics/appsflyer/introduction) · [Attribution](https://setup.despia.com/analytics/appsflyer/attribution)

---

### GPS Location

```js
// The built-in layer's location package: see despia.location in despia-native/despia (its calls and the `fix` event).
const off = despia.on('location', 'fix', (point) => console.log(point));
```

[Docs](https://setup.despia.com/native-features/gps-location)

---

### Apple Health (HealthKit)

iOS only. Gate behind `isDespiaIOS`. Permissions are requested on first call per identifier.

```js
// Read
const { healthkitResponse } = await despia(
  'readhealthkit://HKQuantityTypeIdentifierStepCount?days=7',
  ['healthkitResponse']
);

// Write
despia('writehealthkit://HKQuantityTypeIdentifierBodyMass//74.5');

// Observe and POST to your backend on change
despia('healthkit://observe?types=HKQuantityTypeIdentifierStepCount&frequency=hourly&server=https://api.example.com/webhook');
```

Any `HKQuantityTypeIdentifier`, `HKCategoryTypeIdentifier`, `HKWorkoutTypeIdentifier`, or `HKCharacteristicTypeIdentifier` works.

[Docs](https://setup.despia.com/health-data/apple-health)

---

### File and Media Operations

Standard HTML file inputs route to native UI with events delivered back to the input:

```html
<input type="file">                                       <!-- Action sheet -->
<input type="file" accept="image/*">                      <!-- Image gallery -->
<input type="file" accept="video/*">                      <!-- Video gallery -->
<input type="file" accept="image/*" capture="environment"><!-- Camera -->
```

```js
despia('takescreenshot://');
despia('savethisimage://?url=https://example.com/image.jpg');
despia('file://https://example.com/document.pdf');
despia('shareapp://message?=Check%20this%20out&url=https://myapp.com');
```

[File sharing](https://setup.despia.com/native-features/file-sharing) · [Camera roll](https://setup.despia.com/native-features/camera-roll)

---

### AdMob Inline Ads

Ads render as real DOM elements via Google's WebView API for Ads. Enable in **Despia > App > Settings > AdMob**, then use standard AdSense, Google Publisher Tag, or IMA tags. No SDK calls from web.

[Inline ads](https://setup.despia.com/native-features/admob/inline-ads) · [Rewarded](https://setup.despia.com/native-features/admob/rewarded-ads)

---

### Web Payment Request API

Apple Pay and Google Pay work through the standard Payment Request API with no Despia-specific calls.

```js
const request = new PaymentRequest(
  [{ supportedMethods: 'https://apple.com/apple-pay' }],
  { total: { label: 'Total', amount: { currency: 'USD', value: '9.99' } } }
);
await (await request.show()).complete('success');
```

[Docs](https://setup.despia.com/native-features/external-links)

---

### Local Server

Caches the web build on-device and serves it from `http://localhost` for offline launch. Updates are detected and swapped atomically on the next launch.

```bash
npm install --save-dev @despia/local
```

```js
// vite.config.js (also Webpack, Rollup, Nuxt, SvelteKit, Astro, Remix, esbuild)
import { despiaLocalPlugin } from '@despia/local/vite';

export default {
  plugins: [despiaLocalPlugin({ outDir: 'dist', entryHtml: 'index.html' })],
};
```

Or run `npx despia-local dist` after any build. Deploy as normal.

[Intro](https://setup.despia.com/local-server/introduction) · [Reference](https://setup.despia.com/local-server/reference)

---

### Local CDN

Cache remote files on-device for offline playback and background downloads. Transfers use `NSURLSession` / `WorkManager` and continue when the app is closed, with Live Activity (iOS) or system tray (Android) progress.

```js
// Called on download complete
window.contentServerChange = (item) => {
  // item.local_cdn, item.cdn, item.index, item.size, item.status, item.local_path
};

// Start a download. Do NOT await with a watch key.
despia(`localcdn://write?url=${remoteUrl}&filename=videos/clip.mp4&index=clip_1`);

// Query cache
const { cdnItems } = await despia('localcdn://query', ['cdnItems']);
```

Play cached media from the `local_cdn` URL. For uploads, POST to `http://${window.location.host}/api/upload` (Local Server only).

[Intro](https://setup.despia.com/local-cdn/introduction) · [Reference](https://setup.despia.com/local-cdn/reference)

---

### Web Storage APIs

The app runs on a real origin, so `localStorage`, `IndexedDB`, and Web Crypto work normally. For data that must survive uninstall or be locked behind biometrics, use [Identity Vault](#identity-vault).

---

### Haptic Feedback

```js
await despia.haptics.impact({ style: 'light' });          // 'light' | 'medium' | 'heavy'
await despia.haptics.notification({ style: 'success' });   // 'success' | 'warning' | 'error'
```

[Docs](https://setup.despia.com/native-features/haptic-feedback)

---

### UI Controls and Styling

```js
despia('spinneron://');
despia('spinneroff://');
despia('hidebars://on');                     // Hide status bar
despia('hidebars://off');
despia('statusbarcolor://{255, 255, 255}');  // RGB
despia('statusbartextcolor://{black}');      // black | white
despia('settingsapp://');                    // Open native app settings
despia('reset://');
```

[Safe areas](https://setup.despia.com/native-features/safe-areas) · [App settings](https://setup.despia.com/native-features/app-settings)

---

### App Information and Device Data

```js
const { versionNumber, bundleNumber } = await despia('getappversion://', ['versionNumber', 'bundleNumber']);
const uuid          = await despia('get-uuid://', ['uuid']);
const storeLocation = await despia('getstorelocation://', ['storeLocation']);
const { trackingDisabled } = await despia('user-disable-tracking://', ['trackingDisabled']);
```

[Device indexing](https://setup.despia.com/native-features/device-indexing) · [Store location](https://setup.despia.com/native-features/store-location) · [App privacy](https://setup.despia.com/native-features/app-privacy)

---

### Clipboard

```js
const { clipboarddata } = await despia('getclipboard://', ['clipboarddata']);
```

[Docs](https://setup.despia.com/native-features/clipboard)

---

### Contacts

```js
const { contacts } = await despia('readcontacts://', ['contacts']);
```

[Docs](https://setup.despia.com/native-features/contact-access)

---

## Capability Reference

**Core.** Identity Vault, Face ID / Touch ID / fingerprint, background GPS, contacts, clipboard, haptics, native file system, image saving, background audio, local push, status bar controls, safe area CSS variables, device orientation, zoom lock, sleep lock, fullscreen, splash screen, iOS Home Widgets, Siri Shortcuts, native share, AirPrint, screen shield, PkPass for mobile wallets.

**SDK bridges.** RevenueCat, OneSignal, AppsFlyer, AdMob, HealthKit.

**Infrastructure.** ATT compliance, vendor ID, store location, jailbreak detection, App Clips, Share Extensions, Home Widget configuration.

**Web interception.** `<input type="file">` routes to the native action sheet; `capture` opens the camera; `accept` filters to media gallery. Deeplinks and HTTPS deeplinks are handled natively.

---

## Native Members

```js
import despia from 'despia-native';

despia.isNative;                      // true in the app, correct at first render
despia.platform;                      // 'ios' | 'android' | 'web'
despia.ui.supports('despia-maps-view'); // this build has it and this OS can mount it; false in a browser
await despia.module.maps.view.camera({ ref: 'stops', zoom: 15 });   // <package>.<component>.<method>({ ref, ...args })
```

- A member the package does not define is read from the object the app merges into `window.despia` (for example `despia.ui.mount`), then from `window`.
- In a browser the package adds the class `despia-web` to `<html>`; the app sets `despia-native` and `data-despia` itself, before first paint.
- `despia.module` rejects with `bad_args` (path, `ref` or `id` wrong), `unsupported_platform` (a browser, or a build with no `ui.call`), or the code the app answers (`not_mounted`, `unknown_method`, ...). It sends `{ ref | id, method, args }` to the app's `ui.call`.

## Safe Area

Top and bottom safe area insets are exposed as CSS custom properties:

```css
.header { padding-top: var(--safe-area-top); }
.footer { padding-bottom: var(--safe-area-bottom); }
```

Left and right insets are not exposed.

[Docs](https://setup.despia.com/native-features/safe-areas)

---

## Extending the Runtime

Intercept any custom scheme in `WebViewController.swift` (iOS) or `MainActivity.java` (Android), run native code, write the result back as a window variable. The SDK resolves it the same way as built-in schemes.

```swift
// iOS
if requestURL.absoluteString.hasPrefix("mycustom://") {
    webView.evaluateJavaScript("window.myResult = '\(runMyNativeCode())';")
    decisionHandler(.cancel)
    return
}
```

```java
// Android
if (url.startsWith("mycustom://")) {
    webView.evaluateJavascript("window.myResult = '" + runMyNativeCode() + "';", null);
    return true;
}
```

```js
// Web
const { myResult } = await despia('mycustom://', ['myResult']);
```

Full Xcode and Android Studio project export is available for custom native code.

---

## Web Native vs React Native

This SDK is for web-native apps (React, Vue, Angular, Svelte, Next.js, Vite, Nuxt, vanilla JS) running inside the Despia runtime. It is not for React Native, Expo, or native mobile development.

---

## Publishing

iOS and Android store deployment runs from the web editor. Cloud Mac Mini infrastructure handles code signing, provisioning, and submission.

[iOS](https://setup.despia.com/deployment/apple-ios/automatic) · [Android](https://setup.despia.com/deployment/google-android/automatic)

---

## MCP Server

Point your AI assistant at the Despia MCP for the full `despia-native` API.

[![Install in Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://despia.com/mcp/cursor)
[![Install in VS Code](https://img.shields.io/badge/Install_in_VS_Code-007ACC?logo=visualstudiocode&logoColor=white)](https://despia.com/mcp/vs-code)

For web builders (Lovable, Bolt, v0), paste: `https://setup.despia.com/mcp`.

[Setup guide](https://setup.despia.com/mcp-server)

---

## How It Works

The app injects one object, `window.despia`, into every page before your scripts (the built-in layer). The package does not talk to the app; it hands you that object, typed:

```js
// When you call:
await despia.vault.read({ key: 'sessionToken' });

// the app's own `despia` runs the call and answers with the value, or rejects with a DespiaError.
```

A page that never imports the package behaves the same: `window.despia.vault.read(...)` is the same function. The package adds the types, the React hooks and the conveniences listed at the top, and it never calls native code itself; a test scans its source to keep it that way.

The original `despia('scheme://…', ['variable'])` call is still supported and behaves exactly as before.

No dependencies, no initialization, no lifecycle to manage.

---

## Support

[npm@despia.com](mailto:npm@despia.com)

## Component elements for React (`despia-native/react`)

Every native component is a custom element (`<despia-maps-view>`). `despia-native/react` exports one wrapper per component, generated from the component catalog (`catalog/ui-components.json`, rebuilt with `npm run generate`). A wrapper assigns props as properties (arrays and objects pass through as they are), turns each `onX` prop into a DOM listener for the component's event, and forwards the ref to the element. It works in React 18 and 19. React 19 may also use the tag itself.

```jsx
import { DespiaMapsView, useDespiaRef, useNative } from 'despia-native/react';

function Stops({ rows }) {
  const map = useDespiaRef('despia-maps-view');   // the element, typed with its properties and methods
  const native = useNative();                      // despia.isNative, false while hydrating
  return <DespiaMapsView ref={map} className="h-64 w-1/2" markers={rows} onMapTap={(e) => select(e.detail)} />;
}
```

Types for every component are in `despia-native/types` (`DespiaMapsViewElement`, `DespiaElementTagNameMap`, and `HTMLElementTagNameMap` gains the `despia-*` tags).

## Component elements for Vue 3 (`despia-native/vue`)

The components are custom elements; Vue needs to know that, and `despia-native/vue` types every one of them for templates.

```js
// vite.config.js
import vue from '@vitejs/plugin-vue';
import { isDespiaElement } from 'despia-native/vue';
export default { plugins: [vue({ template: { compilerOptions: { isCustomElement: isDespiaElement } } })] };
```

```vue
<script setup lang="ts">
import { ref } from 'vue';
const rows = ref([{ id: 'a', lat: 52.52, lng: 13.4 }]);
const map = ref<HTMLElementTagNameMap['despia-maps-view']>();
</script>
<template>
  <despia-maps-view ref="map" class="h-64 w-1/2" :markers="rows" mapType="satellite" @maptap="(e) => select(e.detail)" />
  <button @click="map && (map.camera = { lat: 52.52, lng: 13.4, zoom: 15 })">Zoom</button>
</template>
```

- Vue sets a DOM property when the element has one (`key in el`), so arrays and objects pass through as they are. Write multi-word properties in camelCase (`mapType`); `map-type` is an attribute.
- Types: `GlobalComponents` gains every component (`DespiaMapsView` and `'despia-maps-view'`) with typed properties and `onMaptap`-style event props (the DOM event name with `on`). Volar checks `@maptap` and `:markers` against them. `DespiaMapsViewVueProps` and the other prop types are exported.
- If the element class is defined after your app mounts, add `app.use(DespiaElements)` and bind arrays and objects with `.prop` (`:markers.prop="rows"`). Values written before the definition are applied through the accessor once it exists, for the elements in the document at that moment (not for detached elements, such as a `<KeepAlive>` cache, or elements inside a shadow root). When the class is defined first (the app's native shim does this before your code), neither is needed.

## Component elements for Svelte 5 (`despia-native/svelte`)

```svelte
<script lang="ts">
  let rows = $state.raw([{ id: 'a', lat: 52.52, lng: 13.4 }]);
  let map: HTMLElementTagNameMap['despia-maps-view'];
</script>
<despia-maps-view bind:this={map} class="h-64 w-1/2" markers={rows} mapType="satellite" onmaptap={(e) => select(e.detail)}></despia-maps-view>
<button onclick={() => map.camera = { lat: 52.52, lng: 13.4, zoom: 15 }}>Zoom</button>
```

- Svelte writes an attribute as a property when the element has one, so arrays and objects pass through (use `$state.raw` when the element should receive the very array you hold).
- Types: `SvelteHTMLElements` gains every tag, with typed properties and `onmaptap`-style event props, and `bind:this` is typed through `HTMLElementTagNameMap`. `DespiaMapsViewSvelteProps` and the other prop types are exported.
- If the element class is defined after your app mounts, call `watchDespiaElements()` once at start. Properties Svelte wrote before the definition are applied through the accessor once it exists, for the elements in the document at that moment (not for detached elements or elements inside a shadow root).

## Component elements for Solid (`despia-native/solid`)

Solid needs no wrapper: a native component is a custom element, and `prop:` and `on:` are Solid's own forms for a property and a DOM listener. `import 'despia-native/solid'` registers the JSX types of every component (generated from `catalog/ui-components.json`), so a wrong property type, an event `detail` that is not there or a property the component does not declare fails to compile.

```jsx
import 'despia-native/solid';
function Stops(props) {
  let map;
  return <despia-maps-view ref={map} class="block h-64 w-1/2" prop:markers={props.rows} prop:mapType="satellite" on:maptap={(e) => select(e.detail)} />;
}
```

## Component elements for Preact (`despia-native/preact`)

Use the tag with the property names and `on<event>` handlers: `<despia-maps-view markers={rows} onmaptap={(e) => select(e.detail)} />`. `import 'despia-native/preact'` registers the JSX types and a small vnode hook. Preact writes a property only when the name is `in` the element, so an array given to an element whose class is not defined yet would become attribute text. For the despia- tags the hook takes the declared properties out of the vnode and writes them onto the element after it is created, and again through the class's accessors if the class is defined later. A property that was set and is later removed or `undefined` is reset, as in the React wrapper. It defines nothing itself: the native shim defines the classes. A `ref` (function or object) still receives the element.

## Component elements for Alpine (`despia-native/alpine`)

`x-effect` with a property write is the supported form, and `x-on:<event>` is the event. `x-bind:markers` would write attribute text, which cannot carry an array.

```html
<div x-data="{ rows: [{ id: 'a', lat: 52.52, lng: 13.4 }] }">
  <despia-maps-view class="block h-64 w-1/2" x-effect="$el.markers = rows" x-on:maptap="select($event.detail)"></despia-maps-view>
</div>
```

`Alpine.plugin(elements)` (`import { elements } from 'despia-native/alpine'`) adds the same write as a directive, `x-prop:markers="rows"` (the name may be written `maptype` or `map-type` for `mapType`, as HTML lowercases attributes). It writes once per change. A tag that is defined after the element was written still gets the value, for `x-effect` as well as `x-prop`, as long as `despia-native/alpine` is imported (that import is what watches for the definition). A property whose value becomes `undefined` is reset in `x-prop`, as in the React and Preact adapters.

## Component elements for Angular (`despia-native/angular`)

A component element is a custom element, so list `CUSTOM_ELEMENTS_SCHEMA` (from `@angular/core`) in `schemas`, bind arrays and objects as properties, and listen with the event's own name. `NO_ERRORS_SCHEMA` is not needed. The ahead-of-time compiler reads `schemas` statically and accepts only the symbol imported from `@angular/core`; `DESPIA_ELEMENTS_SCHEMA` is the same value for code it does not read (TestBed, JIT).

```ts
import { CUSTOM_ELEMENTS_SCHEMA, Component, viewChild } from '@angular/core';
import 'despia-native/angular';                      // once: upgrades an element whose class is defined after it was drawn
import type { DespiaMapsViewRef } from 'despia-native/angular';

@Component({
  selector: 'stops-map',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `<despia-maps-view #map class="block h-64 w-1/2" [markers]="rows" (maptap)="select($event.detail)"></despia-maps-view>`
})
export class StopsMap {
  rows = [{ id: 'a', lat: 52.52, lng: 13.4 }];
  map = viewChild<DespiaMapsViewRef>('map');         // ElementRef of the typed element; DespiaElementRef<'despia-maps-view'> works for any tag
  select(at: { lat: number; lng: number }) { /* ... */ }
}
```

With `strictTemplates`, `$event` is the typed `CustomEvent`, so a handler that asks for a detail the event does not carry does not compile. `@if` destroys the element and its native view; use `[hidden]` to keep it.

## Component elements for Lit (`despia-native/lit`)

`.markers=${rows}` and `@maptap=${fn}` need no wrapper. `import 'despia-native/lit'` upgrades an element, also inside a shadow root, whose class is defined after the template drew it. `despiaListener(tag, type, fn)` types the listener for one event; `DespiaMapsViewProps` (and `DespiaPropsMap`) and `DespiaEventMaps` hold the property and event types by tag, and `HTMLElementTagNameMap` types `querySelector('despia-maps-view')`.

```ts
import { LitElement, html } from 'lit';
import { despiaListener } from 'despia-native/lit';

class StopsMap extends LitElement {
  rows = [{ id: 'a', lat: 52.52, lng: 13.4 }];
  onTap = despiaListener('despia-maps-view', 'maptap', (e) => select(e.detail));   // e.detail is { lat, lng }
  render() {
    return html`<despia-maps-view class="block h-64 w-1/2" .markers=${this.rows} @maptap=${this.onTap}></despia-maps-view>`;
  }
}
```

Lit does not remove a listener from an element it drops from the page; the shim sends no events to a removed element, so nothing reaches it.

## Component elements for Qwik (`despia-native/qwik`)

Qwik writes props to attributes during server rendering, so arrays and objects are set in the browser: `setDespiaProps(el, { markers: rows })` inside `useVisibleTask$` (it also applies them when the class is defined later). Scalar properties and the `on-maptap$` handlers are typed on the JSX element; `markers={rows}` as an attribute does not type-check.

```tsx
import { component$, useSignal, useVisibleTask$ } from '@builder.io/qwik';
import { setDespiaProps } from 'despia-native/qwik';
import type { DespiaMapsViewElement } from 'despia-native/types';

export default component$(({ rows }: { rows: unknown[] }) => {
  const map = useSignal<DespiaMapsViewElement>();
  useVisibleTask$(({ track }) => { track(() => rows); if (map.value) setDespiaProps(map.value, { markers: rows }); });
  return <despia-maps-view ref={map} class="h-64 w-1/2" mapType="satellite" on-maptap$={(e) => select(e.detail)} />;
});
```

Qwik's event loader hears the element's `maptap` event whether or not it bubbles.
