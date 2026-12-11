'use strict';

// despia instant-launch (Convert row CLI2): generate, revoke, min-version and rollback write manifests the device accepts.
// 1. The ported device rules (cli/instant-launch-policy.js) give exactly what the apps' shared corpus says
//    (fixtures/instant-launch/, copied from convert ios/packages/core/instant_launch/tests/contract/; SOURCE names the commit).
// 2. Every manifest the commands write passes those rules, as an update over the version before it (no downgrade).
// With INSTANT_LAUNCH_EXPORT=<folder>, the written manifests are also saved there as a corpus (manifests/ and cases.tsv)
// that the apps' own validators (Swift run_ios.sh, Java run_android.sh harness) run unchanged.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const policy = require('../cli/instant-launch-policy');
const il = require('../cli/instant-launch');

const CORPUS = path.join(__dirname, 'fixtures', 'instant-launch');
const EXPORT = process.env.INSTANT_LAUNCH_EXPORT;
const exported = [];

function rulesFor(current, cap, hosts) {
  return {
    startHost: 'app.example.com',
    captureHosts: hosts === '-' ? [] : hosts.split(','),
    sizeCapBytes: (cap === '-' ? 40 : Number(cap)) * 1048576,
    currentVersion: current === '-' ? 0 : Number(current),
  };
}

test('instant-launch policy: the port gives exactly what the apps\' shared corpus says', () => {
  const lines = fs.readFileSync(path.join(CORPUS, 'cases.tsv'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
  assert.ok(lines.length >= 100, 'the corpus is there');
  const failures = [];
  for (const line of lines) {
    const [name, expect, current, cap, hosts, pad] = line.split('\t');
    let bytes = fs.readFileSync(path.join(CORPUS, 'manifests', name + '.json'));
    if (pad !== '-') bytes = Buffer.concat([bytes, Buffer.alloc(Number(pad) - bytes.length, 0x20)]);
    const v = policy.check(bytes, rulesFor(current, cap, hosts));
    const got = v.error || 'ok:' + v.manifest.generation;
    if (got !== expect) failures.push(`${name}: expected ${expect}, got ${got}`);
  }
  assert.deepStrictEqual(failures, []);
});

// A build folder like a Vite one, with everything the generator has to leave out.
function makeBuild(root, variant) {
  const put = (rel, data) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), data); };
  put('index.html', `<!doctype html><title>t</title><script type=module src=/assets/app-${variant}.js></script>`);
  put(`assets/app-${variant}.js`, `console.log(${JSON.stringify(variant)})`);
  put(`assets/app-${variant}.js.map`, '{}');
  put('assets/app.css', 'body{margin:0}');
  put('fonts/a b.woff2', Buffer.from([1, 2, 3]));
  put('img/ü.png', Buffer.from([0x89, 0x50]));
  put('big.mp4', Buffer.alloc(policy.MAX_MEDIA_BYTES + 1));
  put('notes.unknownext', 'x');
  put('.well-known/despia/other.json', '{}');
}

function run(argv) {
  let out = '';
  let err = '';
  const code = il.command(argv, { stdout: { write: (s) => { out += s; } }, stderr: { write: (s) => { err += s; } }, now: new Date('2026-12-10T08:00:00.123Z') });
  return { code, out, err, json: argv.includes('--json') ? JSON.parse(out.trim().split('\n').pop()) : null };
}

// Read back what was written and check it as the device does when it updates from `previous`.
function deviceAccepts(file, previous, label) {
  const bytes = fs.readFileSync(file);
  const v = policy.check(bytes, { startHost: 'app.example.com', captureHosts: [], sizeCapBytes: 40 * 1048576, currentVersion: previous });
  assert.equal(v.error, null, label + ': ' + v.error);
  if (EXPORT) exported.push({ name: 'cli2-' + label, bytes, expect: 'ok:' + v.manifest.generation, current: previous ? String(previous) : '-' });
  return v.manifest;
}

