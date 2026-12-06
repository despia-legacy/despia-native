export interface WebBehavior { tag: string; define(win: Window, options?: { surfaces?: { open(options: unknown): Promise<unknown> } }): CustomElementConstructor }
export const BEHAVIORS: Record<string, WebBehavior>;
export function register(win?: Window, options?: { surfaces?: { open(options: unknown): Promise<unknown> } }): { registered: string[]; skipped: string[] };
