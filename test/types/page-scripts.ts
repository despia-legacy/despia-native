// Compile-time checks of despia.page (the page_scripts package): the camelCase members come from the manifest web.members field.
// Lines marked @ts-expect-error must fail to type-check.

import despia from '../..';

export async function check(): Promise<void> {
  const handle = await despia.page.addScript({ source: 'window.x = 1', at: 'start', frames: 'all' });
  const id: string = handle.id;
  const at: 'start' | 'end' = handle.at;
  const frames: 'main' | 'all' = handle.frames;
  const length: number = handle.length;
  const removed: boolean = await handle.remove();
  void id; void at; void frames; void length; void removed;

  // A bare string is the source.
  await despia.page.addScript('console.log(1)');

  const list = await despia.page.getScripts();
  const first: boolean = await list[0].remove();
  void first;

  const gone: boolean = await despia.page.removeScript(handle.id);
  const count: number = await despia.page.clearScripts();
  void gone; void count;

  // @ts-expect-error at is "start" or "end"
  await despia.page.addScript({ source: 'x', at: 'middle' });
  // @ts-expect-error the source is required
  await despia.page.addScript({ at: 'end' });
  // @ts-expect-error the handle is read-only
  handle.id = 'other';

  // The snake_case action form of the same package stays typed.
  const added: { id: string; length: number } = await despia.page.add_script({ source: 'x' });
  void added;
}
