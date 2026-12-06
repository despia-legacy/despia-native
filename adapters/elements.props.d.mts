/** The writable, non-HTMLElement members of a component element: what `setDespiaProps` takes. */
export type DespiaWritable<E extends HTMLElement> = {
  [P in Exclude<keyof E, keyof HTMLElement> as E[P] extends (...args: never[]) => unknown ? never : P]?: E[P];
};

/**
 * Sets properties on a component element from a browser-only place such as `useVisibleTask$`.
 * If the tag's class is defined later, the values are applied through its accessors then.
 */
export function setDespiaProps<E extends HTMLElement>(el: E, props: DespiaWritable<E>): void;

/** Removes an own value that hides an accessor, then sets it again. Used when a tag is defined late. */
export function upgradeOwnProperties(el: HTMLElement, names: readonly string[]): void;

/** Writes the values that differ from the element's. `undefined` values are skipped. */
export function writeProperties(el: HTMLElement, values: Record<string, unknown>): void;

/** Upgrades the elements already in the page when their tag is defined. Called once by importing the adapter. */
export function registerDespiaElements(): void;
