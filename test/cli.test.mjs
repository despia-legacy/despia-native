// CLI1-CLI3: the Despia CLI against a fake public API (no network). Run: node --test tools/despia-cli/tests/cli_test.mjs
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { commandTable, FILE_COMMANDS, findFileCommand, makeContext, parseArgs, run } from '../cli/lib/cli.mjs';
import { memoryKeyring } from '../cli/lib/keyring.mjs';
import { generationId, SCHEMA } from '../cli/lib/instant_launch.mjs';

const TOKEN = 'dcp_' + 'A1b2C3d4E5'.repeat(4) + 'xyz' + '_' + 'Q1w2E3';
const ORIGIN = 'https://convert.test';
const OPENAPI = { paths: {
  '/me': { get: { operationId: 'getMe' } },
  '/apps': { get: { operationId: 'listApps' } },
  '/apps/{app_id}': { get: { operationId: 'getApp' } },
  '/apps/{app_id}/builds': { get: { operationId: 'listBuilds' }, post: { operationId: 'startBuild' } },
  '/builds/{build_id}': { get: { operationId: 'getBuild' } },
  '/builds/{build_id}/files': { get: { operationId: 'getBuildFiles' } },
  '/apps/{app_id}/preview-links': { post: { operationId: 'createPreviewLink' } },
  '/apps/{app_id}/custom-packages': { get: { operationId: 'listCustomPackages' }, post: { operationId: 'createCustomPackage' } },
  '/apps/{app_id}/custom-packages/{package_id}/validate': { post: { operationId: 'validateCustomPackage' } },
  '/apps/{app_id}/custom-packages/{package_id}/publish': { post: { operationId: 'publishCustomPackage' } },
} };

/** A fake API: answers by route, records every request. */
function fakeApi(routes = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? 'GET';
    calls.push({ url: u, method, headers: init.headers ?? {}, body: init.body });
    if (u.pathname === '/api/v1/openapi.json') return Response.json(OPENAPI);
    const h = routes[`${method} ${u.pathname}`] ?? routes[u.href];
    if (!h) return Response.json({ error: { code: 'not_found', message: 'no route' } }, { status: 404 });
    return typeof h === 'function' ? h({ url: u, method, init, calls }) : Response.json(h);
  };
  return { fetch, calls };
}

function ctxWith({ routes, env = {}, keyring = memoryKeyring(), secret = TOKEN, cwd } = {}) {
  const out = []; const err = [];
  const api = fakeApi(routes);
  const ctx = makeContext({ DESPIA_API_URL: ORIGIN, ...env }, {
    stdout: (s) => out.push(s), stderr: (s) => err.push(s), fetch: api.fetch, keyring, readSecret: async () => secret, sleep: async () => {}, cwd: cwd ?? tmpdir(),
  });
  return { ctx, out, err, api, keyring, text: () => out.join(''), errText: () => err.join('') };
}

test('help lists the account, Instant Launch and API commands', async () => {
  const t = ctxWith();
  assert.equal(await run(['--help'], t.ctx), 0);
  for (const s of ['login', 'instant-launch generate', 'builds follow', 'builds download', '--json', 'apps ', 'packages ']) assert.ok(t.text().includes(s), s);
  assert.deepEqual(parseArgs(['apps', 'get', 'a1', '--json', '--limit=5', '--x', 'y']), { words: ['apps', 'get', 'a1'], flags: { json: true, limit: '5', x: 'y' } });
});

