#!/usr/bin/env node
'use strict';

// despia instant-launch: writes and edits the published Instant Launch manifest, /.well-known/despia/instant-launch.json
// (schema despia.convert.instant-launch/1), from a build folder.
//
//   generate <build folder>     hash every file (SHA-256 and size) into a new manifest with a higher version
//   revoke <generation id>      tell devices to drop a published version now (republished with a higher version)
//   min-version <n>             the oldest version devices may keep (republished with a higher version)
//   rollback                    republish the previous manifest's files with a higher version, revoking the current one
//
// Every manifest written is first checked with the device's own rules (instant-launch-policy.js), so nothing a device
// would drop is ever published. Each published manifest is also kept in a history folder (default .despia/instant-launch
// in the working folder, never inside the build), which is what rollback reads.
// Runs as `despia instant-launch ...` once the despia bin registers `command`, or directly as `node cli/instant-launch.js ...`.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const policy = require('./instant-launch-policy');

const WELL_KNOWN = '.well-known/despia/instant-launch.json';
const DEFAULT_HISTORY = path.join('.despia', 'instant-launch');

// Content types for the files a web build holds. A file of any other type is left out (it stays live).
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.cjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.map': null, '.wasm': 'application/wasm', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.avif': 'image/avif', '.gif': 'image/gif', '.ico': 'image/x-icon', '.bmp': 'image/bmp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.pdf': 'application/pdf',
};

class CliError extends Error {
  constructor(message, code = 'usage') { super(message); this.code = code; }
}

function nowStamp(now) { return (now || new Date()).toISOString().replace(/\.\d+Z$/, 'Z'); }

function sha256(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }

// The percent-encoded URL path of a file, in the one spelling the device accepts; null when it has none.
function urlPath(relativeParts) {
  const p = '/' + relativeParts.map((s) => encodeURIComponent(s)).join('/');
  return policy.isPath(p) ? p : null;
}

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, base, out);
    else if (e.isFile()) out.push(path.relative(base, full).split(path.sep));
    // symlinks and other kinds are not followed: a build folder is plain files
  }
  return out;
}

/** Hash a build folder into file rows. Returns { files, skipped: [{ path, reason }] }. */
function scan(root, { sizeCapBytes = 40 * 1048576 } = {}) {
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new CliError('not a folder: ' + root);
  const files = [];
  const skipped = [];
  for (const parts of walk(root)) {
    const shown = '/' + parts.join('/');
    if (shown.startsWith('/.well-known/despia/')) continue;
    const ext = path.extname(parts[parts.length - 1]).toLowerCase();
    const type = TYPES[ext];
    if (type === null) continue;   // source maps are never bundled
    if (!type) { skipped.push({ path: shown, reason: 'unknown type' }); continue; }
    const p = urlPath(parts);
    if (!p) { skipped.push({ path: shown, reason: 'name the app cannot address' }); continue; }
    const bytes = fs.readFileSync(path.join(root, ...parts));
    if (/^(image|audio|video)\//.test(type) && bytes.length > policy.MAX_MEDIA_BYTES) {
      skipped.push({ path: shown, reason: 'media over 2 MB' });
      continue;
    }
    files.push({ path: p, sha256: sha256(bytes), size: bytes.length, content_type: type });
  }
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > sizeCapBytes) {
    throw new CliError(`the build is ${total} bytes, over size_cap_mb (${sizeCapBytes / 1048576} MB): devices would keep nothing`, 'size_cap');
  }
  return { files, skipped };
}

/** The manifest bytes as written: two-space JSON and a newline. */
function serialize(manifest) { return Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8'); }

function readManifest(file) {
  let bytes;
  try { bytes = fs.readFileSync(file); } catch { return null; }
  let manifest;
  try { manifest = JSON.parse(bytes.toString('utf8')); } catch { throw new CliError('not JSON: ' + file, 'bad_json'); }
  if (!manifest || manifest.schema !== policy.SCHEMA) throw new CliError('not an Instant Launch manifest: ' + file, 'unknown_schema');
  return manifest;
}

// History: <dir>/<version>.json, one per published manifest.
function readHistory(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter((n) => /^[1-9][0-9]*\.json$/.test(n))
    .map((n) => readManifest(path.join(dir, n)))
    .filter(Boolean)
    .sort((a, b) => a.version - b.version);
}

function writeAtomic(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, bytes);
  fs.renameSync(temp, file);
}

/** Check a manifest with the device's rules; throws with the device's refusal code. Returns { bytes, generation }. */
function verify(manifest, { startHost, captureHosts, sizeCapBytes } = {}) {
  const bytes = serialize(manifest);
  const hosts = new Set(captureHosts || []);
  for (const f of manifest.files) if (f.host) hosts.add(f.host);   // a capture host the publisher named
  const verdict = policy.check(bytes, { startHost: startHost || '', captureHosts: hosts, sizeCapBytes, currentVersion: 0 });
  if (verdict.error) throw new CliError('a device would refuse this manifest: ' + verdict.error, verdict.error);
  return { bytes, generation: verdict.manifest.generation };
}

