// K2: the permission matrix (docs/contracts/permissions.md §8). Runs every case of the matrix
// With `--gate` the command exits 1 when the target is missed; without it, it exits 0 once measured.
// through the record store on both storage settings and records the share of passing cases; the
// target is 100% of at least 500 cases.
import { isMain, record, writeReading } from './lib.mjs';
import { runSuite } from './suite.mjs';

export const K2_SUITE = 'packages/permissions/test/contract/matrix.test.ts';
export const K2_MIN_CASES = 500;

// The reading of one run: the share of passing cases in percent, rounded to two decimals.
export function k2Reading({ total, passed, failed }) {
  const value = total > 0 ? Math.round((passed / total) * 10000) / 100 : 0;
  return {
    value,
    pass: total >= K2_MIN_CASES && passed === total,
    detail: `${passed} of ${total} matrix cases pass, ${failed} fail`,
  };
}

export function measureK2({ run } = {}) {
  const summary = runSuite([K2_SUITE], { minCases: K2_MIN_CASES, ...(run ? { run } : {}) });
  return k2Reading(summary);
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
