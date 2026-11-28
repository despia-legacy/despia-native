#!/usr/bin/env node
'use strict';

// Generator: turns a bridge catalog into the typed feature map and the
// runtime table the SDK ships.
//
//   node scripts/generate-features.js [--out <dir>] [--check] [catalog.json ...]
//
// Reads bridge-catalog.json (default) and writes <dir>/features.d.ts and
// <dir>/src/features.js (<dir> defaults to the repository root). `--check`
// writes nothing and exits 1 when either file is out of date. Run
// `npm run build` afterwards to refresh index.js.
//
// Catalog shape:
//
// {
//   "features": {
//     "<id>": {
//       "description": "optional",
//       "assets": { "files": ["core.wasm"] },          // optional; paths are validated only
//       "actions": {
//         "<name>": {
//           "kind": "request" | "job",
//           "description": "optional",
//           "args": { "<arg>": { "type": ..., "required": true, ... } },
//           "result": { "type": ... },                  // request: the value; job: extra fields of `done`
//           "timeoutMs": 10000,
//           "job": { "events": ["progress", "log", "done"] },
//           "legacy": { "scheme", "host"?, "route"?, "variable"?, "callback"?, "answer" }
//         }
//       },
//       "events": { "<name>": { "scope", "data": { ...schema }, "callback"? } }
//     }
//   }
// }
//
// Argument kinds: string, int, number, bool, enum, https_url, array, object,
// fileRef, json. Result and event schemas also accept null and `nullable`.

const fs = require('fs');
const path = require('path');
const { jsNameOK } = require('../src/names');

const ROOT = path.join(__dirname, '..');

// Words the SDK keeps on `despia.<word>`, and names that would collide with
// the function object itself. A feature may not use any of them.
const RESERVED_FEATURES = new Set([
  'bridge', 'legacy', 'jobs', 'on', 'off', 'ready', 'version', 'call',
  'then', 'apply', 'bind', 'length', 'name', 'prototype', 'arguments', 'caller',
  ...Object.getOwnPropertyNames(Object.prototype)
]);
// Words an action may not be called, in either spelling: the SDK's own
// per-feature words and the words every JavaScript object already has.
const RESERVED_ACTIONS = new Set(['on', 'off', 'once', 'then', 'catch', 'finally', 'constructor', 'prototype',
  'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString', 'toJSON']);
const STATUS_NAME = /^[a-z][a-z0-9_]{0,31}$/;
const FAILURE_STATUSES = new Set(['failed', 'error']);
const FEATURE_ID = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
const ACTION_NAME = /^[a-z][a-z0-9_]{0,31}$/;
const ARG_NAME = /^[a-z][a-zA-Z0-9_]{0,63}$/;
const EVENT_NAME = /^[a-z][a-zA-Z0-9_]{0,31}$/;
const SCHEME = /^[a-z][a-z0-9+.-]{0,40}$/;
const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const ARG_KINDS = new Set(['string', 'int', 'number', 'bool', 'enum', 'https_url', 'array', 'object', 'fileRef', 'json']);
const SCHEMA_KINDS = new Set([...ARG_KINDS, 'null']);
const JSON_KINDS = new Set(['array', 'object', 'fileRef', 'json']);
const ANSWERS = new Set(['envelope', 'variable', 'none']);

// Preserve the wire spellings that were already exposed as SDK methods.
const LEGACY_ACTION_NAMES = new Set(['device.app_version', 'device.store_location']);

// Feature and action IDs stay in snake_case on the wire.
function camelCase(name) {
  return name.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
}

function fail(where, message) {
  throw new Error(where + ': ' + message);
}

// ---- validation -----------------------------------------------------------

