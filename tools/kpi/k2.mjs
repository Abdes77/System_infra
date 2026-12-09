// K2: the permission matrix (docs/contracts/permissions.md §8; docs/design/part-03.md D18). Runs
// every case of the frozen matrix and of every `packages/permissions/test/matrix/*.test.ts` (the
// matrices later parts add beside the frozen one) through the record store on both storage
// settings and records the share of passing cases; the target is 100% of at least 500 cases.
// With `--gate` the command exits 1 when the target is missed; without it, it exits 0 once measured.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain, record, repoRoot, writeReading } from './lib.mjs';
import { defaultRun, runSuite } from './suite.mjs';

export const K2_SUITE = 'packages/permissions/test/contract/matrix.test.ts';
/** The folder of the matrices outside the frozen folder: every `*.test.ts` directly in it. */
export const K2_MATRIX_DIR = 'packages/permissions/test/matrix';
export const K2_MIN_CASES = 500;

// The suites one K2 run measures: the frozen matrix first, then the matrix folder in name order.
export function k2Suites(root = repoRoot) {
  const dir = join(root, K2_MATRIX_DIR);
  const files = existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.test.ts'))
        .map((e) => e.name)
        .sort()
    : [];
  return [K2_SUITE, ...files.map((name) => `${K2_MATRIX_DIR}/${name}`)];
}

// The reading of one run: the share of passing cases in percent, rounded to two decimals.
export function k2Reading({ total, passed, failed }) {
  const value = total > 0 ? Math.round((passed / total) * 10000) / 100 : 0;
  return {
    value,
    pass: total >= K2_MIN_CASES && passed === total,
    detail: `${passed} of ${total} matrix cases pass, ${failed} fail`,
  };
}

// The files of a Vitest JSON report that failed with no failed case: a file that did not load
// (an import or the building of its cases threw) or whose hooks failed. Such a file reports none
// of its cases, so without this a broken matrix file would leave a run of the others at 100%.
export function brokenFiles(report) {
  return (report?.testResults ?? []).filter(
    (file) =>
      file.status === 'failed' &&
      !(file.assertionResults ?? []).some((test) => test.status === 'failed'),
  ).length;
}

// One run over every suite of `k2Suites`; a failing case of any of them fails the reading, and
// so does a suite that failed without a case (counted as one failed case each).
export function measureK2({ run = defaultRun, root } = {}) {
  let broken = 0;
  const counted = (paths, outFile) => {
    run(paths, outFile);
    if (existsSync(outFile)) broken = brokenFiles(JSON.parse(readFileSync(outFile, 'utf8')));
  };
  const summary = runSuite(k2Suites(root), { minCases: K2_MIN_CASES, run: counted });
  return k2Reading({
    total: summary.total + broken,
    passed: summary.passed,
    failed: summary.failed + broken,
  });
}

if (isMain(import.meta.url)) {
  try {
    const { entry, exitCode } = record('K2', measureK2());
    console.log(`K2: ${entry.value}% (${entry.detail})`);
    process.exitCode = exitCode;
  } catch (e) {
    // No reading could be taken (no report, or too few cases): record that and fail.
    writeReading('K2', { value: null, pass: false, detail: String(e?.message ?? e) });
    console.error(`K2: not measured: ${e?.message ?? e}`);
    process.exit(1);
  }
}
