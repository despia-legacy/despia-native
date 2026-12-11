// login / logout / whoami (CLI1). The token is read hidden (or from stdin), checked with getMe, kept in the system keychain only, never printed.
// Command files: see lib/commands/README.md.
export default [
  {
    words: ['login'],
    section: 'Account',
    help: ['login                 Store an access token (read from stdin or typed hidden) in the system keychain'],
    async run(ctx, flags, _rest, api) {
      const origin = api.apiOrigin(ctx, flags);
      if (!ctx.keyring) throw new api.CliError('No system keychain here (macOS Keychain or secret-tool). The CLI never stores a token in a file: set DESPIA_TOKEN in your environment instead.', 2);
      const token = (await ctx.readSecret('Access token (input hidden): ', ctx.stderr)).trim();
      if (!api.TOKEN_RE.test(token)) throw new api.CliError('That is not a Despia access token (dcp_...). Create one in Settings > Access tokens.', 2);
      // Checked against the API before it is kept: a call with it alone (not the stored one, not DESPIA_TOKEN).
      const probe = { ...ctx, env: { ...ctx.env, DESPIA_TOKEN: token }, keyring: null };
      const profile = await api.callOp(probe, flags, 'getMe');
      ctx.keyring.set(api.account(origin), token);
      if (flags.json) ctx.stdout(JSON.stringify({ logged_in: true, api: origin, keychain: ctx.keyring.name, email: profile?.email ?? null }, null, 2) + '\n');
      else ctx.stdout(`Logged in to ${origin}${profile?.email ? ` as ${profile.email}` : ''}. Token kept in the ${ctx.keyring.name}.\n`);
    },
  },
  {
    words: ['logout'],
    section: 'Account',
    help: ['logout                Remove the stored token'],
    run(ctx, flags, _rest, api) {
      const gone = ctx.keyring ? ctx.keyring.del(api.account(api.apiOrigin(ctx, flags))) : false;
      ctx.stdout(flags.json ? JSON.stringify({ logged_out: gone }) + '\n' : gone ? 'Logged out.\n' : 'No stored token.\n');
    },
  },
  {
    words: ['whoami'],
    section: 'Account',
    help: ['whoami                The account the token belongs to'],
    async run(ctx, flags, _rest, api) { api.show(ctx, flags, await api.callOp(ctx, flags, 'getMe')); },
  },
];
