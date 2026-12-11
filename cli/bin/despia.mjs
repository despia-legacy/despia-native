#!/usr/bin/env node
// `npx despia`: the Despia CLI (lib/cli.mjs).
import { run } from '../lib/cli.mjs';

process.exitCode = await run(process.argv.slice(2));
