// The Despia CLI (`npx despia`, CLI1-CLI4). Every API command calls the public Convert API (REST /api/v1, the same operations as MCP), resolved by
// operationId from the served /api/v1/openapi.json: no private endpoint, no copy of a path here. The command table is commands.json; the CLI4 drift
// gate (convert-public-api/tests/cli_commands_test.ts) fails when a token-callable operation has neither a command there nor a recorded exclusion.
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { systemKeyring } from './keyring.mjs';
import { TOKEN_RE } from './token.mjs';

const COMMANDS = JSON.parse(readFileSync(new URL('../commands.json', import.meta.url), 'utf8')).commands;
export { TOKEN_RE };
const DEFAULT_API = 'https://convert.despia.com';

export class CliError extends Error { constructor(msg, code = 1) { super(msg); this.code = code; } }

/** argv to { words, flags }: `--name value`, `--name=value`, `--flag` (true when the next word is another flag or absent). */
export function parseArgs(argv) {
  const words = []; const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { words.push(...argv.slice(i + 1)); break; }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const key = eq > 0 ? a.slice(2, eq) : a.slice(2);
      let val = eq > 0 ? a.slice(eq + 1) : (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : true);
      if (key in flags) val = [].concat(flags[key], val);
      flags[key] = val;
    } else if (a === '-h') flags.help = true;
    else words.push(a);
  }
  return { words, flags };
}

/** The longest command of the table that starts the words. */
export function findCommand(words) {
  for (let n = Math.min(words.length, 4); n > 0; n--) {
    const name = words.slice(0, n).join(' ');
    if (COMMANDS[name]) return { name, op: COMMANDS[name], rest: words.slice(n) };
  }
  return null;
}
export const commandTable = () => ({ ...COMMANDS });

// Command files (the extension point, one file per command group): lib/commands/*.mjs, see lib/commands/README.md.
const COMMAND_DIR = new URL('./commands/', import.meta.url);
export const FILE_COMMANDS = [];
for (const f of readdirSync(COMMAND_DIR).filter((n) => n.endsWith('.mjs')).sort()) {
  const mod = await import(new URL(f, COMMAND_DIR));
  for (const c of [].concat(mod.default ?? [])) {
    if (!Array.isArray(c.words) || !c.words.length || typeof c.run !== 'function') throw new Error(`lib/commands/${f}: a command needs words[] and run()`);
    FILE_COMMANDS.push({ ...c, file: f, name: c.words.join(' ') });
  }
}

/** The longest file command that starts the words (file commands win over the table at equal or longer length). */
export function findFileCommand(words) {
  let best = null;
  for (const c of FILE_COMMANDS) {
    if (c.words.length <= words.length && c.words.every((w, i) => words[i] === w) && (!best || c.words.length > best.words.length)) best = c;
  }
  return best ? { cmd: best, rest: words.slice(best.words.length) } : null;
}

function usage() {
  const groups = {};
  for (const name of Object.keys(COMMANDS).sort()) (groups[name.split(' ')[0]] ??= []).push(name);
  const sections = {};
  for (const c of FILE_COMMANDS) (sections[c.section ?? 'Other'] ??= []).push(...(c.help ?? [c.name]));
  return [
    'Despia CLI: the Despia Convert API from a terminal.',
    '',
    'Usage: despia <command> [args] [--flags] [--json]',
    '',
    ...Object.entries(sections).flatMap(([h, lines]) => [`${h}:`, ...lines.map((l) => `  ${l}`), '']),
    'API commands (path parameters as positional args or --name; other --flags are the query for GET/DELETE and the body otherwise;',
    '--body <json | @file> sends a whole body; --file <field>=<path> sends multipart; builds start --follow waits for the build):',
    ...Object.entries(groups).map(([g, names]) => `  ${g.padEnd(22)}${names.map((n) => n.slice(g.length).trim() || '(itself)').join(', ')}`),
    '',
    'Global: --json (machine output), --api <origin> (default DESPIA_API_URL or https://convert.despia.com), --help.',
    'The token comes from DESPIA_TOKEN, else from the keychain (despia login). It is never printed or written to a file.',
  ].join('\n');
}

export function makeContext(env = process.env, io = {}) {
  const stdout = io.stdout ?? ((s) => process.stdout.write(s));
  const stderr = io.stderr ?? ((s) => process.stderr.write(s));
  return {
    env, stdout, stderr,
    fetch: io.fetch ?? globalThis.fetch,
    keyring: io.keyring !== undefined ? io.keyring : systemKeyring(),
    readSecret: io.readSecret ?? readSecretFromTerminal,
    sleep: io.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    cwd: io.cwd ?? process.cwd(),
  };
}

