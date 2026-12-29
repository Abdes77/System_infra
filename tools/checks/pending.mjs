// Pending contract tests (tools/contract-pending.json).
//   node tools/checks/pending.mjs --none                 fail when the list is not empty
//   node tools/checks/pending.mjs --none-under <prefix>  fail when an entry starts with prefix
// Without a flag it prints the list. A first argument that is not an option is the root folder
// to read `tools/contract-pending.json` from (the check selftest passes a fixture folder); the
// selftest's `--no-build`, `--no-database` and `--dist=...` are accepted and mean nothing here.
// `pnpm check` runs it with `--none` (tools/checks/index.json).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finish } from './lib.mjs';

const args = process.argv.slice(2);
let root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let flag;
let prefix;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--none') flag = a;
  else if (a === '--none-under') {
    flag = a;
    prefix = args[++i];
    if (!prefix || prefix.startsWith('--')) {
      console.error('--none-under needs a path prefix');
      process.exit(1);
    }
  } else if (a === '--no-build' || a === '--no-database' || a.startsWith('--dist=')) {
    // options of the check selftest
  } else if (!a.startsWith('--') && i === 0) root = a;
  else {
    console.error(`unknown option ${a}`);
    process.exit(1);
  }
}

const file = join(root, 'tools', 'contract-pending.json');
const list = JSON.parse(readFileSync(file, 'utf8'));
if (!Array.isArray(list) || list.some((p) => typeof p !== 'string')) {
  finish('pending', ['tools/contract-pending.json must be a JSON array of paths'], '');
}

if (flag === undefined) {
  for (const p of list) console.log(p);
  process.exit(0);
}

const offending = flag === '--none' ? list : list.filter((p) => p.startsWith(prefix));
finish(
  'pending',
  offending.length > 0
    ? [`pending contract tests remain:\n${offending.map((p) => `    ${p}`).join('\n')}`]
    : [],
  flag === '--none' ? 'no pending contract tests' : `no pending contract tests under ${prefix}`,
);
