// Compile check of the public types.
import despia, { DespiaSurface, DespiaSurfaceError, DespiaSurfaceErrorCode, DespiaSurfaceOptions } from '../..';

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
