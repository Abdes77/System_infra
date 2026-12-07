// pnpm check: runs every script named in tools/checks/index.json and fails when one fails. An
// entry is the name of a script, optionally followed by its arguments (`pending --none`).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const names = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
const failed = [];
for (const entry of names) {
  const [name, ...args] = entry.split(/\s+/);
  const r = spawnSync('node', [join(dir, `${name}.mjs`), ...args], { stdio: 'inherit' });
  if (r.status !== 0) failed.push(name);
}
if (failed.length > 0) {
  console.error(`check failed: ${failed.join(', ')}`);
  process.exit(1);
}
console.log(`check ok: ${names.map((n) => n.split(/\s+/)[0]).join(', ')}`);
