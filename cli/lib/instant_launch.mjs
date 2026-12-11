// CLI2: the published Instant Launch manifest (/.well-known/despia/instant-launch.json, schema despia.convert.instant-launch/1).
// The rules are the device's (InstantLaunchManifest.java / .swift): a file list with SHA-256 and size, a strictly increasing version, revoke[] and
// min_version. Every manifest this writes is also kept in instant-launch.d/v<version>.json beside it, so `rollback` can republish the one before,
// and in the store (opts.store, .despia/instant-launch in the working folder), so a build folder wiped on every deploy never restarts the
// version (phones refuse that as a downgrade). Before anything is written the manifest goes through instant_launch_policy.mjs, a port of the
// device's InstantLaunchManifest: a manifest a phone would drop is never published.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import * as policy from './instant_launch_policy.mjs';

export const SCHEMA = 'despia.convert.instant-launch/1';
export const MANIFEST_PATH = '.well-known/despia/instant-launch.json';
export const HISTORY_DIR = '.well-known/despia/instant-launch.d';
const MAX_MEDIA_BYTES = 2_097_152;
const HEX64 = /^[0-9a-f]{64}$/;

const TYPES = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8', json: 'application/json', map: 'application/json', webmanifest: 'application/manifest+json',
  txt: 'text/plain; charset=utf-8', xml: 'application/xml', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf',
  otf: 'font/otf', wasm: 'application/wasm', mp3: 'audio/mpeg', mp4: 'video/mp4', webm: 'video/webm',
};
export const contentTypeOf = (name) => TYPES[(/\.([A-Za-z0-9]+)$/.exec(name)?.[1] ?? '').toLowerCase()] ?? 'application/octet-stream';

export class IlError extends Error {}

/** The URL path of a file: each segment percent-encoded, escapes upper case, only where a character needs one (InstantLaunchManifest.isPath). */
export function urlPath(rel) {
  return '/' + rel.split(sep).join('/').split('/').map(encodeURIComponent).join('/');
}

/** Keys sorted, no space: the device's canonical form. The generation id is its SHA-256 without the signature. */
export function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
export function generationId(m) {
  const { signature: _s, ...signed } = m;
  return createHash('sha256').update(canonical(signed), 'utf8').digest('hex');
}

function walk(root, dir, out) {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (e.name.startsWith('.')) continue;   // dot files and .well-known (the manifest and its history) are never bundled
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(root, full, out);
    else if (e.isFile()) out.push(full);
  }
  return out;
}

function readJson(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (e) { throw new IlError(`${path}: not a readable manifest (${e.message})`); }
}

/** The manifest a command starts from: --manifest, or the one inside --dir. */
/** Manifests kept in a history folder (v<N>.json), oldest first. */
function kept(folder) {
  if (!folder || !existsSync(folder)) return [];
  return readdirSync(folder).map((f) => /^v([0-9]+)\.json$/.exec(f)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b)
    .map((v) => readJson(join(folder, `v${v}.json`)));
}

/** The highest version in the store: the floor of the next one. */
const storeFloor = (opts) => Math.max(0, ...kept(opts.store).map((m) => m.version));

export function current(opts) {
  const path = opts.manifest ?? join(opts.dir ?? '.', MANIFEST_PATH);
  if (!existsSync(path)) {
    const stored = kept(opts.store);
    return { path, manifest: stored.length ? stored[stored.length - 1] : null };
  }
  const m = readJson(path);
  if (m.schema !== SCHEMA) throw new IlError(`${path}: schema is ${JSON.stringify(m.schema)}, want ${SCHEMA}`);
  return { path, manifest: m };
}

function write(path, m, opts = {}) {
  const hosts = new Set(m.files.map((f) => f.host).filter(Boolean));
  const capMb = Number(opts['size-cap-mb'] ?? 40);
  const verdict = policy.check(Buffer.from(JSON.stringify(m, null, 2) + '\n'), { startHost: '', captureHosts: hosts, sizeCapBytes: capMb * 1_048_576, currentVersion: 0 });
  if (verdict.error) { const e = new IlError(`a phone would refuse this manifest (${verdict.error}); nothing written`); e.code = 1; e.refusal = verdict.error; throw e; }
  if (opts.store) {
    mkdirSync(opts.store, { recursive: true });
    writeFileSync(join(opts.store, `v${m.version}.json`), JSON.stringify(m, null, 2) + '\n');
  }
  const history = join(path, '..', 'instant-launch.d');
  mkdirSync(history, { recursive: true });
  const text = JSON.stringify(m, null, 2) + '\n';
  writeFileSync(join(history, `v${m.version}.json`), text);
  writeFileSync(path, text);
  return { path, version: m.version, generation: generationId(m), files: m.files.length, manifest: m };
}

const now = (opts) => opts.now ?? new Date().toISOString();
const nextVersion = (m, opts) => {
  const floor = Math.max(m ? m.version : 0, storeFloor(opts));
  const v = opts.version !== undefined ? Number(opts.version) : floor + 1;
  if (!Number.isSafeInteger(v) || v < 1) throw new IlError('--version must be a whole number of 1 or more');
  if (v <= floor) throw new IlError(`version ${v} is not above the published ${floor}; devices refuse a downgrade`);
  return v;
};

