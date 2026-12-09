#!/usr/bin/env node
'use strict';

// despia.d.ts is generated in the convert monorepo (ios/scripts/firstparty/fp_bridge.py, dts_text) from the package manifests,
// with every package loaded. This script copies that output here, like catalog/ui-components.json; nothing in it is hand-edited.
//
//   node scripts/sync-despia-types.js <convert checkout>           write despia.d.ts and catalog/DESPIA-TYPES-SOURCE
//   node scripts/sync-despia-types.js --check <convert checkout>   exit 1 when despia.d.ts is not what that checkout generates
//
// Needs python3 and the checkout; `npm test` does not (test/despia-types.test.js checks the copy and its record).

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'despia.d.ts');
const RECORD = path.join(ROOT, 'catalog', 'DESPIA-TYPES-SOURCE');

const GENERATE = [
  'import sys, os',
  'sys.dont_write_bytecode = True',
  'ws = os.path.join(os.path.abspath(sys.argv[1]), "ios")',
  'sys.path.insert(0, os.path.join(ws, "scripts", "firstparty"))',
  'import fp_apply, fp_bridge',
  'f = fp_apply.load_effects(os.path.join(ws, "firstparty"), set(), None, ws=ws, platform="ios")',
  'sys.stdout.write(fp_bridge.dts_text(f))'
].join('\n');

function generate(checkout) {
  return execFileSync('python3', ['-I', '-c', GENERATE, checkout], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function head(checkout) {
  return execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const check = args[0] === '--check';
  const checkout = check ? args[1] : args[0];
  if (!checkout) {
    console.error('usage: node scripts/sync-despia-types.js [--check] <convert checkout>');
    process.exit(2);
  }
  const text = generate(checkout);
  if (check) {
    const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (current !== text) {
      console.error('despia.d.ts is not what ' + checkout + ' generates: run `node scripts/sync-despia-types.js ' + checkout + '`');
      process.exit(1);
    }
    console.log('despia.d.ts matches ' + checkout);
  } else {
    fs.writeFileSync(OUT, text);
    fs.writeFileSync(RECORD, head(checkout) + '\n');
    console.log('wrote despia.d.ts from convert ' + head(checkout));
  }
}

module.exports = { generate };
