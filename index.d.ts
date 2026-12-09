// index.d.ts - TypeScript definitions for Despia SDK

import type { Despia } from './despia';

// ---- wire types -------------------------------------------------------------

/**
 * Error codes. Native codes pass through unchanged; `not_in_app` and
 * `aborted` are produced by the SDK itself. The built-in layer's packages add their own.
 */
export type ErrorCode =
  | 'bad_request' | 'too_large' | 'unsupported_version'
  | 'forbidden_frame' | 'forbidden_origin'
  | 'unknown_feature' | 'feature_not_installed' | 'feature_disabled' | 'unknown_action'
  | 'bad_args' | 'rate_limited' | 'busy' | 'timeout' | 'cancelled' | 'navigated'
  | 'not_found' | 'permission_denied' | 'handler_error' | 'internal'
  | 'undeclared_dependency'
  | 'not_in_app' | 'unsupported_platform' | 'aborted'
  | (string & {});

// ---- errors -----------------------------------------------------------------

/**
 * Every rejection of a call is a DespiaError (the built-in layer's own class).
 * Check with `err instanceof despia.DespiaError` and branch on `err.code`.
 */
declare class DespiaError extends Error {
  constructor(code: ErrorCode, message?: string, path?: string);
  readonly name: 'DespiaError';
  readonly code: ErrorCode;
  /** Names the offending argument for `bad_args`. */
  readonly path?: string;
}
export type { DespiaError };

/** `despia.legacy`: the old scheme calls and window variables. */
export interface DespiaLegacy {
  /** Reads a variable the app injected the old way (`window[name]`) right now. */
  variable<T = unknown>(name: string): T | undefined;
  /**
   * Resolves when the variable becomes set and changes, or with `undefined`
   * after `timeoutMs` (default 30000).
   */
  variable<T = unknown>(name: string, opts: { wait: true; timeoutMs?: number }): Promise<T | undefined>;
  /** The same as `despia(command, watch)`. */
  call<T = Record<string, any>>(command: string, watch?: string[]): Promise<T | void>;
}

/**
 * Despia protocol command types
 */
type DespiaCommand = 
  | `widget://${string}`
  | `revenuecat://${string}`
  | `requestcontactpermission://`
  | `readcontacts://`
  | `backgroundlocationon://`
  | `backgroundlocationoff://`
  | `registerpush://`
  | `sendlocalpushmsg://${string}`
  | `getonesignalplayerid://`
  | `getappversion://`
  | `get-uuid://`
  | `takescreenshot://`
  | `scanningmode://auto`
  | `scanningmode://on`
  | `scanningmode://off`
  | `getstorelocation://`
  | `savethisimage://?url=${string}`
  | `reset://`
  | `user-disable-tracking://`
  | `spinneron://`
  | `spinneroff://`
  | `shareapp://message?=${string}&url=${string}`
  | `hidebars://on`
  | `hidebars://off`
  | `bioauth://`
  | `statusbarcolor://{${string}}`
  | `statusbartextcolor://{${string}}`
  | `lighthaptic://`
  | `heavyhaptic://`
  | `successhaptic://`
  | `warninghaptic://`
  | `errorhaptic://`
  | `haptic://${string}`
  | `purchase://${string}`
  | `push://${string}`
  | `camera://${string}`
  | `biometric://${string}`
  | `location://${string}`
  | `download://${string}`
  | `analytics://${string}`
  | `statusbar://${string}`
  | `file://${string}`
  | string; // Allow any string for future protocol extensions

/**
 * Where the app draws a surface. Which hosts work depends on the app build; one it lacks is `unsupported`.
 */
export type DespiaSurfaceHost = 'sheet' | 'drawer' | 'slot';

export interface DespiaSurfaceOptions {
  host: DespiaSurfaceHost;
  /** Used by the sheet: its height. */
  detent?: 'half' | 'full';
  /** Used by the drawer: the side it comes from. The app's default is `'end'`. */
  edge?: 'start' | 'end';
  /** Slot only, and required there: the mounted despia element that hosts the surface. */
  target?: Element;
  /** Integer of 0 or more; a higher layer draws above. The app's default is 0. */
  layer?: number;
  /**
   * Mirror the page's styles into the surface and keep them in sync (default `true`): every `<style>` and
   * stylesheet `<link>`, rules added through the CSSOM (CSS-in-JS), `adoptedStyleSheets`, and the attributes
   * of `<html>` such as Tailwind's `class="dark"`. Pass `false` to start with an unstyled document.
   */
  styles?: boolean;
}

export interface DespiaSurface extends EventTarget {
  readonly id: string;
  readonly host: DespiaSurfaceHost;
  readonly window: Window;
  /** The surface's own document. It starts with the page's styles (unless `styles: false`); the page draws into it. */
  readonly document: Document;
  /** Fires `close` once. A close by the native host fires the same event. */
  close(): void;
}

export type DespiaSurfaceErrorCode =
  | 'bad_options'
  | 'unsupported'
  | 'forbidden_frame'
  | 'forbidden_origin'
  | 'claim_failed'
  | 'limit_reached';

