// CLI1: `npx despia` runs the Despia CLI shipped in this package (cli/, copied from despia-legacy/convert tools/despia-cli; cli/SOURCE names the commit).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

test('package.json: bin despia points at an executable node script that is published', () => {
  assert.deepEqual(pkg.bin, { despia: 'cli/bin/despia.mjs' });
  const bin = join(ROOT, pkg.bin.despia);
  assert.match(readFileSync(bin, 'utf8'), /^#!\/usr\/bin\/env node\n/);
  assert.ok(statSync(bin).mode & 0o111, 'the bin is executable');
  assert.ok(pkg.files.includes('cli'));
});

test('npm pack publishes the bin, the command table and every command file, and no CLI test', () => {
  const report = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: ROOT, encoding: 'utf8' }));
  const files = report[0].files.map((f) => f.path);
  for (const f of ['cli/bin/despia.mjs', 'cli/commands.json', 'cli/lib/cli.mjs', 'cli/lib/keyring.mjs', 'cli/SOURCE']) assert.ok(files.includes(f), f);
  for (const f of readdirSync(join(ROOT, 'cli/lib/commands')).filter((n) => n.endsWith('.mjs'))) assert.ok(files.includes(`cli/lib/commands/${f}`), f);
  assert.deepEqual(files.filter((f) => /^cli\/.*test/.test(f)), []);
});

test('the bin runs: help exits 0 without a token and names login, --json and the API commands; no call is made', () => {
  const r = spawnSync(process.execPath, [join(ROOT, pkg.bin.despia), '--help'], { encoding: 'utf8', env: { PATH: process.env.PATH, DESPIA_API_URL: 'https://127.0.0.1:9' } });
  assert.equal(r.status, 0, r.stderr);
  for (const s of ['Despia CLI', 'login', '--json', 'apps', 'builds follow', 'packages']) assert.ok(r.stdout.includes(s), s);
});

test('the bin refuses an API command without a token (exit 3) and never prints a token', () => {
  const r = spawnSync(process.execPath, [join(ROOT, pkg.bin.despia), 'apps', 'list', '--json'], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: '/nonexistent', DESPIA_API_URL: 'https://127.0.0.1:9' } });
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(JSON.parse(r.stdout).error.message, /Not logged in/);
});

test('cli/SOURCE names the convert commit the CLI was copied from', () => {
  assert.match(readFileSync(join(ROOT, 'cli/SOURCE'), 'utf8'), /^[0-9a-f]{40} despia-legacy\/convert tools\/despia-cli\n/);
});