function highestVersion(current, history) {
  return Math.max(0, current ? current.version : 0, ...history.map((m) => m.version));
}

function nextVersion(current, history, wanted) {
  const floor = highestVersion(current, history);
  if (wanted === undefined) return floor + 1;
  if (!Number.isSafeInteger(wanted) || wanted < 1) throw new CliError('--version is a whole number of at least 1');
  if (wanted <= floor) throw new CliError(`--version ${wanted} is not above ${floor}, the highest version published: devices would refuse it`, 'downgrade');
  return wanted;
}

// The kill-switch members of a manifest carried into the next one; the signature never is (it would not match).
function carried(m) {
  const out = {};
  if (m && m.min_version !== undefined) out.min_version = m.min_version;
  if (m && Array.isArray(m.revoke) && m.revoke.length) out.revoke = [...m.revoke];
  return out;
}

function addRevoked(list, ids) {
  const out = [...(list || [])];
  for (const id of ids) if (!out.includes(id)) out.push(id);
  return out.slice(-100);   // the device reads at most 100; the oldest go first
}

// Member order as the docs show it.
function ordered(m) {
  const keys = ['schema', 'version', 'generated_at', 'mode', 'entry', 'files', 'preconnect', 'critical', 'shell_routes',
    'must_update_now', 'min_version', 'revoke'];
  const out = {};
  for (const k of keys) if (m[k] !== undefined) out[k] = m[k];
  return out;
}

function paths(opts) {
  const out = opts.out || (opts.dir ? path.join(opts.dir, WELL_KNOWN) : WELL_KNOWN);
  const history = opts.history || DEFAULT_HISTORY;
  return { out, history };
}

function publish(manifest, opts, extra) {
  const { out, history } = paths(opts);
  const m = ordered(manifest);
  const { bytes, generation } = verify(m, opts);
  if (!opts.dryRun) {
    writeAtomic(out, bytes);
    writeAtomic(path.join(history, m.version + '.json'), bytes);
  }
  return { ok: true, version: m.version, generation, files: m.files.length, bytes: m.files.reduce((n, f) => n + f.size, 0),
    out, written: !opts.dryRun, manifest: m, ...extra };
}

function loadCurrent(opts) {
  const { out, history } = paths(opts);
  const kept = readHistory(history);
  // A build folder is usually wiped on every deploy: then the newest kept version is the current one.
  return { current: readManifest(out) || kept[kept.length - 1] || null, history: kept };
}

/** generate: a new manifest from a build folder. */
function generate(opts) {
  if (!opts.dir) throw new CliError('generate needs a build folder');
  const sizeCapBytes = (opts.sizeCapMb === undefined ? 40 : opts.sizeCapMb) * 1048576;
  const { current, history } = loadCurrent(opts);
  const { files, skipped } = scan(opts.dir, { sizeCapBytes });
  if (!files.length) throw new CliError('no file in ' + opts.dir + ' can be bundled');
  const mode = opts.mode || 'spa';
  if (mode !== 'spa' && mode !== 'assets') throw new CliError('--mode is spa or assets');
  const entry = opts.entry !== undefined ? opts.entry : (files.some((f) => f.path === '/index.html') ? '/index.html' : undefined);
  if (mode === 'spa' && !entry) throw new CliError('spa mode needs an entry: no /index.html in ' + opts.dir + ' (give --entry or --mode assets)', 'bad_entry');
  if (entry && !files.some((f) => f.path === entry && f.content_type.startsWith('text/html'))) {
    throw new CliError('--entry ' + entry + ' is not an HTML file of the build', 'bad_entry');
  }
  const m = {
    schema: policy.SCHEMA,
    version: nextVersion(current, history, opts.version),
    generated_at: nowStamp(opts.now),
    mode,
    files,
    preconnect: opts.preconnect || [],
    critical: opts.critical || [],
    ...carried(current),
  };
  if (entry) m.entry = entry;
  if (opts.shellRoutes && opts.shellRoutes.length) m.shell_routes = opts.shellRoutes;
  if (opts.mustUpdateNow) m.must_update_now = true;
  if (opts.minVersion !== undefined) m.min_version = opts.minVersion;
  return publish(m, { ...opts, sizeCapBytes }, { skipped });
}

function needCurrent(current, what) {
  if (!current) throw new CliError(what + ' edits the published manifest, and there is none yet: run generate first', 'no_manifest');
}