function apiOrigin(ctx, flags) {
  const raw = String(flags.api ?? ctx.env.DESPIA_API_URL ?? DEFAULT_API).replace(/\/+$/, '').replace(/\/api\/v1$/, '');
  let u;
  try { u = new URL(raw); } catch { throw new CliError(`--api ${raw} is not a URL`); }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) || u.hostname.endsWith('.localhost');
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) throw new CliError('the API must be https (http only for a loopback host): a token is never sent in clear text');
  return u.origin;
}
const account = (origin) => new URL(origin).host.replace(/[^A-Za-z0-9.:-]/g, '');

function tokenOf(ctx, origin) {
  const t = ctx.env.DESPIA_TOKEN?.trim() || ctx.keyring?.get(account(origin)) || null;
  if (!t) throw new CliError('Not logged in. Run `despia login` (or set DESPIA_TOKEN) with an access token from Settings > Access tokens.', 3);
  return t;
}

/** The secret never goes to a log, an error text or the terminal. */
const scrub = (s, token) => (token ? String(s).split(token).join('dcp_***') : String(s)).replace(/\bdcp_[A-Za-z0-9_]{20,}/g, 'dcp_***');

async function readSecretFromTerminal(prompt, stderr) {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    let data = '';
    for await (const chunk of stdin) data += chunk;
    return data.trim();
  }
  stderr(prompt);
  return await new Promise((resolve) => {
    let s = '';
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    const on = (ch) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n' || c === '\u0004') { stdin.setRawMode(false); stdin.pause(); stdin.off('data', on); stderr('\n'); return resolve(s.trim()); }
        if (c === '\u0003') { stdin.setRawMode(false); process.exit(130); }
        if (c === '\u007f') s = s.slice(0, -1); else s += c;
      }
    };
    stdin.on('data', on);
  });
}

