// Pending contract tests (tools/contract-pending.json).
//   node tools/checks/pending.mjs --none                 fail when the list is not empty
//   node tools/checks/pending.mjs --none-under <prefix>  fail when an entry starts with prefix
// Without a flag it prints the list.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'contract-pending.json');
const list = JSON.parse(readFileSync(file, 'utf8'));
if (!Array.isArray(list) || list.some((p) => typeof p !== 'string')) {
  console.error('tools/contract-pending.json must be a JSON array of paths');
  process.exit(1);
}

const [flag, prefix] = process.argv.slice(2);
let offending = [];
if (flag === '--none') {
  offending = list;
} else if (flag === '--none-under') {
  if (!prefix) {
    console.error('--none-under needs a path prefix');
    process.exit(1);
  }
  offending = list.filter((p) => p.startsWith(prefix));
} else if (flag !== undefined) {
  console.error(`unknown option ${flag}`);
  process.exit(1);
} else {
  for (const p of list) console.log(p);
  process.exit(0);
}

if (offending.length > 0) {
  console.error(`pending contract tests remain:\n${offending.map((p) => `  ${p}`).join('\n')}`);
  process.exit(1);
}
console.log('no pending contract tests');