test('login checks the token with the API, keeps it in the keychain only, and never prints it', async () => {
  const t = ctxWith({ routes: { 'GET /api/v1/me': { id: 'u1', email: 'dev@example.com' } } });
  assert.equal(await run(['login'], t.ctx), 0);
  assert.equal(t.keyring._map.get('convert.test'), TOKEN);
  assert.equal(t.api.calls.at(-1).headers.authorization, `Bearer ${TOKEN}`);
  assert.ok(!t.text().includes(TOKEN) && !t.errText().includes(TOKEN));
  assert.match(t.text(), /Logged in to https:\/\/convert\.test as dev@example\.com/);
  // later calls use the stored token
  const t2 = ctxWith({ keyring: t.keyring, routes: { 'GET /api/v1/apps': { data: [{ id: 'a1', name: 'Shop' }] } } });
  assert.equal(await run(['apps', 'list'], t2.ctx), 0);
  assert.equal(t2.api.calls.at(-1).headers.authorization, `Bearer ${TOKEN}`);
  assert.equal(t2.text(), 'a1  Shop\n');
  assert.equal(await run(['logout'], t2.ctx), 0);
  assert.equal(t.keyring._map.size, 0);
});

test('login refuses a malformed token, a rejected token, a missing keychain and clear-text http', async () => {
  let t = ctxWith({ secret: 'hunter2' });
  assert.equal(await run(['login'], t.ctx), 2);
  t = ctxWith({ routes: { 'GET /api/v1/me': () => Response.json({ error: { code: 'unauthorized', message: 'bad token ' + TOKEN } }, { status: 401 }) } });
  assert.equal(await run(['login', '--json'], t.ctx), 3);
  assert.equal(t.keyring._map.size, 0);
  assert.ok(!t.text().includes(TOKEN), 'the token is scrubbed from an error');
  t = ctxWith({ keyring: null });
  assert.equal(await run(['login'], t.ctx), 2);
  assert.match(t.errText(), /never stores a token in a file/);
  t = ctxWith({ env: { DESPIA_API_URL: 'http://convert.example.com', DESPIA_TOKEN: TOKEN } });
  assert.equal(await run(['apps', 'list'], t.ctx), 1);
  assert.match(t.errText(), /must be https/);
  assert.equal(t.api.calls.length, 0);
});

test('not logged in: exit 3 and no call', async () => {
  const t = ctxWith();
  assert.equal(await run(['apps', 'list'], t.ctx), 3);
  assert.equal(t.api.calls.length, 0);
});

test('--json prints the API answer as it is; flags become the query of a GET', async () => {
  const body = { data: [{ id: 'a1', name: 'Shop' }], next_cursor: null };
  const t = ctxWith({ env: { DESPIA_TOKEN: TOKEN }, routes: { 'GET /api/v1/apps': body } });
  assert.equal(await run(['apps', 'list', '--json', '--limit', '5', '--archived', 'true'], t.ctx), 0);
  assert.deepEqual(JSON.parse(t.text()), body);
  const c = t.api.calls.at(-1);
  assert.equal(c.url.searchParams.get('limit'), '5');
  assert.equal(c.url.searchParams.get('archived'), 'true');
  assert.equal(c.headers['idempotency-key'], undefined);
});

test('builds start sends a JSON body with an idempotency key and --follow polls until the build is done', async () => {
  let polls = 0;
  const t = ctxWith({ env: { DESPIA_TOKEN: TOKEN }, routes: {
    'POST /api/v1/apps/a1/builds': { builds: [{ id: 'b1', status: 'starting' }] },
    'GET /api/v1/builds/b1': () => Response.json({ id: 'b1', status: ++polls < 3 ? 'building' : 'completed' }),
  } });
  assert.equal(await run(['builds', 'start', 'a1', '--platform', 'android', '--follow'], t.ctx), 0);
  const post = t.api.calls.find((c) => c.method === 'POST');
  assert.deepEqual(JSON.parse(post.body), { platform: 'android' });
  assert.match(post.headers['idempotency-key'], /^[0-9a-f-]{36}$/);
  assert.equal(polls, 3);
  assert.match(t.errText(), /b1: building[\s\S]*b1: completed/);
});

