One file per command group (the CLI's extension point). Each `*.mjs` here default-exports one command or an array of them:

```js
export default {
  words: ['instant-launch'],          // the words it owns; the longest match wins, also over commands.json
  section: 'Instant Launch',          // heading in `despia help`
  help: ['instant-launch generate --dir <build>  ...'],
  async run(ctx, flags, rest, api) {  // return an exit code, or nothing for 0
    // api = { callOp, show, CliError, apiOrigin, account, TOKEN_RE }
  },
};
```

A command that calls the public API does so only through `api.callOp(ctx, flags, '<operationId>', positional)`, and that operationId
must be listed in `commands.json` (the CLI4 drift gate in convert-public-api/tests/cli_commands_test.ts checks the table). Adding a
file is enough: `lib/cli.mjs` loads every `*.mjs` in this folder. Commands that are a plain call of one operation need no file: add the
`"<words>": "<operationId>"` line to `commands.json`.
