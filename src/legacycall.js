'use strict';

// Fallback for a document without the JSON bridge: the typed call becomes
// the scheme URL the SDK has always sent, `despia(command, watch)`.
//
// Catalog mapping of one action:
//   legacy: {
//     scheme, host?, route?,              // scheme://host/route
//     args: [{ arg, name, encoding }],    // query parameters, in order
//     variable?,                          // window variable(s) the app answers in
//     answer: 'none' | 'variable' | 'envelope'
//   }
// `variable` may be a name, a list of names, and may hold {argName} templates.

const { DespiaError, ErrorCodes } = require('./errors');
const { jsNameOK, APP_CHANNELS } = require('./names');

function fillTemplate(template, args) {
  return template.replace(/\{([^}]+)\}/g, (_, name) => String(args[name]));
}

function buildCommand(legacy, args) {
  let command = legacy.scheme + '://' + (legacy.host || '') + (legacy.route ? '/' + legacy.route : '');
  const parts = [];
  (legacy.args || []).forEach((entry) => {
    const value = args[entry.arg];
    if (value === undefined || value === null) return;
    const text = entry.encoding === 'json' ? JSON.stringify(value) : String(value);
    parts.push(entry.name + '=' + encodeURIComponent(text));
  });
  if (parts.length) command += '?' + parts.join('&');
  return command;
}

// The window variables to watch, with names filled in from args.
//
// A name filled from an argument (a vault key) is the page's data, not a name
// the SDK binds: it is watched exactly as despia(command, [key]) watches it,
// whatever it is called and whatever the page holds there. The exceptions are
// the APP_CHANNELS names, refused before anything is sent. The other name rules
// apply only to the names the SDK itself writes into the catalog.
function watchList(feature, action, legacy, args) {
  return [].concat(legacy.variable || []).map((template) => {
    const name = fillTemplate(template, args);
    const used = (template.match(/\{[^}]+\}/g) || []).map((part) => part.slice(1, -1));
    const refuse = (why, path) => new DespiaError(ErrorCodes.BAD_ARGS, feature + '.' + action + ': ' + why, path);
    if (!used.length) {
      if (!jsNameOK(name)) throw refuse('"' + name + '" cannot be used as a window variable name');
      return name;
    }
    used.forEach((arg) => {
      if (typeof args[arg] !== 'string' || args[arg] === '') throw refuse(arg + ' must be a non-empty string', 'args.' + arg);
    });
    if (APP_CHANNELS.includes(name)) {
      throw refuse('"' + name + '" belongs to the app and cannot be read back on this page; use another ' + used[0], 'args.' + used[0]);
    }
    return name;
  });
}

// The app's answer envelope: { ok: true, data } on success; on failure
// { ok: false, error: '<message>', code: '<code>' }. An object-shaped
// `error: { code, message }` is accepted too.
function unwrapEnvelope(value) {
  if (value === null || typeof value !== 'object' || typeof value.ok !== 'boolean') return value;
  if (value.ok) return value.data;
  const err = value.error;
  const detail = err !== null && typeof err === 'object' ? err : {};
  const code = typeof value.code === 'string' && value.code ? value.code
    : typeof detail.code === 'string' && detail.code ? detail.code : ErrorCodes.INTERNAL;
  const message = typeof err === 'string' && err ? err
    : typeof detail.message === 'string' && detail.message ? detail.message : 'Native call failed';
  throw new DespiaError(code, message);
}

function legacyCall(despiaFunction, feature, action, legacy, args) {
  const watch = legacy.answer === 'none' ? [] : watchList(feature, action, legacy, args);
  const command = buildCommand(legacy, args);
  if (watch.length === 0) return despiaFunction(command).then(() => undefined);

  let waiting;
  try {
    waiting = despiaFunction(command, watch);
  } catch (e) {
    // As despia(command, watch): the command is sent, then a variable the page cannot clear or write fails.
    throw new DespiaError(ErrorCodes.BAD_ARGS, feature + '.' + action + ': cannot wait for ' + watch.join(', ') + ': ' + (e && e.message));
  }
  return waiting.then((values) => {
    values = values || {};
    const missing = watch.filter((name) => values[name] === undefined);
    if (missing.length) {
      throw new DespiaError(
        ErrorCodes.TIMEOUT,
        feature + '.' + action + ': no reply in ' + missing.join(', ')
      );
    }
    const value = Array.isArray(legacy.variable) ? values : values[watch[0]];
    return legacy.answer === 'envelope' ? unwrapEnvelope(value) : value;
  });
}

module.exports = { legacyCall, buildCommand };
