// Compile-time checks of the entry (`tsc -p test/types`): the built-in layer typed by despia.d.ts, plus this package's own members.
// Lines marked @ts-expect-error must fail to type-check.

import despia, { despia as named, DespiaError } from '../..';
import type { Despia } from '../../despia';

export async function check(): Promise<void> {
  // The package's two entries are one object.
  const same: typeof despia = named;
  void same;

  // The layer's calls, typed from the manifests.
  const impact: { requested: boolean } = await despia.haptics.impact({ style: 'light' });
  void impact;
  // @ts-expect-error a style outside the manifest's values
  await despia.haptics.impact({ style: 'loud' });

  const off: () => void = despia.on('haptics', 'x', () => {});
  off();
  const layer: Despia = despia;
  void layer.version;

  // This package's own members.
  const native: boolean = despia.isNative;
  const platform: 'ios' | 'android' | 'web' = despia.platform;
  void native; void platform;
  void despia.legacy.variable('x');
  await despia('getappversion://', ['versionNumber']);

  try {
    await despia.haptics.impact({ style: 'light' });
  } catch (e) {
    if (e instanceof (despia.DespiaError as unknown as typeof DespiaError)) void (e as DespiaError).code;
  }
}
