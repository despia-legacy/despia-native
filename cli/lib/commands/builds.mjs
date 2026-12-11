// builds follow / builds download (CLI3): built on getBuild and getBuildFiles. `builds start --follow` reuses follow().
// Command files: see lib/commands/README.md.
import { createWriteStream } from 'node:fs';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const FINISHED = new Set(['completed', 'failed', 'cancelled', 'canceled', 'done']);

export async function follow(ctx, flags, buildId, api) {
  if (!buildId) throw new api.CliError('missing <build_id>', 2);
  const every = Math.max(2, Number(flags.interval ?? 10)) * 1000;
  let last = '';
  for (;;) {
    const b = await api.callOp(ctx, { ...flags, json: undefined }, 'getBuild', [buildId]);
    const status = b?.status ?? b?.state;
    if (!flags.json && status !== last) ctx.stderr(`${b?.id ?? buildId}: ${status}${b?.message ? ` (${b.message})` : ''}\n`);
    last = status;
    if (FINISHED.has(status)) {
      if (flags.json) ctx.stdout(JSON.stringify(b, null, 2) + '\n');
      if (status === 'failed' || status === 'cancelled' || status === 'canceled') throw new api.CliError(`build ${buildId} ${status}`, 1);
      return b;
    }
    await ctx.sleep(every);
  }
}

async function download(ctx, flags, buildId, api) {
  if (!buildId) throw new api.CliError('missing <build_id>', 2);
  const { files = [] } = (await api.callOp(ctx, { ...flags, json: undefined }, 'getBuildFiles', [buildId])) ?? {};
  const want = flags.kind ? files.filter((f) => f.kind === flags.kind) : files.filter((f) => f.kind !== 'source');
  if (!want.length) throw new api.CliError(files.length ? `this build has no ${flags.kind} file` : 'this build has no files yet (it is not finished)', 1);
  const out = [];
  for (const f of want) {
    if (!/^https:\/\//.test(f.url)) throw new api.CliError('a build file address is not https; refused', 1);
    const name = `${buildId}-${f.kind}.${f.kind === 'source' ? 'zip' : f.kind}`;
    const dest = join(resolve(ctx.cwd, typeof flags.out === 'string' ? flags.out : '.'), name);
    const r = await ctx.fetch(f.url);   // a signed storage address: no token is sent to it
    if (!r.ok || !r.body) throw new api.CliError(`download of the ${f.kind} file failed (${r.status})`, 1);
    await pipeline(Readable.fromWeb(r.body), createWriteStream(dest));
    out.push({ kind: f.kind, path: dest });
    if (!flags.json) ctx.stdout(`${f.kind}: ${dest}\n`);
  }
  if (flags.json) ctx.stdout(JSON.stringify({ files: out }, null, 2) + '\n');
  return out;
}

export default [
  {
    words: ['builds', 'follow'],
    section: 'Builds',
    help: ['builds follow <build_id> [--interval 10]   Poll a build until it finishes (exit 1 when it fails)'],
    async run(ctx, flags, rest, api) { await follow(ctx, flags, rest[0], api); },
  },
  {
    words: ['builds', 'download'],
    section: 'Builds',
    help: ['builds download <build_id> [--kind apk|aab|ipa|source] [--out <dir>]   Save the build files'],
    async run(ctx, flags, rest, api) { await download(ctx, flags, rest[0], api); },
  },
];
