// despia-native/react: the component elements for React 18 and React 19, and the hooks.
// A wrapper assigns the component's properties (so arrays and objects pass through), wires one DOM listener per
// declared event to its onX prop, and forwards the ref to the element. React 19 may also use the tag itself.
import {
  createElement, forwardRef, useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore
} from 'react';
import despia from 'despia-native';
import { ELEMENTS } from './elements.table.mjs';

// A layout effect warns while rendering on a server; there is nothing to lay out there.
const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

// A property set before the element class is defined becomes an own property that hides the class's accessor.
// Once the tag is defined the own value is removed and set again through the accessor.
function upgradeOwnProperties(el, props) {
  props.forEach((name) => {
    if (Object.prototype.hasOwnProperty.call(el, name)) {
      const value = el[name];
      delete el[name];
      el[name] = value;
    }
  });
}

export function createDespiaElement(displayName, spec) {
  const propNames = spec.props;
  const eventProps = spec.events;
  const component = forwardRef(function DespiaElement(props, forwardedRef) {
    const node = useRef(null);
    const handlers = useRef({});
    const written = useRef([]);
    const attrs = {};
    const values = {};
    handlers.current = {};
    Object.keys(props).forEach((key) => {
      if (propNames.indexOf(key) >= 0) values[key] = props[key];
      else if (Object.prototype.hasOwnProperty.call(eventProps, key)) handlers.current[key] = props[key];
      else if (key === 'className') attrs.class = props[key];
      else attrs[key] = props[key];
    });

    const setRef = useCallback((el) => {
      node.current = el;
      if (typeof forwardedRef === 'function') forwardedRef(el);
      else if (forwardedRef) forwardedRef.current = el;
    }, [forwardedRef]);

    // Properties are written after every render, only when the value changed, so the native side sees one update.
    useIsoLayoutEffect(() => {
      const el = node.current;
      if (!el) return;
      const names = Object.keys(values);
      // A property that was set before and is undefined now is reset, so the native side drops the old value.
      const gone = written.current.filter((name) => values[name] === undefined);
      const write = () => {
        names.forEach((name) => { if (values[name] !== undefined && el[name] !== values[name]) el[name] = values[name]; });
        gone.forEach((name) => { if (el[name] !== undefined) el[name] = undefined; });
      };
      written.current = names.filter((name) => values[name] !== undefined);
      write();
      if (typeof customElements !== 'undefined' && !customElements.get(spec.tag)) {
        let stale = false;
        customElements.whenDefined(spec.tag).then(() => { if (!stale) { upgradeOwnProperties(el, names); write(); } });
        return () => { stale = true; };
      }
    });

    // One listener per declared event, for the life of the element; it calls the latest handler.
    useIsoLayoutEffect(() => {
      const el = node.current;
      if (!el) return undefined;
      const added = Object.keys(eventProps).map((prop) => {
        const listener = (event) => { const handler = handlers.current[prop]; if (handler) handler(event); };
        el.addEventListener(eventProps[prop], listener);
        return () => el.removeEventListener(eventProps[prop], listener);
      });
      return () => added.forEach((remove) => remove());
    }, []);

    attrs.ref = setRef;
    return createElement(spec.tag, attrs);
  });
  component.displayName = displayName;
  return component;
}

export const DespiaElements = {};
Object.keys(ELEMENTS).forEach((name) => { DespiaElements[name] = createDespiaElement(name, ELEMENTS[name]); });

/** A ref for a component element. The tag argument only types the ref. */
export function useDespiaRef() {
  return useRef(null);
}

const subscribeNothing = () => () => {};

/** `despia.isNative` without a hydration mismatch: false while hydrating, then the real value. */
export function useNative() {
  return useSyncExternalStore(subscribeNothing, () => Boolean(despia.isNative), () => false);
}
