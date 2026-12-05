// pnpm test:collect <paths>: loads the given test files without running any test. Fails when a
// file cannot be loaded, holds no test, or matches nothing. Pending contract tests are included.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const paths = process.argv.slice(2);
if (paths.length === 0) {
  console.error('usage: pnpm test:collect <paths>');
  process.exit(1);
}

// A name filter nothing matches: every file is imported and collected, no test body runs.
const r = spawnSync('pnpm', ['exec', 'vitest', 'run', '-t', '^$no-test-has-this-name^', ...paths], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, ERP_CONTRACT: '1' },
});
process.exit(r.status ?? 1);