test('instant-launch: generate, revoke, min-version and rollback each publish a manifest the device takes', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'il-cli-'));
  const build = path.join(tmp, 'dist');
  const history = path.join(tmp, 'history');
  const out = path.join(build, il.WELL_KNOWN);
  try {
    makeBuild(build, 'a1');
    let r = run(['generate', build, '--history', history, '--json', '--preconnect', 'https://api.example.com', '--critical', '/assets/app.css']);
    assert.equal(r.code, 0, r.out + r.err);
    const v1 = deviceAccepts(out, 0, 'generate-1');
    assert.equal(v1.version, 1);
    assert.equal(v1.mode, 'spa');
    assert.equal(v1.entry, '/index.html');
    assert.equal(r.json.generation, v1.generation);
    assert.deepStrictEqual(v1.files.map((f) => f.path),
      ['/assets/app-a1.js', '/assets/app.css', '/fonts/a%20b.woff2', '/img/%C3%BC.png', '/index.html']);
    const js = v1.files.find((f) => f.path === '/assets/app-a1.js');
    const bytes = fs.readFileSync(path.join(build, 'assets', 'app-a1.js'));
    assert.equal(js.sha256, crypto.createHash('sha256').update(bytes).digest('hex'));
    assert.equal(js.size, bytes.length);
    assert.equal(js.content_type, 'text/javascript');
    assert.deepStrictEqual(r.json.skipped.map((s) => s.reason).sort(), ['media over 2 MB', 'unknown type']);
    assert.ok(fs.existsSync(path.join(history, '1.json')));
    assert.equal(JSON.parse(fs.readFileSync(out)).generated_at, '2026-12-10T08:00:00Z');

    // A new deploy: other files, version 2.
    fs.rmSync(build, { recursive: true });
    makeBuild(build, 'b2');
    r = run(['generate', build, '--history', history, '--json']);
    assert.equal(r.code, 0, r.out + r.err);
    const v2 = deviceAccepts(out, 1, 'generate-2');
    assert.equal(v2.version, 2);

    // Revoke version 1's generation.
    r = run(['revoke', v1.generation.toUpperCase(), '--dir', build, '--history', history, '--json']);
    assert.equal(r.code, 0, r.out + r.err);
    const v3 = deviceAccepts(out, 2, 'revoke');
    assert.equal(v3.version, 3);
    assert.deepStrictEqual(v3.revoke, [v1.generation]);
    assert.deepStrictEqual(v3.files, v2.files);

    // min-version 3.
    r = run(['min-version', '3', '--dir', build, '--history', history, '--json']);
    assert.equal(r.code, 0, r.out + r.err);
    const v4 = deviceAccepts(out, 3, 'min-version');
    assert.equal(v4.version, 4);
    assert.equal(v4.minVersion, 3);
    assert.deepStrictEqual(v4.revoke, [v1.generation], 'the kill switch is carried');

    // Rollback: version 1 is revoked, so nothing earlier with other files is left.
    r = run(['rollback', '--dir', build, '--history', history, '--json']);
    assert.equal(r.code, 1);
    assert.equal(r.json.error, 'no_manifest');

    // Deploy c3, then roll back to b2's files (the newest earlier, unrevoked, other files).
    fs.rmSync(build, { recursive: true });
    makeBuild(build, 'c3');
    r = run(['generate', build, '--history', history, '--json']);
    assert.equal(r.code, 0, r.out + r.err);
    const v5 = deviceAccepts(out, 4, 'generate-5');
    assert.equal(v5.minVersion, 3);
    // The build folder still holds c3: rollback with --dir refuses until b2 is deployed again.
    r = run(['rollback', '--dir', build, '--history', history, '--json']);
    assert.equal(r.code, 1);
    assert.equal(r.json.error, 'mismatch');
    fs.rmSync(build, { recursive: true });
    makeBuild(build, 'b2');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.copyFileSync(path.join(history, '5.json'), out);
    r = run(['rollback', '--dir', build, '--history', history, '--json']);
    assert.equal(r.code, 0, r.out + r.err);
    const v6 = deviceAccepts(out, 5, 'rollback');
    assert.equal(v6.version, 6);
    assert.equal(r.json.rolledBackTo, 4, 'the newest earlier version with b2\'s files');
    assert.deepStrictEqual(v6.files, v2.files);
    assert.deepStrictEqual(v6.revoke, [v1.generation, v5.generation], 'the bad version is revoked');
    assert.equal(v6.minVersion, 3);
    assert.notEqual(v6.generation, v2.generation);

    // --keep-current and --to.
    r = run(['rollback', '--to', '5', '--keep-current', '--history', history, '--out', out, '--json']);
    assert.equal(r.code, 0, r.out + r.err);
    const v7 = deviceAccepts(out, 6, 'rollback-to');
    assert.deepStrictEqual(v7.files, v5.files);
    assert.deepStrictEqual(v7.revoke, v6.revoke);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('instant-launch: what a device would refuse is never written', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'il-cli-'));
  const build = path.join(tmp, 'dist');
  const history = path.join(tmp, 'history');
  const out = path.join(build, il.WELL_KNOWN);
  try {
    makeBuild(build, 'a1');
    assert.equal(run(['revoke', 'a'.repeat(64), '--dir', build, '--history', history, '--json']).json.error, 'no_manifest');
    assert.equal(run(['generate', build, '--history', history, '--json', '--version', '5']).code, 0);
    // Not above the highest published version.
    assert.equal(run(['generate', build, '--history', history, '--json', '--version', '5']).json.error, 'downgrade');
    // Removing the published file does not reset the counter: the history still knows 5.
    fs.rmSync(out);
    const again = run(['generate', build, '--history', history, '--json']);
    assert.equal(again.json.version, 6);
    assert.equal(run(['revoke', 'xyz', '--dir', build, '--history', history, '--json']).json.error, 'bad_hash');
    assert.equal(run(['min-version', '99', '--dir', build, '--history', history, '--json']).json.error, 'bad_min_version');
    assert.equal(run(['generate', build, '--history', history, '--json', '--size-cap-mb', '0']).code, 1);
    assert.equal(run(['generate', build, '--history', history, '--json', '--preconnect', 'http://api.example.com']).json.error, 'bad_host');
    assert.equal(run(['generate', build, '--history', history, '--json', '--critical', '/missing.js']).json.error, 'bad_critical');
    assert.equal(run(['generate', build, '--history', history, '--json', '--entry', '/assets/app.css']).json.error, 'bad_entry');
    fs.rmSync(path.join(build, 'index.html'));
    assert.equal(run(['generate', build, '--history', history, '--json']).json.error, 'bad_entry');
    const assets = run(['generate', build, '--history', history, '--json', '--mode', 'assets']);
    assert.equal(assets.code, 0, assets.out);
    deviceAccepts(out, 6, 'assets-mode');
    // Nothing changed on disk by the refusals: the file is the assets-mode one, version 7.
    assert.equal(JSON.parse(fs.readFileSync(out)).version, 7);
    // --dry-run writes nothing.
    const dry = run(['generate', build, '--history', history, '--mode', 'assets', '--dry-run']);
    assert.equal(dry.code, 0);
    assert.match(dry.out, /"version": 8/);
    assert.equal(JSON.parse(fs.readFileSync(out)).version, 7);
    assert.ok(!fs.existsSync(path.join(history, '8.json')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('instant-launch: help, usage errors and exit codes', () => {
  assert.equal(run(['--help']).code, 0);
  assert.match(run(['--help']).out, /generate <build folder>/);
  assert.equal(run([]).code, 2);
  assert.equal(run(['frobnicate']).code, 1);
  assert.equal(run(['generate', '--version']).code, 2);
  assert.equal(run(['generate', '--nope']).code, 2);
  assert.equal(run(['min-version', 'x']).code, 1);
});

test('instant-launch: a manifest over the device limit of 1 MiB is refused, not written', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'il-cli-'));
  try {
    const build = path.join(tmp, 'dist');
    fs.mkdirSync(build);
    fs.writeFileSync(path.join(build, 'index.html'), '<!doctype html>');
    // 6000 files of ~200 bytes of manifest each is over 1 MiB.
    for (let i = 0; i < 6000; i++) fs.writeFileSync(path.join(build, `f${String(i).padStart(5, '0')}-${'x'.repeat(60)}.js`), String(i));
    const r = run(['generate', build, '--history', path.join(tmp, 'h'), '--json']);
    assert.equal(r.json.error, 'manifest_too_large');
    assert.ok(!fs.existsSync(path.join(build, il.WELL_KNOWN)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test.after(() => {
  if (!EXPORT) return;
  fs.mkdirSync(path.join(EXPORT, 'manifests'), { recursive: true });
  const lines = ['# case\texpect\tcurrent_version\tsize_cap_mb\tcapture_hosts\tpad_to_bytes   (written by despia instant-launch, test/instant-launch.test.js)'];
  for (const e of exported) {
    fs.writeFileSync(path.join(EXPORT, 'manifests', e.name + '.json'), e.bytes);
    lines.push([e.name, e.expect, e.current, '-', '-', '-'].join('\t'));
  }
  fs.writeFileSync(path.join(EXPORT, 'cases.tsv'), lines.join('\n') + '\n');
});
