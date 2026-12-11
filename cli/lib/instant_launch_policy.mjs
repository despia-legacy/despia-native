

// despia.convert.instant-launch/1: the device's rules for an Instant Launch manifest, ported step for step from the app's
// InstantLaunchManifest (Swift: ios/packages/core/instant_launch/ios/InstantLaunchManifest.swift; Java: its Android twin)
// and the ManifestPolicy path and host rules it calls. Same order, same refusal codes, same generation id, so the CLI
// refuses to write anything a device would drop. tests/cli_test.mjs runs the apps' shared corpus (ios/packages/core/instant_launch/tests/contract/) against it.

import crypto from 'node:crypto';

const SCHEMA = 'despia.convert.instant-launch/1';
const MAX_MANIFEST_BYTES = 1048576;
const MAX_MEDIA_BYTES = 2097152;
const MAX_INT = 9007199254740991n;
const MAX_DEPTH = 8;

const TOP = new Set(['schema', 'version', 'generated_at', 'mode', 'entry', 'files', 'preconnect', 'critical', 'shell_routes',
  'must_update_now', 'min_version', 'revoke', 'signature']);
const FILE_KEYS = new Set(['path', 'host', 'sha256', 'size', 'content_type', 'cors', 'csp', 'recheck']);

class Refusal extends Error {
  constructor(code) { super(code); this.code = code; }
}

// Values: { t: 'object', m: [[keyBytes(latin1 string), value]] } | { t: 'array', a } | { t: 'string', s } |
// { t: 'integer', n (BigInt) } | { t: 'bool', b } | { t: 'other' } (null, or a number that is not a plain integer).

class Reader {
  constructor(bytes) { this.b = bytes; this.i = 0; }

  document() {
    const v = this.value(0);
    this.space();
    if (this.i !== this.b.length) throw new Refusal('bad_json');
    return v;
  }

  space() {
    const b = this.b;
    while (this.i < b.length && (b[this.i] === 0x20 || b[this.i] === 0x09 || b[this.i] === 0x0a || b[this.i] === 0x0d)) this.i++;
  }

  take(c) {
    this.space();
    if (this.i >= this.b.length || this.b[this.i] !== c.charCodeAt(0)) return false;
    this.i++;
    return true;
  }

  value(depth) {
    this.space();
    if (this.i >= this.b.length || depth > MAX_DEPTH) throw new Refusal('bad_json');
    if (this.take('{')) {
      const m = [];
      const keys = new Set();
      if (this.take('}')) return { t: 'object', m };
      do {
        this.space();
        const key = Buffer.from(this.text()).toString('latin1');
        if (!this.take(':')) throw new Refusal('bad_json');
        if (keys.has(key)) throw new Refusal('duplicate_key');
        keys.add(key);
        m.push([key, this.value(depth + 1)]);
      } while (this.take(','));
      if (!this.take('}')) throw new Refusal('bad_json');
      return { t: 'object', m };
    }
    if (this.take('[')) {
      const a = [];
      if (this.take(']')) return { t: 'array', a };
      do { a.push(this.value(depth + 1)); } while (this.take(','));
      if (!this.take(']')) throw new Refusal('bad_json');
      return { t: 'array', a };
    }
    if (this.b[this.i] === 0x22) return { t: 'string', s: Buffer.from(this.text()).toString('utf8') };
    if (this.word('true')) return { t: 'bool', b: true };
    if (this.word('false')) return { t: 'bool', b: false };
    if (this.word('null')) return { t: 'other' };
    const start = this.i;
    while (this.i < this.b.length && '+-.eE0123456789'.includes(String.fromCharCode(this.b[this.i]))) this.i++;
    const number = Buffer.from(this.b.subarray(start, this.i)).toString('latin1');
    if (!whole(number, /-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/)) throw new Refusal('bad_json');
    if (/[.eE]/.test(number) || number.length > 18) return { t: 'other' };
    return { t: 'integer', n: BigInt(number) };
  }

  word(w) {
    for (let k = 0; k < w.length; k++) if (this.b[this.i + k] !== w.charCodeAt(k)) return false;
    this.i += w.length;
    return true;
  }

  unit() {
    if (this.i + 4 > this.b.length) throw new Refusal('bad_json');
    let code = 0;
    for (let k = 0; k < 4; k++) {
      const d = parseInt(String.fromCharCode(this.b[this.i]), 16);
      if (Number.isNaN(d)) throw new Refusal('bad_json');
      code = code * 16 + d;
      this.i++;
    }
    return code;
  }