function checkSchema(spec, where, kinds) {
  if (!spec || typeof spec !== 'object') fail(where, 'schema must be an object');
  if (!kinds.has(spec.type)) fail(where, 'unknown type "' + spec.type + '"');
  if (spec.type === 'enum' && !(Array.isArray(spec.values) && spec.values.length)) {
    fail(where, 'enum needs a non-empty "values" list');
  }
  if (spec.type === 'array' && spec.items) checkSchema(spec.items, where + '[]', kinds);
  if (spec.type === 'object') {
    const props = spec.properties || {};
    Object.keys(props).forEach((name) => checkSchema(props[name], where + '.' + name, kinds));
  }
}

function checkAssets(assets, where) {
  if (assets === undefined) return;
  const files = assets && assets.files;
  if (!Array.isArray(files)) fail(where, '"assets.files" must be a list');
  files.forEach((file) => {
    if (typeof file !== 'string' || file === '') fail(where, 'asset path must be a non-empty string');
    if (file.indexOf('\\') !== -1 || file.charAt(0) === '/') {
      fail(where, 'asset path "' + file + '" must be relative and use "/"');
    }
    if (!/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(file) && file.split('/').every((x) => x !== '.' && x !== '..' && x !== '')) {
      fail(where, 'asset path "' + file + '" may only use letters, digits, ".", "_" and "-" between "/"');
    }
    file.split('/').forEach((segment) => {
      if (segment === '.' || segment === '..' || segment === '') {
        fail(where, 'asset path "' + file + '" has a "' + segment + '" segment; "." and ".." are not allowed');
      }
    });
  });
}

function checkLegacy(legacy, where) {
  if (!legacy || typeof legacy !== 'object') fail(where, 'legacy must be an object');
  if (typeof legacy.scheme !== 'string' || !SCHEME.test(legacy.scheme)) fail(where, 'legacy.scheme is not a valid scheme');
  if (!ANSWERS.has(legacy.answer)) fail(where, 'legacy.answer must be envelope, variable or none');
  const names = [].concat(legacy.variable || []);
  names.forEach((name) => {
    if (typeof name !== 'string' || !IDENT.test(name.replace(/\{[^}]+\}/g, 'x'))) {
      fail(where, 'legacy.variable "' + name + '" is not a window variable name');
    }
    if (!/\{[^}]+\}/.test(name) && !jsNameOK(name)) {
      fail(where, 'legacy.variable "' + name + '" is a name the page or the app already uses');
    }
  });
  if (legacy.answer !== 'none' && !names.length) fail(where, 'legacy.answer "' + legacy.answer + '" needs legacy.variable');
}

// `returns`: the statuses an action can end with, each with its payload.
function checkReturns(action, here) {
  const returns = action.returns;
  if (action.result) fail(here, '"returns" and "result" are mutually exclusive');
  if (!returns || typeof returns !== 'object' || !returns.statuses || typeof returns.statuses !== 'object') {
    fail(here, 'returns needs a "statuses" object');
  }
  Object.keys(returns).forEach((key) => {
    if (key !== 'statuses' && key !== 'default') fail(here, 'returns has an unknown key "' + key + '"');
  });
  const names = Object.keys(returns.statuses);
  if (!names.length) fail(here, 'returns.statuses must declare at least one status');
  names.forEach((status) => {
    if (!STATUS_NAME.test(status)) fail(here, 'invalid status name "' + status + '"');
    if (FAILURE_STATUSES.has(status)) {
      fail(here, '"' + status + '" cannot be a declared status: a real failure rejects the call');
    }
    const spec = returns.statuses[status] || {};
    Object.keys(spec).forEach((key) => {
      if (key !== 'data' && key !== 'description') fail(here, 'status "' + status + '" has an unknown key "' + key + '"');
    });
    if (spec.data !== undefined) {
      if (!spec.data || spec.data.type !== 'object') fail(here, 'status "' + status + '" data must be an object schema');
      if (spec.data.properties && Object.prototype.hasOwnProperty.call(spec.data.properties, 'status')) {
        fail(here, 'status "' + status + '" data must not declare its own "status"');
      }
      checkSchema(spec.data, here + ' status ' + status, SCHEMA_KINDS);
    }
  });
  if (returns.default !== undefined && !Object.prototype.hasOwnProperty.call(returns.statuses, returns.default)) {
    fail(here, 'returns.default "' + returns.default + '" is not a declared status');
  }
  if (returns.default === undefined && !Object.prototype.hasOwnProperty.call(returns.statuses, 'success')) {
    fail(here, 'returns declares no "success" status: name returns.default');
  }
}

