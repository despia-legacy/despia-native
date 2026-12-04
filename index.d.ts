// index.d.ts - TypeScript definitions for Despia SDK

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
 * Where the app draws a surface. The app currently answers `drawer` and `slot` with `unsupported`.
 */
export type DespiaSurfaceHost = 'sheet' | 'drawer' | 'slot';

export interface DespiaSurfaceOptions {
  host: DespiaSurfaceHost;
  /** Sheet only: `'full'` for a full-height sheet; otherwise the app's half height. */
  detent?: string;
  /** Drawer only. */
  edge?: 'start' | 'end';
  /** Slot only, and required there: the native element that hosts the surface. */
  target?: Element;
}

export interface DespiaSurface extends EventTarget {
  readonly id: string;
  readonly host: DespiaSurfaceHost;
  readonly window: Window;
  /** The surface's own document. It starts empty; the page draws into it. */
  readonly document: Document;
  /** Fires `close` once. A close by the native host fires the same event. */
  close(): void;
}

export type DespiaSurfaceErrorCode =
  | 'bad_options'
  | 'unsupported'
  | 'forbidden_frame'
  | 'forbidden_origin'
  | 'claim_failed';

/** What `despia.surface.open` rejects with. */
export interface DespiaSurfaceError extends Error {
  code: DespiaSurfaceErrorCode;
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
  /** Extra surfaces of this page in native hosts, sharing its JavaScript state. */
  surface: DespiaSurfaceApi;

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
}

/**
 * Despia SDK - JavaScript SDK for Despia native integrations
 * 
 * Provides command queuing, variable watching, and direct window access for
 * Despia's native integration system.
 * 
 * @see https://docs.despia.com/docs/native-integrations/getting-started
 * 
 * @example
 * ```typescript
 * import despia from 'despia-native';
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
declare const despia: DespiaFunction;

export default despia;