  // The bytes of a string, escapes resolved.
  text() {
    const b = this.b;
    if (this.i >= b.length || b[this.i] !== 0x22) throw new Refusal('bad_json');
    this.i++;
    const out = [];
    while (this.i < b.length) {
      const c = b[this.i++];
      if (c === 0x22) return out;
      if (c < 0x20) throw new Refusal('bad_json');
      if (c !== 0x5c) { out.push(c); continue; }
      if (this.i >= b.length) break;
      const e = b[this.i++];
      switch (e) {
        case 0x22: case 0x5c: case 0x2f: out.push(e); break;
        case 0x62: out.push(0x08); break;
        case 0x66: out.push(0x0c); break;
        case 0x6e: out.push(0x0a); break;
        case 0x72: out.push(0x0d); break;
        case 0x74: out.push(0x09); break;
        case 0x75: {
          let code = this.unit();
          if (code >= 0xd800 && code <= 0xdbff) {
            if (!(this.i + 2 <= b.length && b[this.i] === 0x5c && b[this.i + 1] === 0x75)) throw new Refusal('bad_json');
            this.i += 2;
            const low = this.unit();
            if (!(low >= 0xdc00 && low <= 0xdfff)) throw new Refusal('bad_json');
            code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
          } else if (code >= 0xdc00 && code <= 0xdfff) {
            throw new Refusal('bad_json');   // a lone low half is no scalar
          }
          out.push(...Buffer.from(String.fromCodePoint(code), 'utf8'));
          break;
        }
        default: throw new Refusal('bad_json');
      }
    }
    throw new Refusal('bad_json');
  }
}

function whole(s, re) { return new RegExp('^(?:' + re.source + ')$').test(s); }
function utf8Length(s) { return Buffer.byteLength(s, 'utf8'); }
function printable(s, lowest) {
  const low = lowest.charCodeAt(0);
  for (let k = 0; k < s.length; k++) { const c = s.charCodeAt(k); if (c < low || c > 0x7e) return false; }
  return true;
}
function mediaType(type) { const at = type.indexOf(';'); return at < 0 ? type : type.slice(0, at); }

function lookup(members, name) { const found = members.find(([k]) => k === name); return found ? found[1] : undefined; }
function only(members, known) { if (!members.every(([k]) => known.has(k))) throw new Refusal('bad_field'); }
function array(v, max) { if (!v || v.t !== 'array' || v.a.length > max) throw new Refusal('bad_field'); return v.a; }
function strings(v, max) { return array(v, max).map(string); }
function string(v) { if (!v || v.t !== 'string') throw new Refusal('bad_field'); return v.s; }
function bool(v) { if (!v || v.t !== 'bool') throw new Refusal('bad_field'); return v.b; }
function integer(v, min) {
  if (!v || v.t !== 'integer' || v.n < BigInt(min) || v.n > MAX_INT) throw new Refusal('bad_field');
  return Number(v.n);
}

// ManifestPolicy.pathIsCanonical
function pathIsCanonical(path) {
  const p = path.replace(/^\/+|\/+$/g, '');
  if (p === '' || p.includes('\0') || p.includes('\\')) return false;
  const lower = p.toLowerCase();
  if (['%2e', '%2f', '%5c', '%00'].some((x) => lower.includes(x))) return false;
  return !p.split('/').some((part) => part === '' || part === '.' || part === '..');
}

// ManifestPolicy.hostAllowed, for an origin isHost already accepted.
function hostAllowed(origin) {
  let u;
  try { u = new URL(origin); } catch { return false; }
  const scheme = u.protocol.slice(0, -1).toLowerCase();
  const host = u.hostname.toLowerCase();
  if (scheme === 'https') return true;
  return scheme === 'http' && (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]' || host.endsWith('.localhost'));
}

function upperHex(c) {
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x41 && c <= 0x46) return c - 0x41 + 10;
  return null;
}

// One spelling per file: the percent-encoded URL path, one leading "/", no query or fragment, upper-case escapes only where needed.
function isPath(path) {
  const b = Buffer.from(path, 'utf8');
  const slash = 0x2f;
  if (b.length < 2 || b.length > 1024 || b[0] !== slash || b[1] === slash || b[b.length - 1] === slash
    || !printable(path, '!') || !pathIsCanonical(path)) return false;
  let segment = 0;
  for (let i = 1; i < b.length; i++) {
    const c = b[i];
    if (c === 0x5c || c === 0x3f || c === 0x23) return false;
    segment = c === slash ? 0 : segment + 1;
    if (segment > 255) return false;
    if (c !== 0x25) continue;
    if (i + 2 >= b.length) return false;
    const high = upperHex(b[i + 1]);
    const low = upperHex(b[i + 2]);
    if (high === null || low === null) return false;
    const v = high * 16 + low;
    const ch = String.fromCharCode(v);
    const unreserved = /[A-Za-z0-9\-._~]/.test(ch);
    if (unreserved || v < 0x20 || v === 0x7f || ch === '/' || ch === '\\') return false;
  }
  return true;
}