function defaultStatus(returns) {
  return returns.default !== undefined ? returns.default : 'success';
}

function checkPageAdapter(adapter, feature, where) {
  if (adapter === undefined) return;
  if (!adapter || typeof adapter !== 'object' || Array.isArray(adapter) ||
      Object.keys(adapter).some((key) => !['actions', 'entry', 'event', 'platform'].includes(key)) ||
      !['ios', 'android'].includes(adapter.platform) ||
      typeof adapter.entry !== 'string' || !/^__despia[A-Za-z][A-Za-z0-9]*PageAdapter$/.test(adapter.entry) ||
      !Array.isArray(adapter.actions) || !adapter.actions.length ||
      new Set(adapter.actions).size !== adapter.actions.length) {
    fail(where, 'invalid page adapter declaration');
  }
  const actions = feature.actions || {};
  for (const name of adapter.actions) {
    if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(actions, name) || actions[name].kind !== 'request') {
      fail(where, 'page adapter action must name a declared request');
    }
  }
  const event = adapter.event;
  if (event !== undefined) {
    const events = feature.events || {};
    if (typeof event !== 'string' || !Object.prototype.hasOwnProperty.call(events, event) || events[event].scope !== 'document') {
      fail(where, 'page adapter event must be declared and document-scoped');
    }
  }
}

