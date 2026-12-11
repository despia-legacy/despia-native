// instant-launch generate / revoke / min-version / rollback (CLI2): /.well-known/despia/instant-launch.json from a build folder.
// Command files: see lib/commands/README.md.
import { resolve } from 'node:path';
import * as il from '../instant_launch.mjs';

export default {
  words: ['instant-launch'],
  section: 'Instant Launch (/.well-known/despia/instant-launch.json)',
  help: [
    'instant-launch generate --dir <build> [--entry /index.html] [--mode spa|assets] [--version N] [--size-cap-mb 40] [--store .despia/instant-launch]',
    'instant-launch revoke <generation id> [--dir <build> | --manifest <file>]',
    'instant-launch min-version <N> [--dir <build> | --manifest <file>]',
    'instant-launch rollback [--dir <build> | --manifest <file>] [--no-revoke]',
  ],
  run(ctx, flags, rest, api) {
    const opts = { ...flags, dir: flags.dir === undefined ? undefined : resolve(ctx.cwd, String(flags.dir)), manifest: flags.manifest === undefined ? undefined : resolve(ctx.cwd, String(flags.manifest)) };
    if (opts.dir === undefined && opts.manifest === undefined) opts.dir = ctx.cwd;
    // Published versions also live outside the build, so a wiped build folder never restarts the version.
    opts.store = flags.store === undefined ? resolve(ctx.cwd, '.despia', 'instant-launch') : resolve(ctx.cwd, String(flags.store));
    const [sub, arg] = rest;
    let res;
    try {
      if (sub === 'generate') res = il.generate(opts);
      else if (sub === 'revoke') res = il.revoke(opts, arg);
      else if (sub === 'min-version') res = il.minVersion(opts, arg);
      else if (sub === 'rollback') res = il.rollback(opts);
      else throw new api.CliError('instant-launch: generate, revoke <id>, min-version <n> or rollback', 2);
    } catch (e) {
      if (e instanceof il.IlError) throw new api.CliError(e.message, e.code ?? 1);
      throw e;
    }
    const { manifest: _m, ...summary } = res;
    if (flags.json) ctx.stdout(JSON.stringify(summary, null, 2) + '\n');
    else {
      for (const w of res.warnings ?? []) ctx.stderr(`warning: ${w}\n`);
      ctx.stdout(`${res.path}: version ${res.version}, ${res.files} files, generation ${res.generation}\n`);
    }
  },
};