test('builds follow exits 1 on a failed build', async () => {
  const t = ctxWith({ env: { DESPIA_TOKEN: TOKEN }, routes: { 'GET /api/v1/builds/b2': { id: 'b2', status: 'failed', message: 'signing' } } });
  assert.equal(await run(['builds', 'follow', 'b2'], t.ctx), 1);
});

test('builds download saves the files from their signed addresses without sending the token there', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'despia-cli-'));
  try {
    const t = ctxWith({ cwd: dir, env: { DESPIA_TOKEN: TOKEN }, routes: {
      'GET /api/v1/builds/b1/files': { files: [{ kind: 'apk', url: 'https://files.test/b1.apk?sig=1' }, { kind: 'source', url: 'https://files.test/src.zip' }] },
      'https://files.test/b1.apk?sig=1': () => new Response('APKBYTES'),
    } });
    assert.equal(await run(['builds', 'download', 'b1'], t.ctx), 0);
    assert.equal(readFileSync(join(dir, 'b1-apk.apk'), 'utf8'), 'APKBYTES');
    assert.ok(!existsSync(join(dir, 'b1-source.zip')), 'source only with --kind source');
    const fileCall = t.api.calls.find((c) => c.url.host === 'files.test');
    assert.equal(fileCall.headers.authorization, undefined);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('preview links and custom packages are thin calls of their operations', async () => {
  const t = ctxWith({ env: { DESPIA_TOKEN: TOKEN }, routes: {
    'POST /api/v1/apps/a1/preview-links': { url: 'https://preview.test/x' },
    'POST /api/v1/apps/a1/custom-packages/p1/validate': { ok: true },
    'POST /api/v1/apps/a1/custom-packages/p1/publish': { status: 'published' },
  } });
  assert.equal(await run(['preview-links', 'create', 'a1'], t.ctx), 0);
  assert.equal(await run(['packages', 'validate', 'a1', 'p1'], t.ctx), 0);
  assert.equal(await run(['packages', 'publish', '--app-id', 'a1', '--package-id', 'p1', '--json'], t.ctx), 0);
  assert.deepEqual(t.api.calls.filter((c) => c.method === 'POST').map((c) => c.url.pathname),
    ['/api/v1/apps/a1/preview-links', '/api/v1/apps/a1/custom-packages/p1/validate', '/api/v1/apps/a1/custom-packages/p1/publish']);
  assert.match(t.text(), /"status": "published"/);
  assert.equal(await run(['packages', 'validate', 'a1'], t.ctx), 2, 'a missing path parameter');
});

test('an API error is reported with its code, without the token; --json gives it as JSON', async () => {
  const t = ctxWith({ env: { DESPIA_TOKEN: TOKEN }, routes: { 'GET /api/v1/apps/zz': () => Response.json({ error: { code: 'not_found', message: 'No app ' + TOKEN } }, { status: 404 }) } });
  assert.equal(await run(['apps', 'get', 'zz', '--json'], t.ctx), 1);
  const e = JSON.parse(t.text()).error;
  assert.equal(e.status, 404);
  assert.ok(!t.text().includes(TOKEN));
});

test('the command table: lower-case words, one operation each, unknown commands refused', async () => {
  const table = commandTable();
  for (const [c, op] of Object.entries(table)) { assert.match(c, /^[a-z0-9][a-z0-9-]*( [a-z0-9][a-z0-9-]*){0,3}$/); assert.match(op, /^[a-z][A-Za-z0-9]+$/); }
  for (const c of ['apps list', 'apps get', 'apps inspect', 'builds start', 'builds get', 'builds files', 'preview-links create', 'packages create', 'packages validate', 'packages publish']) assert.ok(table[c], c);
  assert.ok(!Object.values(table).includes('createToken') && !Object.values(table).includes('rotateToken'));
  const t = ctxWith({ env: { DESPIA_TOKEN: TOKEN } });
  assert.equal(await run(['frobnicate'], t.ctx), 2);
});

test('the command folder: one file per group, each command owns its words, help lists it, file commands win over the table', async () => {
  const names = FILE_COMMANDS.map((c) => c.name);
  for (const n of ['login', 'logout', 'whoami', 'builds follow', 'builds download', 'instant-launch']) assert.ok(names.includes(n), n);
  assert.equal(new Set(names).size, names.length, 'two files own the same words');
  for (const c of FILE_COMMANDS) { assert.ok(c.help?.length, `${c.name}: help`); assert.ok(!commandTable()[c.name], `${c.name}: also in commands.json`); }
  assert.equal(findFileCommand(['builds', 'follow', 'b1']).rest[0], 'b1');
  assert.equal(findFileCommand(['builds', 'get', 'b1']), null);
  const t = ctxWith();
  assert.equal(await run(['help'], t.ctx), 0);
  for (const c of FILE_COMMANDS) for (const h of c.help) assert.ok(t.text().includes(h), h);
});

test('apps inspect is getApp', async () => {
  const t = ctxWith({ env: { DESPIA_TOKEN: TOKEN }, routes: { 'GET /api/v1/apps/a1': { id: 'a1', name: 'Shop' } } });
  assert.equal(await run(['apps', 'inspect', 'a1', '--json'], t.ctx), 0);
  assert.deepEqual(JSON.parse(t.text()), { id: 'a1', name: 'Shop' });
});

test('instant-launch generate, revoke, min-version and rollback keep the schema and raise the version every time', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'despia-il-'));
  try {
    mkdirSync(join(dir, 'build/assets'), { recursive: true });
    writeFileSync(join(dir, 'build/index.html'), '<!doctype html><title>v1</title>');
    writeFileSync(join(dir, 'build/assets/app 1.js'), 'console.log(1)');
    writeFileSync(join(dir, 'build/.DS_Store'), 'x');
    const t = ctxWith({ cwd: dir });
    const il = async (...a) => { t.out.length = 0; assert.equal(await run(['instant-launch', ...a, '--dir', 'build', '--json'], t.ctx), 0, t.errText()); return JSON.parse(t.text()); };
    const read = () => JSON.parse(readFileSync(join(dir, 'build/.well-known/despia/instant-launch.json'), 'utf8'));
    const g1 = await il('generate');
    const m1 = read();
    assert.equal(m1.schema, SCHEMA);
    assert.equal(m1.version, 1);
    assert.equal(m1.mode, 'spa');
    assert.equal(m1.entry, '/index.html');
    assert.deepEqual(m1.files.map((f) => f.path), ['/assets/app%201.js', '/index.html']);
    assert.equal(g1.generation, generationId(m1));
    writeFileSync(join(dir, 'build/index.html'), '<!doctype html><title>v2</title>');
    const g2 = await il('generate');
    assert.equal(read().version, 2);
    const other = 'a'.repeat(64);   // not g1: rollback never restores a revoked build
    await il('revoke', other);
    assert.deepEqual(read().revoke, [other]);
    assert.equal(read().version, 3);
    await il('min-version', '2');
    assert.equal(read().min_version, 2);
    assert.equal(read().version, 4);
    const r = await il('rollback');
    const m5 = read();
    assert.equal(m5.version, 5);
    assert.deepEqual(m5.files, m1.files, 'the build before the current one');
    assert.ok(m5.revoke.includes(other) && m5.revoke.includes(generationId(JSON.parse(readFileSync(join(dir, 'build/.well-known/despia/instant-launch.d/v4.json'), 'utf8')))));
    assert.notEqual(r.generation, g2.generation);
    t.out.length = 0;
    assert.equal(await run(['instant-launch', 'revoke', 'nothex', '--dir', 'build'], t.ctx), 1);
    assert.equal(await run(['instant-launch', 'min-version', '99', '--dir', 'build'], t.ctx), 1, 'min_version above the version');
    assert.equal(await run(['instant-launch', 'generate', '--dir', 'build', '--version', '3'], t.ctx), 1, 'no downgrade');
    assert.equal(read().version, 5);
    t.out.length = 0;
    assert.equal(await run(['instant-launch', 'min-version', '1', '--dir', join(dir, 'build'), '--json'], t.ctx), 0, 'an absolute --dir');
    assert.equal(read().version, 6);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// CLI2: the ported device rules give exactly what the apps' shared corpus says (the Swift and Java validators run the same files).
test('instant-launch policy port: the shared corpus answers as on the device', async () => {
  const policy = await import('../cli/lib/instant_launch_policy.mjs');
  const contract = join(import.meta.dirname, 'fixtures', 'instant-launch');
  const lines = readFileSync(join(contract, 'cases.tsv'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
  assert.ok(lines.length >= 100);
  const failures = [];
  for (const line of lines) {
    const [name, expect, current, cap, hosts, pad] = line.split('\t');
    let bytes = readFileSync(join(contract, 'manifests', name + '.json'));
    if (pad !== '-') bytes = Buffer.concat([bytes, Buffer.alloc(Number(pad) - bytes.length, 0x20)]);
    const v = policy.check(bytes, { startHost: 'app.example.com', captureHosts: hosts === '-' ? [] : hosts.split(','),
      sizeCapBytes: (cap === '-' ? 40 : Number(cap)) * 1048576, currentVersion: current === '-' ? 0 : Number(current) });
    const got = v.error || 'ok:' + v.manifest.generation;
    if (got !== expect) failures.push(`${name}: expected ${expect}, got ${got}`);
  }
  assert.deepEqual(failures, []);
});

test('instant-launch: a wiped build folder keeps the version rising, every manifest passes the device rules, rollback skips revoked builds', async () => {
  const policy = await import('../cli/lib/instant_launch_policy.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'despia-il2-'));
  try {
    const t = ctxWith({ cwd: dir });
    const il = async (...a) => { t.out.length = 0; assert.equal(await run(['instant-launch', ...a, '--dir', 'build', '--json'], t.ctx), 0, t.errText()); return JSON.parse(t.text()); };
    const manifest = () => readFileSync(join(dir, 'build/.well-known/despia/instant-launch.json'));
    const deploy = (label) => {
      rmSync(join(dir, 'build'), { recursive: true, force: true });
      mkdirSync(join(dir, 'build/assets'), { recursive: true });
      writeFileSync(join(dir, 'build/index.html'), `<!doctype html><title>${label}</title>`);
      writeFileSync(join(dir, 'build/assets/a\\b.js'), 'x');   // a backslash: no URL path the app accepts
    };
    let previous = 0;
    const accepted = () => {
      const v = policy.check(manifest(), { startHost: 'app.example.com', captureHosts: [], sizeCapBytes: 40 * 1048576, currentVersion: previous });
      assert.equal(v.error, null);
      previous = v.manifest.version;
      return v.manifest;
    };
    deploy('one');
    const g1 = await il('generate');
    assert.ok(g1.warnings.some((w) => w.includes('cannot address')));
    assert.equal(accepted().version, 1);
    deploy('two');
    await il('generate');
    assert.equal(accepted().version, 2, 'the store keeps the count after the folder was wiped');
    deploy('three');
    const g3 = await il('generate');
    assert.equal(accepted().version, 3);
    await il('revoke', g1.generation);
    assert.equal(accepted().version, 4);
    const r = await il('rollback');
    const m = accepted();
    assert.equal(m.version, 5);
    assert.ok(m.files.some((f) => f.path === '/index.html'));
    assert.ok(m.revoke.includes(g1.generation));
    assert.notEqual(r.generation, g3.generation);
    // The restored build is two (version 2), not the revoked one.
    const two = JSON.parse(readFileSync(join(dir, '.despia/instant-launch/v2.json'), 'utf8'));
    const restored = JSON.parse(manifest());
    assert.deepEqual(restored.files, two.files);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