function checkFeature(id, feature, file) {
  const where = (file ? file + ': ' : '') + id;
  if (!FEATURE_ID.test(id) || id.length < 2 || id.length > 32) fail(where, 'invalid feature id');
  const publicName = camelCase(id);
  if (RESERVED_FEATURES.has(publicName)) {
    fail(where, '"' + publicName + '" is a reserved feature id');
  }
  if (!feature || typeof feature !== 'object') fail(where, 'feature must be an object');
  checkAssets(feature.assets, where);
  checkPageAdapter(feature.pageAdapter, feature, where);
  const actions = feature.actions || {};
  const exposed = new Map(); // spelling -> action that owns it
  Object.keys(actions).forEach((name) => {
    const here = where + '.' + name;
    const action = actions[name];
    if (!ACTION_NAME.test(name)) fail(here, 'invalid action name');
    if (/__|_$/.test(name)) fail(here, 'action name must not have a trailing or doubled "_" (its camelCase form would be ambiguous)');
    if (RESERVED_ACTIONS.has(name)) fail(here, 'action name is reserved');
    [name, camelCase(name)].forEach((spelling) => {
      if (RESERVED_ACTIONS.has(spelling)) fail(here, 'its spelling "' + spelling + '" is reserved');
      const other = exposed.get(spelling);
      if (other !== undefined && other !== name) {
        fail(where, 'actions "' + other + '" and "' + name + '" both expose "' + spelling + '" in camelCase');
      }
      exposed.set(spelling, name);
    });
    if (!action || (action.kind !== 'request' && action.kind !== 'job')) fail(here, 'kind must be request or job');
    const args = action.args || {};
    Object.keys(args).forEach((arg) => {
      if (!ARG_NAME.test(arg)) fail(here, 'invalid arg name "' + arg + '"');
      checkSchema(args[arg], here + '.' + arg, ARG_KINDS);
    });
    if (action.result) checkSchema(action.result, here + ' result', SCHEMA_KINDS);
    if (action.returns !== undefined) checkReturns(action, here);
    if (action.timeoutMs !== undefined &&
        !(Number.isInteger(action.timeoutMs) && action.timeoutMs >= 100 && action.timeoutMs <= 600000)) {
      fail(here, 'timeoutMs must be an integer from 100 to 600000');
    }
    if (action.legacy) {
      checkLegacy(action.legacy, here);
      // A {name} in the variable becomes a window variable at run time, so it
      // may only name a declared string argument.
      [].concat(action.legacy.variable || []).forEach((template) => {
        (template.match(/\{[^}]+\}/g) || []).forEach((hole) => {
          const arg = args[hole.slice(1, -1)];
          if (!arg || (arg.type !== 'string' && arg.type !== 'enum')) {
            fail(here, 'legacy.variable "' + template + '" refers to ' + hole + ', which is not a declared string argument');
          }
        });
      });
    }
    if (action.legacy && action.legacy.cancelWhen !== undefined) {
      const cancelWhen = action.legacy.cancelWhen;
      const known = cancelWhen && typeof cancelWhen === 'object' && !Array.isArray(cancelWhen);
      if (!known || (typeof cancelWhen.code !== 'string' && !('equals' in cancelWhen))) {
        fail(here, 'legacy.cancelWhen needs a "code" string or an "equals" value');
      }
      if (!action.returns || !Object.prototype.hasOwnProperty.call(action.returns.statuses, 'cancelled')) {
        fail(here, 'legacy.cancelWhen needs returns to declare a "cancelled" status');
      }
      if (action.kind === 'job') fail(here, 'legacy.cancelWhen applies to request actions');
    }
    if (action.kind === 'job') {
      [].concat((action.job && action.job.events) || []).forEach((event) => {
        if (!EVENT_NAME.test(event)) fail(here, 'invalid job event name "' + event + '"');
      });
    }
  });
  const events = feature.events || {};
  const eventNames = new Set(Object.keys(events));
  for (const [wire, event] of Object.entries(events)) {
    if (!event || event.publicName === undefined) continue;
    const publicName = event.publicName;
    if (publicName !== camelCase(wire) || publicName === wire || eventNames.has(publicName) || RESERVED_ACTIONS.has(publicName)) {
      fail(where + ':' + wire, 'invalid or conflicting public event name');
    }
    eventNames.add(publicName);
  }
  Object.keys(events).forEach((name) => {
    if (!EVENT_NAME.test(name)) fail(where, 'invalid event name "' + name + '"');
    if (events[name] && events[name].data) checkSchema(events[name].data, where + ':' + name, SCHEMA_KINDS);
  });
}

// ---- types ----------------------------------------------------------------

function key(name) {
  return IDENT.test(name) ? name : JSON.stringify(name);
}

function doc(lines, pad) {
  lines = lines.filter(Boolean);
  if (!lines.length) return '';
  if (lines.length === 1) return pad + '/** ' + lines[0] + ' */\n';
  return pad + '/**\n' + lines.map((l) => pad + ' * ' + l).join('\n') + '\n' + pad + ' */\n';
}

function rangeDoc(spec) {
  const out = [];
  if (spec.type === 'string') {
    if (spec.min !== undefined) out.push('@minLength ' + spec.min);
    if (spec.max !== undefined) out.push('@maxLength ' + spec.max);
  } else if (spec.type === 'int' || spec.type === 'number') {
    if (spec.min !== undefined) out.push('@minimum ' + spec.min);
    if (spec.max !== undefined) out.push('@maximum ' + spec.max);
  } else if (spec.type === 'array') {
    if (spec.minItems !== undefined) out.push('@minItems ' + spec.minItems);
    if (spec.maxItems !== undefined) out.push('@maxItems ' + spec.maxItems);
  }
  return out.join(' ');
}

function baseType(spec, pad) {
  switch (spec.type) {
    case 'string':
    case 'https_url': return 'string';
    case 'int':
    case 'number': return 'number';
    case 'bool': return 'boolean';
    case 'null': return 'null';
    case 'fileRef': return 'FileRef';
    case 'json': return 'unknown';
    case 'enum': return spec.values.map((v) => JSON.stringify(v)).join(' | ');
    case 'array': {
      const item = tsType(spec.items, pad);
      return /^[\w.]+$/.test(item) ? item + '[]' : 'Array<' + item + '>';
    }
    case 'object': {
      const props = spec.properties || {};
      if (!Object.keys(props).length) return spec.additionalProperties === true || !spec.properties
        ? 'Record<string, unknown>' : '{}';
      return objectType(props, pad, spec.additionalProperties === true);
    }
  }
  return 'unknown';
}

