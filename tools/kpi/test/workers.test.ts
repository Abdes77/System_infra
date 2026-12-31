// The rule for the workers of K1 and K2 (workers.ts), that both configurations take it, and that
// K2's configuration takes exactly the files K2 measures.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { workersFor } from '../../../vitest.config.ts';
import k1 from '../k1.vitest.config.ts';
import { K2_CONFIG, k2Suites } from '../k2.mjs';
import k2 from '../k2.vitest.config.ts';
import { repoRoot } from '../lib.mjs';
import { kpiWorkersFor } from '../workers.ts';

it('gives one worker more than the CPUs from four on, and the rule of `pnpm test` below', () => {
  expect([1, 2, 3].map(kpiWorkersFor)).toEqual([1, 2, 3].map((cpus) => workersFor(cpus)));
  expect([4, 8, 16].map(kpiWorkersFor)).toEqual([5, 9, 17]);
});

it('is the number of both configurations', () => {
  const workers = kpiWorkersFor(availableParallelism());
  expect([k1.test?.maxWorkers, k2.test?.maxWorkers]).toEqual([workers, workers]);
});

it('K2 takes exactly the files it measures', () => {
  const dir = mkdtempSync(join(tmpdir(), 'k2-files-'));
  const out = join(dir, 'files.json');
  try {
    const args = ['exec', 'vitest', 'list', `--config=${K2_CONFIG}`, '--filesOnly'];
    const run = spawnSync('pnpm', [...args, `--json=${out}`], {
      cwd: repoRoot,
      env: { ...process.env, ERP_CONTRACT: '1' },
      encoding: 'utf8',
    });
    expect(run.status, run.stderr).toBe(0);
    const files = JSON.parse(readFileSync(out, 'utf8')) as { file: string }[];
    const names = files.map((f) => f.file.slice(repoRoot.length + 1)).sort();
    expect(names).toEqual(k2Suites().sort());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 120_000);
