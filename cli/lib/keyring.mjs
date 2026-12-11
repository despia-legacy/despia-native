// Where `despia login` keeps the access token: the system keychain only (macOS Keychain, or the Secret Service on Linux through secret-tool).
// Never a file: with no keychain the CLI refuses to store and says to set DESPIA_TOKEN instead.
import { spawnSync } from 'node:child_process';

const SERVICE = 'despia-cli';
const run = (cmd, args, input) => spawnSync(cmd, args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
const has = (cmd) => run('/bin/sh', ['-c', `command -v ${cmd}`]).status === 0;

export function systemKeyring(platform = process.platform) {
  if (platform === 'darwin' && has('security')) {
    return {
      name: 'macOS Keychain',
      // Through `security -i` on stdin, so the token never appears in a process list. A token is base62 and `_` only (checked before), so the quotes hold.
      set: (account, secret) => { const r = run('security', ['-i'], `add-generic-password -U -s ${SERVICE} -a "${account}" -w "${secret}"\n`); if (r.status !== 0 || /error/i.test(r.stderr)) throw new Error('the Keychain refused the token'); },
      get: (account) => { const r = run('security', ['find-generic-password', '-s', SERVICE, '-a', account, '-w']); return r.status === 0 ? r.stdout.trim() || null : null; },
      del: (account) => run('security', ['delete-generic-password', '-s', SERVICE, '-a', account]).status === 0,
    };
  }
  if (platform === 'linux' && has('secret-tool')) {
    return {
      name: 'Secret Service',
      set: (account, secret) => { const r = run('secret-tool', ['store', '--label=Despia CLI', 'service', SERVICE, 'account', account], secret); if (r.status !== 0) throw new Error('the Secret Service refused the token'); },
      get: (account) => { const r = run('secret-tool', ['lookup', 'service', SERVICE, 'account', account]); return r.status === 0 ? r.stdout.trim() || null : null; },
      del: (account) => run('secret-tool', ['clear', 'service', SERVICE, 'account', account]).status === 0,
    };
  }
  return null;
}

/** For tests: held in memory, gone with the process. */
export function memoryKeyring() {
  const m = new Map();
  return { name: 'memory', set: (a, s) => { m.set(a, s); }, get: (a) => m.get(a) ?? null, del: (a) => m.delete(a), _map: m };
}