/** generate: the manifest of a build folder. */
export function generate(opts) {
  const dir = opts.dir;
  if (!dir || !existsSync(dir) || !statSync(dir).isDirectory()) throw new IlError('instant-launch generate needs --dir <build folder>');
  const { path, manifest: prev } = current(opts);
  const warnings = [];
  const files = [];
  for (const full of walk(dir, dir, [])) {
    const rel = relative(dir, full);
    const bytes = readFileSync(full);
    const type = contentTypeOf(rel);
    const media = type.split(';')[0];
    if (bytes.length > MAX_MEDIA_BYTES && /^(audio|video|image)\//.test(media)) { warnings.push(`${rel}: media over 2 MiB is never bundled (loads live)`); continue; }
    const p = urlPath(rel);
    if (!policy.isPath(p)) { warnings.push(`${rel}: a name the app cannot address (over 1024 characters, a segment over 255, or a backslash), skipped`); continue; }
    files.push({ path: p, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, content_type: type });
  }
  if (!files.length) throw new IlError(`${dir}: no files to bundle`);
  const capMb = Number(opts['size-cap-mb'] ?? 40);
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > capMb * 1_048_576) throw new IlError(`the bundle is ${total} bytes, over the app's size cap of ${capMb} MB (devices refuse it)`);
  const entry = opts.entry ?? (files.some((f) => f.path === '/index.html') ? '/index.html' : undefined);
  const mode = opts.mode ?? (entry ? 'spa' : 'assets');
  if (mode !== 'spa' && mode !== 'assets') throw new IlError('--mode is spa or assets');
  if (entry && !files.some((f) => f.path === entry && f.content_type.startsWith('text/html'))) throw new IlError(`--entry ${entry} is not an HTML file of the build`);
  if (mode === 'spa' && !entry) throw new IlError('spa mode needs an entry HTML file (--entry)');
  const m = { schema: SCHEMA, version: nextVersion(prev, opts), generated_at: now(opts), mode };
  if (entry) m.entry = entry;
  m.files = files;
  m.preconnect = [];
  m.critical = entry ? [entry] : [];
  // A kill switch already published stays in force for the next build.
  if (prev?.min_version) m.min_version = prev.min_version;
  if (prev?.revoke?.length) m.revoke = [...prev.revoke];
  return { ...write(path, m, opts), warnings };
}

function republish(opts, edit) {
  const { path, manifest: m } = current(opts);
  if (!m) throw new IlError(`${path}: no published manifest yet; run instant-launch generate first`);
  const next = { ...m, version: nextVersion(m, opts), generated_at: now(opts) };
  delete next.signature;   // a signature covers the old bytes; re-sign after editing
  edit(next, m);
  return write(path, next, opts);
}

/** revoke <generation>: devices drop that generation now. */
export function revoke(opts, hash) {
  if (!HEX64.test(hash ?? '')) throw new IlError('revoke needs a generation id: 64 lower-case hex characters');
  return republish(opts, (n) => {
    const list = [...new Set([...(n.revoke ?? []), hash])];
    if (list.length > 100) throw new IlError('revoke[] holds at most 100 ids');
    n.revoke = list;
  });
}

/** min-version <n>: devices drop every generation under n. */
export function minVersion(opts, value) {
  const v = Number(value);
  if (!Number.isSafeInteger(v) || v < 1) throw new IlError('min-version needs a whole number of 1 or more');
  return republish(opts, (n) => {
    if (v > n.version) throw new IlError(`min-version ${v} is above the new manifest's version ${n.version}`);
    n.min_version = v;
  });
}

/** rollback: the previous manifest's files again, under a higher version; the generation rolled back from is revoked. */
export function rollback(opts) {
  const { path, manifest: m } = current(opts);
  if (!m) throw new IlError(`${path}: no published manifest yet`);
  const history = join(path, '..', 'instant-launch.d');
  const byVersion = new Map();
  for (const k of [...kept(opts.store), ...kept(history)]) byVersion.set(k.version, k);
  // The newest kept manifest whose files differ from the current ones (a revoke or min-version republish keeps the files) and that is not revoked.
  const same = (a) => canonical(a.files) === canonical(m.files) && a.entry === m.entry && a.mode === m.mode;
  const revoked = new Set(m.revoke ?? []);
  const prior = [...byVersion.values()].filter((p) => p.version < m.version).sort((a, b) => b.version - a.version)
    .find((p) => !same(p) && !revoked.has(generationId(p)));
  if (!prior) throw new IlError('no earlier build to roll back to in instant-launch.d');
  return republish(opts, (n) => {
    n.mode = prior.mode; n.files = prior.files; n.preconnect = prior.preconnect ?? []; n.critical = prior.critical ?? [];
    if (prior.entry) n.entry = prior.entry; else delete n.entry;
    if (prior.shell_routes) n.shell_routes = prior.shell_routes; else delete n.shell_routes;
    if (opts['no-revoke'] !== true) n.revoke = [...new Set([...(n.revoke ?? []), generationId(m)])].slice(-100);
  });
}
