// K7: the configuration fixtures (docs/contracts/configuration.md §11.5, R39). Runs
// `fixtures.test.ts`, whose cases open every fixture of every published format, beside
// `convert.test.ts`, whose cases move every conversion fixture of `packages/config/fixtures/
// convert` between the storages and turn its overrides into patches (docs/design/part-04.md 9,
// "Conversion rehearsal", KF9b), and records the share of cases that pass; the target is 100%
// of both, and at least the eight documents of format 1 plus the folder check must be there.
// With `--gate` the command exits 1 when the target is missed; without it, it exits 0 once measured.
import { isMain, record, writeReading } from './lib.mjs';
import { runSuite } from './suite.mjs';

export const K7_SUITE = 'packages/config/test/contract/fixtures.test.ts';
export const K7_CONVERT_SUITE = 'packages/config/test/server/convert.test.ts';
export const K7_SUITES = [K7_SUITE, K7_CONVERT_SUITE];
// The folder check, the content check and one case per fixture (at least eight in v1).
export const K7_MIN_CASES = 10;

// The reading of one run: the share of passing cases in percent, rounded to two decimals.
export function k7Reading({ total, passed, failed }) {
  const value = total > 0 ? Math.round((passed / total) * 10000) / 100 : 0;
  return {
    value,
    pass: total >= K7_MIN_CASES && passed === total,
    detail: `${passed} of ${total} fixture cases open, ${failed} fail`,
  };
}

export function measureK7({ run } = {}) {
  const summary = runSuite(K7_SUITES, { minCases: K7_MIN_CASES, ...(run ? { run } : {}) });
  return k7Reading(summary);
}

if (isMain(import.meta.url)) {
  try {
    const { entry, exitCode } = record('K7', measureK7());
    console.log(`K7: ${entry.value}% (${entry.detail})`);
    process.exitCode = exitCode;
  } catch (e) {
    // No reading could be taken (no report, or too few cases): record that and fail.
    writeReading('K7', { value: null, pass: false, detail: String(e?.message ?? e) });
    console.error(`K7: not measured: ${e?.message ?? e}`);
    process.exit(1);
  }
}