function tsType(spec, pad) {
  if (!spec) return 'unknown';
  const type = baseType(spec, pad);
  if (!spec.nullable || spec.type === 'null') return type;
  return (type.indexOf(' | ') !== -1 ? '(' + type + ')' : type) + ' | null';
}

function objectType(props, pad, open) {
  const inner = pad + '  ';
  let out = '{\n';
  Object.keys(props).forEach((name) => {
    const p = props[name];
    out += doc([[p.description, rangeDoc(p)].filter(Boolean).join(' ')], inner);
    out += inner + key(name) + (p.required ? '' : '?') + ': ' + tsType(p, inner) + ';\n';
  });
  if (open) out += inner + '[key: string]: unknown;\n';
  return out + pad + '}';
}

function argsType(args, pad) {
  return Object.keys(args || {}).length ? objectType(args, pad, false) : 'void';
}

// Job events carry the job id the bridge stamps into their data.
function withJobId(schema, pad) {
  const jobId = { type: 'string', required: true };
  if (!schema) return '{\n' + pad + '  jobId: string;\n' + pad + '  [key: string]: unknown;\n' + pad + '}';
  if (schema.type === 'object') {
    const props = Object.assign({}, schema.properties || {});
    if (!props.jobId) {
      return tsType(Object.assign({}, schema, { properties: Object.assign({ jobId }, props), nullable: false }), pad);
    }
    return tsType(schema, pad);
  }
  return tsType(schema, pad) + ' & { jobId: string }';
}

function jobEvents(action) {
  const listed = action.job && action.job.events;
  return Array.isArray(listed) && listed.length ? listed : ['progress', 'log', 'done'];
}

// { status: 'x', ...payload } for each declared status, as one union.
function outcomeType(returns, pad) {
  return Object.keys(returns.statuses).map((status) => {
    const data = returns.statuses[status] || {};
    const marker = { type: 'enum', values: [status], required: true };
    const props = Object.assign({ status: marker }, data.data && data.data.properties, { status: marker });
    return objectType(props, pad, !!(data.data && data.data.additionalProperties === true));
  }).join(' | ');
}

// A job can always end cancelled or navigated, whatever it declares, and
// those two carry no payload.
function withJobEnds(returns) {
  const statuses = Object.assign({}, returns.statuses);
  ['cancelled', 'navigated'].forEach((status) => {
    if (!Object.prototype.hasOwnProperty.call(statuses, status)) statuses[status] = {};
  });
  return { statuses };
}

function doneType(action, events, pad) {
  if (action.returns) return 'JobDone & (' + outcomeType(withJobEnds(action.returns), pad) + " | { status: 'failed' })";
  const declared = events.done && events.done.data;
  if (declared) return 'JobDone & ' + withJobId(declared, pad);
  if (action.result) return 'JobDone & ' + tsType(action.result, pad);
  return 'JobDone';
}

// What `await job.result` resolves with: the status and the payload.
function jobOutcomeType(action, events, pad) {
  if (action.returns) return outcomeType(withJobEnds(action.returns), pad);
  const declared = (events.done && events.done.data) || action.result;
  if (!declared || declared.type !== 'object') return 'Outcome';
  return outcomeType(withJobEnds({ statuses: { success: { data: declared } } }), pad);
}

