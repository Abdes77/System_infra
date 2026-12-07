// pnpm test:live <name>: runs packages/**/test/live/<name>.live.test.ts with the live variables
// of the environment. Without a name it lists what exists.
import { spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';

const name = process.argv[2];
const files = globSync('packages/*/test/live/*.live.test.ts');
if (!name || !/^[\w-]+$/.test(name)) {
  console.error(`usage: pnpm test:live <name>; available: ${files.join(', ') || 'none'}`);
  process.exit(2);
}
const matches = files.filter((f) => f.endsWith(`/${name}.live.test.ts`));
if (matches.length === 0) {
  console.error(`test:live: no packages/**/test/live/${name}.live.test.ts`);
  process.exit(2);
}
const run = spawnSync('pnpm', ['exec', 'vitest', 'run', ...matches], {
  stdio: 'inherit',
  env: { ...process.env, ERP_LIVE: '1' },
});
process.exit(run.status ?? 1);
