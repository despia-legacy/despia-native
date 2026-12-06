'use strict';

// The Angular, Lit and Qwik outputs of scripts/generate-elements.js (one function each, so the generator stays small).
//   adapters/angular.elements.d.mts   typed element refs for viewChild
//   adapters/lit.elements.d.mts       property types, event maps and a typed listener for templates
//   adapters/qwik.elements.d.mts      QwikIntrinsicElements entries with on-<event>$ handlers
// h: { HEADER, pascal, tsType } from generate-elements.js.

function each(catalog, h, fn) {
  return Object.keys(catalog.components).sort().map((key) => {
    const c = catalog.components[key];
    return fn(c, h.pascal(c.tag), c.attributes || {}, c.events || {});
  });
}

function angular(catalog, h) {
  const out = [`// ${h.HEADER}`, '', "import type { ElementRef } from '@angular/core';", "import type * as E from '../elements';", '',
    '/** A viewChild ref of a component element: `viewChild<DespiaElementRef<\'despia-maps-view\'>>(\'map\')`. */',
    'export type DespiaElementRef<K extends keyof E.DespiaElementTagNameMap> = ElementRef<E.DespiaElementTagNameMap[K]>;', ''];
  each(catalog, h, (c, name) => out.push(`export type ${name}Ref = ElementRef<E.${name}Element>;`));
  return out.join('\n') + '\n';
}

function lit(catalog, h) {
  const out = [`// ${h.HEADER}`, '', "import type * as E from '../elements';", ''];
  const props = [];
  const events = [];
  each(catalog, h, (c, name, attributes) => {
    out.push(`export interface ${name}Props {`);
    Object.keys(attributes).sort().forEach((a) => out.push(`  ${a}?: E.${name}Element[${JSON.stringify(a)}];`));
    out.push('}', '');
    props.push(`  ${JSON.stringify(c.tag)}: ${name}Props;`);
    events.push(`  ${JSON.stringify(c.tag)}: E.${name}EventMap;`);
  });
  out.push('/** The properties of every component element, by tag: the shapes `.markers=${rows}` takes. */',
    'export interface DespiaPropsMap {', ...props, '}', '',
    '/** The events of every component element, by tag and DOM event type. */',
    'export interface DespiaEventMaps {', ...events, '}', '');
  return out.join('\n');
}

function qwik(catalog, h) {
  const out = [`// ${h.HEADER}`, '', "import type { HTMLAttributes, QRL, Signal } from '@builder.io/qwik';",
    "import type * as E from '../elements';", '',
    'type Handler<Ev, El> = ((event: Ev, element: El) => unknown) | QRL<(event: Ev, element: El) => unknown>;',
    "type Base<El extends Element> = Omit<HTMLAttributes<El>, 'ref'>;", ''];
  const map = [];
  each(catalog, h, (c, name, attributes, events) => {
    out.push(`/** Scalar properties are attributes here; arrays and objects are set with setDespiaProps in a useVisibleTask$. */`,
      `export interface ${name}QwikProps extends Base<E.${name}Element> {`,
      `  ref?: Signal<E.${name}Element | undefined> | ((element: E.${name}Element) => void);`);
    Object.keys(attributes).sort().forEach((a) => {
      const t = attributes[a].type;
      if (t !== 'array' && t !== 'object') out.push(`  ${a}?: E.${name}Element[${JSON.stringify(a)}];`);
    });
    Object.keys(events).sort().forEach((e) => {
      out.push(`  ${JSON.stringify('on-' + events[e].type + '$')}?: Handler<E.${name}EventMap[${JSON.stringify(events[e].type)}], E.${name}Element>;`);
    });
    out.push('}', '');
    map.push(`  ${JSON.stringify(c.tag)}: ${name}QwikProps;`);
  });
  out.push('/** The component elements as Qwik JSX sees them. */', 'export interface DespiaQwikIntrinsicElements {', ...map, '}', '',
    "// Members declared here win over the ones Qwik derives from HTMLElementTagNameMap, which type a handler's event as Event.",
    "declare module '@builder.io/qwik' {", '  namespace QwikJSX {', '    interface IntrinsicElements {', ...map.map((m) => '  ' + m), '    }', '  }', '}', '');
  return out.join('\n');
}

module.exports = (catalog, h) => ({
  'adapters/angular.elements.d.mts': angular(catalog, h),
  'adapters/lit.elements.d.mts': lit(catalog, h),
  'adapters/qwik.elements.d.mts': qwik(catalog, h)
});
