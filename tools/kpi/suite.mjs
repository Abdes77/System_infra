// Runs the contract tests of the given paths with Vitest's JSON reporter and summarises them.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { repoRoot } from './lib.mjs';

export function summarise(report) {
  return {
    total: report.numTotalTests,
    passed: report.numPassedTests,
    failed: report.numFailedTests,
  };
}

// Vitest exits non-zero when a test fails; the report file is what counts.
export function defaultRun(paths, outFile) {
  spawnSync('pnpm', ['test:contract', ...paths, '--reporter=json', `--outputFile=${outFile}`], {
    cwd: repoRoot,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
}

// `run` is a seam for the tests: it receives the paths and the report file to write.
export function runSuite(paths, { minCases = 0, run = defaultRun } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kpi-suite-'));
  const outFile = join(dir, 'report.json');
  try {
    run(paths, outFile);
    if (!existsSync(outFile)) {
      throw new Error(`runSuite: no test report for ${paths.join(' ') || 'all paths'}`);
    }
    const summary = summarise(JSON.parse(readFileSync(outFile, 'utf8')));
    if (summary.total < minCases) {
      throw new Error(`runSuite: ${summary.total} cases ran, at least ${minCases} required`);
    }
    return summary;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