/** revoke: devices drop the named generations now. */
function revoke(opts) {
  const ids = (opts.ids || []).map((s) => String(s).toLowerCase());
  if (!ids.length) throw new CliError('revoke needs a generation id (64 hex digits)');
  for (const id of ids) if (!policy.isSha256(id)) throw new CliError('not a generation id (64 hex digits): ' + id, 'bad_hash');
  const { current, history } = loadCurrent(opts);
  needCurrent(current, 'revoke');
  const m = { ...current, ...carried(current), version: nextVersion(current, history, opts.version), generated_at: nowStamp(opts.now) };
  delete m.signature;
  delete m.must_update_now;
  m.revoke = addRevoked(current.revoke, ids);
  return publish(m, opts, { revoked: ids });
}

/** min-version: the oldest version devices may keep. */
function minVersion(opts) {
  const n = opts.value;
  if (!Number.isSafeInteger(n) || n < 1) throw new CliError('min-version needs a whole number of at least 1');
  const { current, history } = loadCurrent(opts);
  needCurrent(current, 'min-version');
  const version = nextVersion(current, history, opts.version);
  if (n > version) throw new CliError(`min-version ${n} is above the version this publish gets (${version})`, 'bad_min_version');
  const m = { ...current, version, generated_at: nowStamp(opts.now), min_version: n };
  delete m.signature;
  delete m.must_update_now;
  return publish(m, opts, {});
}

/** rollback: the previous manifest's files again, with a higher version; the current generation is revoked. */
function rollback(opts) {
  const { current, history } = loadCurrent(opts);
  needCurrent(current, 'rollback');
  const idOf = (m) => policy.generationId(serialize(m));
  const currentId = idOf(current);
  const revoked = new Set(current.revoke || []);
  const sameFiles = (a, b) => JSON.stringify(a.files) === JSON.stringify(b.files) && a.entry === b.entry && a.mode === b.mode;
  // The newest earlier version whose files differ from the current one's (a revoke or min-version publish keeps the files).
  const earlier = history.filter((h) => h.version < current.version && !sameFiles(h, current) && !revoked.has(idOf(h)));
  let target = earlier[earlier.length - 1];
  if (opts.to !== undefined) {
    target = history.find((h) => h.version === opts.to);
    if (!target) throw new CliError('no published version ' + opts.to + ' in the history folder', 'no_manifest');
  }
  if (!target) throw new CliError('no earlier version with other files in the history folder to roll back to', 'no_manifest');
  if (opts.dir) {
    const mismatch = target.files.filter((f) => !f.host).find((f) => {
      const file = path.join(opts.dir, ...decodeURIComponent(f.path).split('/').filter(Boolean));
      try { return sha256(fs.readFileSync(file)) !== f.sha256; } catch { return true; }
    });
    if (mismatch) {
      throw new CliError(`the build folder does not hold version ${target.version}'s files (${mismatch.path} differs): deploy that build first, or devices drop the rollback`, 'mismatch');
    }
  }
  const version = nextVersion(current, history, opts.version);
  const m = {
    schema: policy.SCHEMA, version, generated_at: nowStamp(opts.now), mode: target.mode, files: target.files,
    preconnect: target.preconnect || [], critical: target.critical || [],
  };
  if (target.entry) m.entry = target.entry;
  if (target.shell_routes) m.shell_routes = target.shell_routes;
  const k = carried(current);
  if (k.min_version !== undefined) m.min_version = Math.min(k.min_version, version);
  m.revoke = opts.keepCurrent ? (k.revoke || []) : addRevoked(k.revoke, [currentId]);
  if (!m.revoke.length) delete m.revoke;
  return publish(m, opts, { rolledBackTo: target.version, revoked: opts.keepCurrent ? [] : [currentId] });
}

const HELP = `despia instant-launch <command> [options]

Commands:
  generate <build folder>   hash the build into /.well-known/despia/instant-launch.json with a higher version
  revoke <generation id>    devices drop that published version now (more ids may follow)
  min-version <n>           devices drop any saved version below n
  rollback                  republish the previous version's files with a higher version and revoke the current one

Options:
  --out <file>              the manifest (default <build folder>/${WELL_KNOWN}, or ./${WELL_KNOWN})
  --dir <build folder>      for revoke, min-version and rollback: where the manifest lives; rollback also checks the files
  --history <folder>        published versions kept for rollback (default ./${DEFAULT_HISTORY.split(path.sep).join('/')})
  --version <n>             this publish's version (default: one above the highest published)
  --mode spa|assets         generate: spa (default) answers every page with the entry; assets bundles static files only
  --entry <path>            generate: the shell document (default /index.html)
  --preconnect <origin>     generate: an origin to connect to early (repeatable)
  --critical <path>         generate: a file the first paint needs (repeatable)
  --shell-route <pattern>   generate: a route the shell answers (repeatable)
  --must-update-now         generate: devices apply this version before the next launch
  --min-version <n>         generate: also set min_version
  --size-cap-mb <n>         the app's size_cap_mb (default 40)
  --capture-host <host>     a capture host the app allows (repeatable)
  --start-host <host>       the app's start host
  --to <version>            rollback: the version to restore (default the one before the current files)
  --keep-current            rollback: do not revoke the current version
  --dry-run                 check and print, write nothing
  --json                    print the result as JSON
  -h, --help                this help
`;

