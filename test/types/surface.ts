// Compile check of the public types.
import despia, {
  DespiaSheetDetent,
  DespiaSurface,
  DespiaSurfaceCloseEvent,
  DespiaSurfaceCloseReason,
  DespiaSurfaceDetentChangeEvent,
  DespiaSurfaceError,
  DespiaSurfaceErrorCode,
  DespiaSurfaceOptions,
} from '../..';

export async function check(target: Element): Promise<void> {
  const options: DespiaSurfaceOptions = { host: 'sheet', detent: 'half' };
  const surface: DespiaSurface = await despia.surface.open(options);
  await despia.surface.open({ host: 'drawer', edge: 'end' });
  await despia.surface.open({ host: 'slot', target, layer: 1 });
  await despia.surface.open({ host: 'sheet', detent: 'full', layer: 0 });
  const limit: DespiaSurfaceErrorCode = 'limit_reached';
  void limit;
  surface.addEventListener('close', () => {});
  const body: HTMLElement = surface.document.body;
  const child: Window = surface.window;
  surface.close();

  const code: DespiaSurfaceErrorCode = ({} as DespiaSurfaceError).code;

  // @ts-expect-error unknown host
  await despia.surface.open({ host: 'popup' });
  // @ts-expect-error host is required
  await despia.surface.open({});
  // @ts-expect-error unknown edge
  await despia.surface.open({ host: 'drawer', edge: 'left' });
  // @ts-expect-error unknown detent
  await despia.surface.open({ host: 'sheet', detent: 'tall' });
  // @ts-expect-error layer is a number
  await despia.surface.open({ host: 'sheet', layer: '1' });
  // @ts-expect-error the slot id is read from target, not passed
  await despia.surface.open({ host: 'slot', target, slot: 'a' });
  // @ts-expect-error id is read-only
  surface.id = 'x';
  // @ts-expect-error unknown code
  const bad: DespiaSurfaceErrorCode = 'other';

  // the earlier signatures are unchanged
  await despia('lighthaptic://');
  const result = await despia<{ uuid: string }>('get-uuid://', ['uuid']);
  const uuid: string = result.uuid;
  const info = despia.deviceInfo;
  // deprecated: members of a page's own window.surface still type-check
  const legacy = despia.surface.somethingOfThePage;
  void legacy;
  void [body, child, code, bad, uuid, info];
}

// Nested sheets: detents, detentchange, close reasons.
export async function checkNestedSheets(): Promise<void> {
  const sheet: DespiaSurface = await despia.surface.open({
    host: 'sheet',
    detents: ['half', 0.3, 'full'],
    selectedDetent: 'half',
    undimmedDetent: 0.3,
    expandOnScroll: false,
    dismissible: false,
  });
  const current: DespiaSheetDetent | null = sheet.detent;
  await sheet.setDetent('full');
  await sheet.setDetent(0.5);
  const child: DespiaSurface = await sheet.open({ host: 'sheet', detents: ['half'] });
  await despia.surface.open({ host: 'drawer', parent: sheet });
  await despia.surface.open({ host: 'sheet', parent: child.id, layer: 2 });
  sheet.addEventListener('detentchange', (event: DespiaSurfaceDetentChangeEvent) => {
    const detent: DespiaSheetDetent = event.detent;
    const by: 'user' | 'page' = event.by;
    void [detent, by];
  });
  sheet.addEventListener('close', (event: DespiaSurfaceCloseEvent) => {
    const reason: DespiaSurfaceCloseReason = event.reason;
    const same: 'user' | 'page' | 'parent' | 'app' = reason;
    void same;
  });
  sheet.addEventListener('visibilitychange', () => {});
  void current;

  // @ts-expect-error unknown detent string
  await despia.surface.open({ host: 'sheet', detents: ['tall'] });
  // @ts-expect-error unknown detent string
  await sheet.setDetent('tall');
  // @ts-expect-error unknown selected detent
  await despia.surface.open({ host: 'sheet', selectedDetent: 'tall' });
  // @ts-expect-error detents is an array
  await despia.surface.open({ host: 'sheet', detents: 'half' });
  // @ts-expect-error parent is a surface or its id
  await despia.surface.open({ host: 'sheet', parent: 3 });
  // @ts-expect-error detent is read-only
  sheet.detent = 'full';
  // @ts-expect-error a close listener gets the close event
  sheet.addEventListener('close', (event: DespiaSurfaceDetentChangeEvent) => {});
  // @ts-expect-error unknown close reason
  const reason: DespiaSurfaceCloseReason = 'timeout';
  void reason;
}

// NC18: the members of the package export that read the page and the native object.
export async function checkNative(): Promise<void> {
  const native: boolean = despia.isNative;
  const platform: 'ios' | 'android' | 'web' = despia.platform;
  const supported: boolean = despia.ui.supports('despia-maps-view');
  const camera: unknown = await despia.module.maps.view.camera({ ref: 'stops', zoom: 15 });
  void [native, platform, supported, camera];
  // @ts-expect-error platform is one of three words
  const bad: 'windows' = despia.platform;
  void bad;
}

// The host's colour: any CSS colour string; without it the document's own colour is followed.
export async function checkBackground(): Promise<void> {
  const explicit = await despia.surface.open({ host: 'sheet', background: '#0b1220' });
  const derived = await despia.surface.open({ host: 'drawer', edge: 'start' });
  void [explicit, derived];
  // @ts-expect-error background is a CSS colour string
  await despia.surface.open({ host: 'sheet', background: 0x0b1220 });
}