/** operationId -> { method, path } from the served OpenAPI document, fetched once per run. */
async function opIndex(ctx, origin) {
  if (ctx._ops?.origin === origin) return ctx._ops.map;
  const r = await ctx.fetch(`${origin}/api/v1/openapi.json`, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new CliError(`could not read the API description (${r.status})`, 4);
  const doc = await r.json();
  const map = new Map();
  for (const [path, item] of Object.entries(doc.paths ?? {})) {
    for (const [method, o] of Object.entries(item)) if (o?.operationId) map.set(o.operationId, { method: method.toUpperCase(), path, parameters: o.parameters ?? [] });
  }
  ctx._ops = { origin, map };
  return map;
}

function bodyOf(flags, cwd) {
  const b = flags.body;
  if (b === undefined) return null;
  const text = String(b).startsWith('@') ? readFileSync(resolve(cwd, String(b).slice(1)), 'utf8') : String(b);
  try { return JSON.parse(text); } catch { throw new CliError('--body is not JSON'); }
}
const coerce = (v) => (v === 'true' ? true : v === 'false' ? false : /^-?[0-9]+$/.test(String(v)) && String(v).length < 16 ? Number(v) : v);
const GLOBAL = new Set(['json', 'api', 'help', 'body', 'file', 'interval', 'out', 'kind', 'follow']);

/** One call of the public API: the thin wrapper every API command is. */
export async function callOp(ctx, flags, operationId, positional = [], extra = {}) {
  const origin = apiOrigin(ctx, flags);
  const token = tokenOf(ctx, origin);
  const op = (await opIndex(ctx, origin)).get(operationId);
  if (!op) throw new CliError(`the API at ${origin} has no operation ${operationId} (update despia-native, or the server is older)`, 4);
  const names = [...op.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  const pos = [...positional];
  const used = new Set();
  const path = op.path.replace(/\{(\w+)\}/g, (_m, n) => {
    const v = extra[n] ?? flags[n] ?? flags[n.replace(/_/g, '-')] ?? pos.shift();
    if (v === undefined || v === true) throw new CliError(`missing <${n}>`, 2);
    used.add(n); used.add(n.replace(/_/g, '-'));
    return encodeURIComponent(String(v));
  });
  if (pos.length) throw new CliError(`unexpected argument ${pos[0]} (this command takes ${names.map((n) => `<${n}>`).join(' ') || 'no positional arguments'})`, 2);
  const params = {};
  for (const [k, v] of Object.entries(flags)) if (!GLOBAL.has(k) && !used.has(k)) params[k.replace(/-/g, '_')] = Array.isArray(v) ? v.map(coerce) : coerce(v);
  const url = new URL(`${origin}/api/v1${path}`);
  const headers = { authorization: `Bearer ${token}`, accept: 'application/json', 'user-agent': 'despia-cli' };
  let body;
  const files = [].concat(flags.file ?? []);
  if (op.method === 'GET' || op.method === 'DELETE') {
    for (const [k, v] of Object.entries(params)) for (const one of [].concat(v)) url.searchParams.append(k, String(one));
  } else if (files.length) {
    const form = new FormData();
    for (const [k, v] of Object.entries({ ...params, ...(bodyOf(flags, ctx.cwd) ?? {}) })) form.append(k, typeof v === 'string' ? v : JSON.stringify(v));
    for (const f of files) {
      const m = /^([A-Za-z0-9_]+)=(.+)$/.exec(String(f));
      if (!m) throw new CliError('--file wants <field>=<path>', 2);
      form.append(m[1], new Blob([readFileSync(resolve(ctx.cwd, m[2]))]), basename(m[2]));
    }
    body = form;
  } else {
    const b = bodyOf(flags, ctx.cwd) ?? params;
    headers['content-type'] = 'application/json';
    body = JSON.stringify(b);
  }
  if (op.method !== 'GET') headers['idempotency-key'] = randomUUID();
  let r;
  try { r = await ctx.fetch(url, { method: op.method, headers, body }); } catch (e) { throw new CliError(`could not reach ${origin}: ${scrub(e.message, token)}`, 4); }
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (!r.ok) {
    const e = new CliError(scrub(`${r.status} ${data?.error?.code ?? data?.code ?? ''} ${data?.error?.message ?? data?.message ?? text}`.replace(/\s+/g, ' ').trim(), token), r.status === 401 || r.status === 403 ? 3 : 1);
    e.body = data; e.status = r.status;
    throw e;
  }
  return data;
}

function show(ctx, flags, data) {
  if (flags.json) return ctx.stdout(JSON.stringify(data ?? null, null, 2) + '\n');
  const rows = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : Array.isArray(data?.items) ? data.items : null;
  if (rows) {
    if (!rows.length) return ctx.stdout('(none)\n');
    for (const r of rows) ctx.stdout(typeof r === 'object' ? [r.id, r.name ?? r.title ?? r.key, r.status ?? r.state, r.platform ?? r.os].filter((v) => v !== undefined && v !== null).join('  ') + '\n' : `${r}\n`);
    if (data?.next_cursor) ctx.stdout(`(more: --cursor ${data.next_cursor})\n`);
    return;
  }
  if (data === null || data === undefined) return ctx.stdout('done\n');
  if (typeof data !== 'object') return ctx.stdout(`${data}\n`);
  for (const [k, v] of Object.entries(data)) ctx.stdout(`${k}: ${typeof v === 'object' && v !== null ? JSON.stringify(v) : v}\n`);
}

export async function run(argv, ctx = makeContext()) {
  const { words, flags } = parseArgs(argv);
  try {
    if (!words.length || words[0] === 'help' || (flags.help && !words.length)) { ctx.stdout(usage() + '\n'); return 0; }
    if (flags.help) { ctx.stdout(usage() + '\n'); return 0; }
    const api = { callOp, show, CliError, apiOrigin, account, TOKEN_RE };
    const fc = findFileCommand(words);
    const tc = findCommand(words);
    if (fc && (!tc || fc.cmd.words.length >= tc.name.split(' ').length)) {
      const code = await fc.cmd.run(ctx, flags, fc.rest, api);
      return typeof code === 'number' ? code : 0;
    }
    const cmd = tc;
    if (!cmd) throw new CliError(`unknown command: ${words.join(' ')} (despia help lists them)`, 2);
    const data = await callOp(ctx, flags, cmd.op, cmd.rest);
    if (cmd.op === 'startBuild' && flags.follow) {
      const ids = [].concat(data?.builds ?? data?.data ?? data ?? []).map((b) => b?.id ?? b?.build_id).filter(Boolean);
      show(ctx, flags, data);
      const { follow } = await import('./commands/builds.mjs');
      for (const id of ids) await follow(ctx, flags, id, api);
      return 0;
    }
    show(ctx, flags, data);
    return 0;
  } catch (e) {
    const code = e instanceof CliError ? (e.code ?? 1) : 1;
    const msg = scrub(e.message, ctx.env.DESPIA_TOKEN);
    if (flags.json) ctx.stdout(scrub(JSON.stringify({ error: { message: msg, status: e.status ?? null, body: e.body ?? null } }, null, 2), ctx.env.DESPIA_TOKEN) + '\n');
    else ctx.stderr(`despia: ${msg}\n`);
    return typeof code === 'number' ? code : 1;
  }
}
