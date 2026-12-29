// One part of the browser suite, for one of the machines of GitHub (job `browser` of
// .github/workflows/ci.yml):
//   node tools/e2e/shard.mjs <n>/<count> [--list]
// It runs `pnpm test:e2e` with the files of part n; `--list` only names their tests, and starts no
// server and touches no database. The suite's own `--shard` cuts the sorted files into parts of
// equal numbers of tests, and long files are neighbours: such parts would take 9, 16 and 11 minutes.
// Here the files are sorted by a hash of their path, as Vitest does for `pnpm verify`, and cut into
// parts of equal numbers of files. No list is kept, so a new file is always in one part;
// tools/test/e2e-shards.test.ts proves that the parts are the whole suite.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IGNORE } from '../checks/e2e-gate.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));

/** The spec files `pnpm test:e2e` runs, from the root of the repository. */
export function specFiles() {
  return readdirSync(join(root, 'e2e'), { recursive: true })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.spec.ts') && !IGNORE.some((g) => matchesGlob(file, g)))
    .map((file) => `e2e/${file}`)
    .sort();
}

/** Part `n` of `count` of the files: every file is in exactly one. */
export function partOf(files, n, count) {
  const hash = (file) => createHash('sha1').update(file).digest('hex');
  const mixed = files.map((file) => [hash(file), file]).sort(([a], [b]) => (a < b ? -1 : 1));
  const cut = (i) => Math.floor((i * files.length) / count);
  return mixed
    .slice(cut(n - 1), cut(n))
    .map(([, file]) => file)
    .sort();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [shard = '', ...more] = process.argv.slice(2);
  const [, n, count] = (/^([1-9]\d?)\/([1-9]\d?)$/.exec(shard) ?? []).map(Number);
  const files = n <= count ? partOf(specFiles(), n, count) : [];
  if (files.length === 0 || more.some((a) => a !== '--list')) {
    console.error(
      'usage: node tools/e2e/shard.mjs <n>/<count> [--list], with a file for each part',
    );
    process.exit(2);
  }
  // Without this playwright.config.ts rebuilds the database as it loads.
  const env = more.length > 0 ? { ...process.env, E2E_RESET_DONE: '1' } : process.env;
  const run = spawnSync('pnpm', ['test:e2e', ...files, ...more], {
    cwd: root,
    env,
    stdio: 'inherit',
  });
  if (run.error) console.error(run.error);
  process.exit(run.status ?? 1);
}