/** What `despia.surface.open` rejects with. */
export interface DespiaSurfaceError extends Error {
  code: DespiaSurfaceErrorCode;
}

/** The native `despia.ui` page API. Its members come from the app, so they are open; `supports` and `capabilities` are the package's. */
export interface DespiaUi {
  supports(tag: string): boolean;
  capabilities(): unknown;
  [member: string]: any;
}

/** `despia.module.<package>.<component>.<method>({ ref, ...args })`. */
export interface DespiaModulePath {
  (args?: { ref?: string; id?: string; [arg: string]: any }): Promise<any>;
  readonly [segment: string]: DespiaModulePath;
}

export interface DespiaSurfaceApi {
  /**
   * Open a surface of this page in a native host. Opens are queued, one at a time.
   * Rejects with a {@link DespiaSurfaceError}; outside the app the code is `unsupported`.
   *
   * @example
   * ```typescript
   * const sheet = await despia.surface.open({ host: 'sheet', detent: 'half' });
   * sheet.document.body.textContent = 'Hello';
   * sheet.addEventListener('close', () => {});
   * sheet.close();
   * ```
   */
  open(options: DespiaSurfaceOptions): Promise<DespiaSurface>;
}

/**
 * Main Despia SDK function interface
 */
interface DespiaFunction {
  /**
   * Execute a Despia protocol command without watching for response variables
   * @param command - The Despia protocol command (e.g., 'applinks://open?url=...')
   * @returns Promise that resolves when command is queued
   * 
   * @example
   * ```typescript
   * await despia('applinks://open?url=https://example.com');
   * await despia('biometric://authenticate?reason=Login');
   * ```
   */
  (command: DespiaCommand): Promise<void>;

  /**
   * Execute a Despia protocol command and watch for specific response variables
   * @param command - The Despia protocol command
   * @param watch - Array of variable names to watch for in the response
   * @returns Promise that resolves with the watched variables
   * 
   * @example
   * ```typescript
   * const result = await despia('getappversion://', ['versionNumber', 'bundleNumber']);
   * const purchase = await despia('revenuecat://purchase?external_id=user_777&product=monthly_premium', ['purchaseResult', 'transactionID']);
   * ```
   */
  <T = Record<string, any>>(command: DespiaCommand, watch: string[]): Promise<T>;
  
  /**
   * Access any window variable directly (useful for Despia response data)
   * @param key - The variable name to access
   * @returns The value of the window variable
   * 
   * @example
   * ```typescript
   * const currentUser = despia.currentUser;
   * const deviceInfo = despia.deviceInfo;
   * ```
   */
  [key: string]: any;

  /** The old window-variable channel and scheme calls. */
  readonly legacy: DespiaLegacy;

  /**
   * Extra surfaces of this page in native hosts, sharing its JavaScript state.
   *
   * Deprecated use: when the page has its own `window.surface`, reading `despia.surface` still returns that
   * value (hence the open index signature). Read `window.surface` instead.
   */
  surface: DespiaSurfaceApi & { [key: string]: any };

  /** True inside the Despia app (the app's `despia-native` class or `data-despia` on `<html>`, or its user agent). Correct at first render. */
  readonly isNative: boolean;

  /** `"ios"` or `"android"` in the app, `"web"` in a browser. */
  readonly platform: 'ios' | 'android' | 'web';

  /**
   * The native `despia.ui` page API (mount, unmount, overlay, on, stats, ...) once the app has merged it, plus two members
   * that also answer in a browser: `supports(tag)` is true when this build includes the component and this OS can mount it
   * (false in a browser), and `capabilities()` lists what the build offers (empty in a browser).
   */
  readonly ui: DespiaUi;

  /**
   * An element method by its full package path: `despia.module.maps.view.camera({ ref: 'stops', zoom: 15 })`.
   * The path is `<package>.<component>.<method>` (a component of two segments, such as `ui.picker.date`, also works).
   * Rejects with an error whose `code` is `bad_args`, `unsupported_platform` (in a browser, or a build without `ui.call`), or the code the app answers.
   */
  readonly module: DespiaModulePath;

}

/**
 * despia-native: the built-in `despia` of the app, typed (the members of {@link Despia}, generated from the package manifests), with
 * the original `despia(command, watch)` form, `despia.legacy`, `isNative`, `platform`, `ui`, `module` and `surface` of this package.
 * 
 * @see https://docs.despia.com/docs/native-integrations/getting-started
 * 
 * @example
 * ```typescript
 * import { despia } from 'despia-native';
 * 
 * await despia.haptics.impact({ style: 'light' });
 * const off = despia.on('state', 'change', (v) => console.log(v));
 * 
 * // Execute Despia protocol commands
 * await despia('applinks://open?url=https://maps.apple.com');
 * 
 * // Execute and watch for response variables
 * const authResult = await despia('biometric://authenticate', ['authResult', 'userID']);
 * 
 * // Access window variables directly
 * const deviceInfo = despia.deviceInfo;
 * ```
 */
declare const despia: DespiaFunction & Despia;

export default despia;

/** `import { despia } from 'despia-native'`: the same object as the default export, which is the built-in `window.despia` of the app. */
export { despia };
