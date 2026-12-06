// node tools/e2e/run-existing.mjs <spec files>: runs `pnpm test:e2e` with those of the given
// files that exist; with none of them it says so and exits 0 (a fix step may run before the
// screens, and so the specs, exist).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../dev/lib.mjs';

const files = process.argv.slice(2).filter((f) => existsSync(join(root, f)));
if (files.length === 0) {
  console.log('e2e: none of the given spec files exists yet; nothing to run');
  process.exit(0);
}
const r = spawnSync('pnpm', ['test:e2e', ...files], { cwd: root, stdio: 'inherit' });
process.exit(r.status ?? 1);