function parseArgs(argv) {
  const opts = { _: [] };
  const many = { '--preconnect': 'preconnect', '--critical': 'critical', '--shell-route': 'shellRoutes', '--capture-host': 'captureHosts' };
  const one = { '--out': 'out', '--dir': 'dir', '--history': 'history', '--mode': 'mode', '--entry': 'entry', '--start-host': 'startHost' };
  const ints = { '--version': 'version', '--min-version': 'minVersion', '--size-cap-mb': 'sizeCapMb', '--to': 'to' };
  const flags = { '--must-update-now': 'mustUpdateNow', '--keep-current': 'keepCurrent', '--dry-run': 'dryRun', '--json': 'json' };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    let inline;
    if (a.startsWith('--') && a.includes('=')) { inline = a.slice(a.indexOf('=') + 1); a = a.slice(0, a.indexOf('=')); }
    const value = () => {
      if (inline !== undefined) return inline;
      if (i + 1 >= argv.length) throw new CliError(a + ' needs a value');
      return argv[++i];
    };
    if (a === '-h' || a === '--help') opts.help = true;
    else if (flags[a]) opts[flags[a]] = true;
    else if (many[a]) (opts[many[a]] = opts[many[a]] || []).push(value());
    else if (one[a]) opts[one[a]] = value();
    else if (ints[a]) {
      const v = value();
      if (!/^[0-9]+$/.test(v) || !Number.isSafeInteger(Number(v))) throw new CliError(a + ' needs a whole number');
      opts[ints[a]] = Number(v);
    } else if (a.startsWith('-') && a !== '-') throw new CliError('unknown option ' + a);
    else opts._.push(a);
  }
  return opts;
}

/** The command handler: argv after `instant-launch`. Returns the exit code; writes to the given streams. */
function command(argv, { stdout = process.stdout, stderr = process.stderr, now } = {}) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    stderr.write('despia instant-launch: ' + e.message + '\n');
    return 2;
  }
  const [sub, ...rest] = opts._;
  if (opts.help || !sub) { (sub || opts.help ? stdout : stderr).write(HELP); return opts.help ? 0 : 2; }
  if (now) opts.now = now;
  try {
    let result;
    if (sub === 'generate') {
      if (rest.length > 1) throw new CliError('generate takes one build folder');
      if (rest[0]) opts.dir = rest[0];
      result = generate(opts);
    } else if (sub === 'revoke') {
      result = revoke({ ...opts, ids: rest });
    } else if (sub === 'min-version') {
      if (rest.length !== 1 || !/^[0-9]+$/.test(rest[0])) throw new CliError('min-version needs one whole number');
      result = minVersion({ ...opts, value: Number(rest[0]) });
    } else if (sub === 'rollback') {
      if (rest.length) throw new CliError('rollback takes no argument (use --to <version>)');
      result = rollback(opts);
    } else {
      throw new CliError('unknown command ' + sub + ' (generate, revoke, min-version, rollback)');
    }
    if (opts.json) {
      const { manifest, ...summary } = result;
      stdout.write(JSON.stringify(opts.dryRun ? result : summary) + '\n');
    } else {
      for (const s of result.skipped || []) stderr.write(`left out (${s.reason}): ${s.path}\n`);
      if (opts.dryRun) stdout.write(serialize(result.manifest).toString('utf8'));
      stdout.write(`${opts.dryRun ? 'checked' : 'wrote'} ${result.out}: version ${result.version}, ${result.files} files, ${result.bytes} bytes, generation ${result.generation}` +
        (result.rolledBackTo ? `, files of version ${result.rolledBackTo}` : '') +
        (result.revoked && result.revoked.length ? `, revoked ${result.revoked.join(', ')}` : '') + '\n');
    }
    return 0;
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    if (opts.json) stdout.write(JSON.stringify({ ok: false, error: e.code, message: e.message }) + '\n');
    else stderr.write('despia instant-launch: ' + e.message + '\n');
    return 1;
  }
}

module.exports = { command, generate, revoke, minVersion, rollback, scan, verify, parseArgs, CliError, WELL_KNOWN, HELP };

if (require.main === module) process.exitCode = command(process.argv.slice(2));