function actionType(action, events, pad) {
  const inner = pad + '  ';
  let out = '{\n';
  out += inner + "kind: '" + action.kind + "';\n";
  out += inner + 'args: ' + argsType(action.args, inner) + ';\n';
  if (action.kind === 'job') {
    out += inner + 'result: ' + doneType(action, events, inner) + ';\n';
    out += inner + 'outcome: ' + jobOutcomeType(action, events, inner) + ';\n';
    out += inner + 'events: {\n';
    jobEvents(action).filter((e) => e !== 'done').forEach((event) => {
      const spec = events[event] || {};
      out += inner + '  ' + key(event) + ': ' + withJobId(spec.data, inner + '  ') + ';\n';
    });
    out += inner + '};\n';
  } else {
    const result = action.returns ? outcomeType(action.returns, inner) : action.result ? tsType(action.result, inner) : 'void';
    out += inner + 'result: ' + result + ';\n';
  }
  return out + pad + '}';
}

function featureTypes(id, feature) {
  const actions = feature.actions || {};
  const events = feature.events || {};
  const inJob = new Set();
  Object.keys(actions).forEach((name) => {
    if (actions[name].kind === 'job') jobEvents(actions[name]).forEach((e) => inJob.add(e));
  });

  let out = doc([feature.description], '  ');
  out += '  ' + key(camelCase(id)) + ': {\n    actions: {\n';
  Object.keys(actions).forEach((name) => {
    const action = actions[name];
    const camel = camelCase(name);
    const body = actionType(action, events, '      ');
    const wireName = camel === name ? undefined : 'Wire name: `' + name + '`.';
    out += doc([action.description, wireName], '      ');
    out += '      ' + key(camel) + ': ' + body + ';\n';
    if (LEGACY_ACTION_NAMES.has(id + '.' + name)) {
      out += doc(['Same as `' + camel + '`.'], '      ');
      out += '      ' + key(name) + ': ' + body + ';\n';
    }
  });
  out += '    };\n';
  if (!Object.keys(events).length) return out + '    events: {};\n  };\n';
  out += '    events: {\n';
  Object.keys(events).forEach((name) => {
    const spec = events[name] || {};
    out += doc([spec.description], '      ');
    let type;
    if (name === 'done' && inJob.has('done')) {
      type = 'JobDone & ' + (spec.data ? withJobId(spec.data, '      ') : '{}');
    } else if (inJob.has(name)) {
      type = withJobId(spec.data, '      ');
    } else {
      type = spec.data ? tsType(spec.data, '      ') : 'Record<string, unknown>';
    }
    out += '      ' + key(spec.publicName || name) + ': ' + type + ';\n';
  });
  out += '    };\n  };\n';
  return out;
}

// ---- runtime table ---------------------------------------------------------

function runtimeLegacy(action) {
  const legacy = action.legacy;
  const out = { scheme: legacy.scheme };
  if (legacy.host) out.host = legacy.host;
  if (legacy.route) out.route = legacy.route;
  out.args = Object.keys(action.args || {}).map((arg) => {
    const spec = action.args[arg];
    const l = spec.legacy || {};
    return {
      arg,
      name: l.name || arg,
      encoding: l.encoding || (JSON_KINDS.has(spec.type) ? 'json' : 'plain')
    };
  });
  if (legacy.variable) out.variable = legacy.variable;
  if (legacy.callback) out.callback = legacy.callback;
  if (legacy.cancelWhen) out.cancelWhen = legacy.cancelWhen;
  out.answer = legacy.answer;
  return out;
}

function runtimeFeature(id, feature) {
  const actions = {};
  Object.keys(feature.actions || {}).forEach((name) => {
    const action = feature.actions[name];
    const out = { kind: action.kind };
    const publicName = camelCase(name);
    if (LEGACY_ACTION_NAMES.has(id + '.' + name)) out.alias = publicName;
    else if (publicName !== name) out.name = publicName;
    if (action.timeoutMs !== undefined) out.timeoutMs = action.timeoutMs;
    if (action.kind === 'job') out.events = jobEvents(action);
    if (action.returns) out.returns = { default: defaultStatus(action.returns) };
    if (action.legacy) out.legacy = runtimeLegacy(action);
    actions[name] = out;
  });
  const runtime = { actions, events: Object.keys(feature.events || {}) };
  for (const [wire, event] of Object.entries(feature.events || {})) {
    if (event && event.publicName) {
      if (!runtime.eventNames) runtime.eventNames = {};
      runtime.eventNames[event.publicName] = wire;
    }
  }
  if (feature.pageAdapter) {
    const { actions: adapterActions, entry, event, platform } = feature.pageAdapter;
    runtime.pageAdapter = { actions: adapterActions, entry, event, platform };
  }
  const publicName = camelCase(id);
  if (publicName !== id) runtime.name = publicName;
  return runtime;
}