function isSha256(s) { return /^[0-9a-f]{64}$/.test(s); }

function isHost(host) {
  if (utf8Length(host) > 253 || !whole(host, /[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[1-9][0-9]{0,4})?/)) return false;
  const parts = host.split(':');
  return parts.length < 2 || Number(parts[1]) <= 65535;
}

function isOrigin(origin) {
  if (origin.startsWith('https://')) return isHost(origin.slice(8));
  return origin.startsWith('http://') && isHost(origin.slice(7)) && hostAllowed(origin);
}

function header(row, key, max) {
  const found = lookup(row, key);
  if (found === undefined) return null;
  const value = string(found);
  if (utf8Length(value) === 0 || utf8Length(value) > max || !printable(value, ' ')) throw new Refusal('bad_header');
  return value;
}

function asset(row, rules) {
  only(row, FILE_KEYS);
  const path = string(lookup(row, 'path'));
  if (!isPath(path)) throw new Refusal('bad_path');
  const sha = string(lookup(row, 'sha256'));
  if (!isSha256(sha)) throw new Refusal('bad_hash');
  const size = integer(lookup(row, 'size'), 0);
  const type = string(lookup(row, 'content_type'));
  if (utf8Length(type) > 128 || !whole(type, /[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(; ?[A-Za-z0-9-]+=[A-Za-z0-9._-]+)*/)) {
    throw new Refusal('bad_header');
  }
  let host = null;
  const h = lookup(row, 'host');
  if (h !== undefined) {
    const value = string(h);
    if (!isHost(value) || value === rules.startHost || !rules.captureHosts.has(value)) throw new Refusal('bad_host');
    host = value;
  }
  const cors = header(row, 'cors', 256);
  const csp = header(row, 'csp', 8192);
  if (csp !== null && mediaType(type) !== 'text/html') throw new Refusal('bad_header');
  const r = lookup(row, 'recheck');
  const recheck = r === undefined ? false : bool(r);
  const media = mediaType(type);
  if (size > MAX_MEDIA_BYTES && (media.startsWith('audio/') || media.startsWith('video/') || media.startsWith('image/'))) {
    throw new Refusal('file_too_large');
  }
  return { host, path, sha256: sha, size, content_type: type, cors, csp, recheck };
}

function startHostFile(files, path) { return files.find((f) => f.host === null && f.path === path); }

function validate(bytes, rules) {
  if (bytes.length > MAX_MANIFEST_BYTES) throw new Refusal('manifest_too_large');
  try { new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { throw new Refusal('bad_json'); }
  const document = new Reader(bytes).document();
  if (document.t !== 'object') throw new Refusal('bad_field');
  const members = document.m;
  const named = lookup(members, 'schema');
  if (!named || named.t !== 'string' || named.s !== SCHEMA) throw new Refusal('unknown_schema');
  only(members, TOP);

  const version = integer(lookup(members, 'version'), 1);
  if (!whole(string(lookup(members, 'generated_at')), /[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,9})?Z/)) {
    throw new Refusal('bad_field');
  }
  const mode = string(lookup(members, 'mode'));
  if (mode !== 'spa' && mode !== 'assets') throw new Refusal('bad_field');

  const rows = array(lookup(members, 'files'), Infinity);
  if (rows.length === 0) throw new Refusal('bad_field');
  const files = [];
  const places = new Set();
  let total = 0;
  let overCap = false;
  for (const row of rows) {
    if (row.t !== 'object') throw new Refusal('bad_field');
    const a = asset(row.m, rules);
    const place = (a.host || '') + ' ' + a.path;
    if (places.has(place)) throw new Refusal('duplicate_path');
    places.add(place);
    files.push(a);
    if (a.size > rules.sizeCapBytes - total) overCap = true; else total += a.size;
  }
  for (const place of places) {
    const space = place.indexOf(' ');
    let from = space + 2;
    for (;;) {
      const slash = place.indexOf('/', from);
      if (slash < 0) break;
      if (places.has(place.slice(0, slash))) throw new Refusal('duplicate_path');
      from = slash + 1;
    }
  }
  if (overCap) throw new Refusal('size_cap');

  let entry = null;
  const e = lookup(members, 'entry');
  if (e !== undefined) {
    const path = string(e);
    const shell = startHostFile(files, path);
    if (!shell || mediaType(shell.content_type) !== 'text/html') throw new Refusal('bad_entry');
    entry = path;
  } else if (mode === 'spa') {
    throw new Refusal('bad_entry');
  }

  const preconnect = strings(lookup(members, 'preconnect'), 16);
  if (!preconnect.every(isOrigin)) throw new Refusal('bad_host');
  const critical = strings(lookup(members, 'critical'), 100);
  if (!critical.every((p) => startHostFile(files, p))) throw new Refusal('bad_critical');

  const sr = lookup(members, 'shell_routes');
  const shellRoutes = sr === undefined ? [] : strings(sr, 100);
  if (!shellRoutes.every((r) => r.startsWith('/') && printable(r, '!'))) throw new Refusal('bad_path');
  const mu = lookup(members, 'must_update_now');
  const mustUpdateNow = mu === undefined ? false : bool(mu);
  const rv = lookup(members, 'revoke');
  const revoke = rv === undefined ? [] : strings(rv, 100);
  if (!revoke.every(isSha256)) throw new Refusal('bad_hash');
  let signature = null;
  const s = lookup(members, 'signature');
  if (s !== undefined) {
    signature = string(s);
    if (!whole(signature, /[A-Za-z0-9+/]{86}==/)) throw new Refusal('bad_field');
  }
  let minVersion = 0;
  const mv = lookup(members, 'min_version');
  if (mv !== undefined) {
    minVersion = integer(mv, 1);
    if (minVersion > version) throw new Refusal('bad_min_version');
  }
  if (rules.currentVersion > 0 && version <= rules.currentVersion) throw new Refusal('downgrade');

  return { generation: idOf(members), version, mode, entry, files, preconnect, critical, shellRoutes, mustUpdateNow, minVersion, revoke, signature };
}

// Canonical form: keys sorted by their bytes, no space, only the escapes JSON requires.
function write(out, v) {
  switch (v.t) {
    case 'object':
      out.push('{');
      [...v.m].sort(([a], [b]) => Buffer.compare(Buffer.from(a, 'latin1'), Buffer.from(b, 'latin1'))).forEach(([k, val], i) => {
        if (i > 0) out.push(',');
        quote(out, Buffer.from(k, 'latin1'));
        out.push(':');
        write(out, val);
      });
      out.push('}');
      break;
    case 'array':
      out.push('[');
      v.a.forEach((item, i) => { if (i > 0) out.push(','); write(out, item); });
      out.push(']');
      break;
    case 'string': quote(out, Buffer.from(v.s, 'utf8')); break;
    case 'integer': out.push(v.n.toString()); break;
    case 'bool': out.push(v.b ? 'true' : 'false'); break;
    default: out.push('null');
  }
}

function quote(out, bytes) {
  const parts = [0x22];
  for (const c of bytes) {
    if (c === 0x22 || c === 0x5c) parts.push(0x5c, c);
    else if (c === 0x08) parts.push(0x5c, 0x62);
    else if (c === 0x09) parts.push(0x5c, 0x74);
    else if (c === 0x0a) parts.push(0x5c, 0x6e);
    else if (c === 0x0c) parts.push(0x5c, 0x66);
    else if (c === 0x0d) parts.push(0x5c, 0x72);
    else if (c < 0x20) parts.push(...Buffer.from('\\u' + c.toString(16).padStart(4, '0'), 'latin1'));
    else parts.push(c);
  }
  parts.push(0x22);
  out.push(Buffer.from(parts));
}

function idOf(members) {
  const out = [];
  write(out, { t: 'object', m: members.filter(([k]) => k !== 'signature') });
  return crypto.createHash('sha256').update(Buffer.concat(out.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : p)))).digest('hex');
}

/** rules: { startHost, captureHosts: Set|string[], sizeCapBytes, currentVersion }. Returns { error } or { manifest }. */
function check(bytes, rules) {
  const r = {
    startHost: rules.startHost || '',
    captureHosts: new Set(rules.captureHosts || []),
    sizeCapBytes: rules.sizeCapBytes === undefined ? 40 * 1048576 : rules.sizeCapBytes,
    currentVersion: rules.currentVersion || 0,
  };
  try {
    return { error: null, manifest: validate(Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes), r) };
  } catch (e) {
    return { error: e instanceof Refusal ? e.code : 'bad_json', manifest: null };
  }
}

/** The generation id of a manifest (SHA-256 of its canonical form without the signature); null when not a JSON object. */
function generationId(bytes) {
  try {
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
    const doc = new Reader(buf).document();
    return doc.t === 'object' ? idOf(doc.m) : null;
  } catch { return null; }
}

export { SCHEMA, MAX_MANIFEST_BYTES, MAX_MEDIA_BYTES, check, generationId, isPath, isSha256, isHost, isOrigin };