// ---- generate --------------------------------------------------------------

// sources: [{ file, catalog }]. Returns { dts, js, runtime }.
function generate(sources) {
  const seen = new Map();
  const runtime = {};
  let types = '';
  let usesFileRef = false;

  sources.forEach(({ file, catalog }) => {
    if (!catalog || typeof catalog !== 'object' || typeof catalog.features !== 'object' || catalog.features === null) {
      fail(file || 'catalog', 'missing "features" object');
    }
    Object.keys(catalog.features).forEach((id) => {
      const feature = catalog.features[id];
      checkFeature(id, feature, file);
      const publicName = camelCase(id);
      const existing = seen.get(publicName);
      if (existing === id) fail(file || 'catalog', 'feature "' + id + '" defined twice');
      if (existing !== undefined) {
        fail(file || 'catalog', 'features "' + existing + '" and "' + id + '" both expose "' + publicName + '"');
      }
      seen.set(publicName, id);
      runtime[id] = runtimeFeature(id, feature);
      types += featureTypes(id, feature);
    });
  });
  usesFileRef = /\bFileRef\b/.test(types);
  const usesOutcome = /\bOutcome\b/.test(types);

  const dts = [
    '// features.d.ts - typed feature map for the Despia JSON bridge.',
    '// Generated by scripts/generate-features.js from bridge-catalog.json. Do not edit.',
    '',
    "import type { " + (usesFileRef ? 'FileRef, ' : '') + (usesOutcome ? 'Outcome, ' : '') + "JobDone } from './index';",
    '',
    'export interface DespiaFeatureMap {',
    types.replace(/\n$/, ''),
    '}',
    ''
  ].join('\n');

  const js = [
    "'use strict';",
    '',
    '// Runtime feature table. Generated by scripts/generate-features.js from',
    '// bridge-catalog.json. Do not edit; see features.d.ts for the types.',
    '',
    'module.exports = ' + JSON.stringify(runtime, null, 2) + ';',
    ''
  ].join('\n');

  return { dts, js, runtime };
}

function readCatalogs(files) {
  return files.map((file) => ({ file, catalog: JSON.parse(fs.readFileSync(file, 'utf8')) }));
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  let outDir = ROOT;
  let check = false;
  const files = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') outDir = path.resolve(argv[++i]);
    else if (argv[i] === '--check') check = true;
    else files.push(argv[i]);
  }
  if (!files.length) files.push(path.join(ROOT, 'bridge-catalog.json'));
  let result;
  try {
    result = generate(readCatalogs(files));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  const targets = [
    [path.join(outDir, 'features.d.ts'), result.dts],
    [path.join(outDir, 'src', 'features.js'), result.js]
  ];
  if (check) {
    const stale = targets.filter(([file, text]) => !fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text);
    if (stale.length) {
      console.error('out of date: ' + stale.map(([file]) => path.relative(outDir, file)).join(', ') + ' (run `npm run generate`)');
      process.exit(1);
    }
    console.log('features.d.ts and src/features.js are up to date');
  } else {
    fs.mkdirSync(path.join(outDir, 'src'), { recursive: true });
    targets.forEach(([file, text]) => fs.writeFileSync(file, text));
    console.log('wrote features.d.ts and src/features.js');
  }
}

module.exports = { generate, readCatalogs, camelCase, RESERVED_FEATURES };
