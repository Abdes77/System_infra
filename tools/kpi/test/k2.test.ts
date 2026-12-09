// Tests of the K2 measurement: the reading of a matrix run and the suites it asks for. The suites
// themselves are not run here: the seam of `runSuite` writes a report.
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  casesPerSuite,
  K2_MIN_CASES,
  K2_PREVIEW_MIN_CASES,
  K2_PREVIEW_SUITE,
  K2_SUITE,
  k2Reading,
  measureK2,
} from '../k2.mjs';

const DETAIL = /^\d+ of \d+ matrix cases pass, \d+ fail \(frozen matrix \d+, preview matrix \d+\)$/;

/** A Vitest JSON report with `frozen` and `preview` cases, `failed` of them failing. */
const report = (frozen: number, preview: number, failed = 0) => {
  const file = (name: string, n: number, failing: number) => ({
    name: `/repo/${name}`,
    assertionResults: Array.from({ length: n }, (_, i) => ({
      status: i < failing ? 'failed' : 'passed',
    })),
  });
  const total = frozen + preview;
  return {
    numTotalTests: total,
    numPassedTests: total - failed,
    numFailedTests: failed,
    testResults: [file(K2_SUITE, frozen, failed), file(K2_PREVIEW_SUITE, preview, 0)],
  };
};

describe('K2', () => {
  it('passes only with every case passing and enough cases of both suites', () => {
    const counts = { frozen: 737, preview: 2944 };
    expect(k2Reading({ total: 3681, passed: 3681, failed: 0, ...counts })).toEqual({
      value: 100,
      pass: true,
      detail: '3681 of 3681 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 2944)',
    });
    expect(k2Reading({ total: 3681, passed: 3680, failed: 1, ...counts })).toMatchObject({
      value: 99.97,
      pass: false,
    });
    // Too few cases of either suite fails, whatever the total.
    expect(
      k2Reading({ total: 2499, passed: 2499, failed: 0, frozen: 499, preview: 2000 }).pass,
    ).toBe(false);
    expect(
      k2Reading({ total: 2736, passed: 2736, failed: 0, frozen: 737, preview: 1999 }).pass,
    ).toBe(false);
    expect(k2Reading({ total: 0, passed: 0, failed: 0 })).toMatchObject({ value: 0, pass: false });
    expect(k2Reading({ total: 0, passed: 0, failed: 0 }).detail).toMatch(DETAIL);
  });

  it('counts the cases of each suite from the report', () => {
    expect(casesPerSuite(report(737, 2944))).toEqual({ frozen: 737, preview: 2944 });
    expect(casesPerSuite({ numTotalTests: 3 })).toEqual({ frozen: 0, preview: 0 });
  });

  it('runs both suites together and refuses fewer than 500 cases of the frozen matrix', () => {
    const seen: string[][] = [];
    const run =
      (...args: Parameters<typeof report>) =>
      (paths: string[], outFile: string) => {
        seen.push(paths);
        writeFileSync(outFile, JSON.stringify(report(...args)));
      };
    const reading = measureK2({ run: run(K2_MIN_CASES, K2_PREVIEW_MIN_CASES) });
    expect(reading).toMatchObject({ value: 100, pass: true });
    expect(reading.detail).toBe(
      `2500 of 2500 matrix cases pass, 0 fail (frozen matrix 500, preview matrix 2000)`,
    );
    expect(seen).toEqual([[K2_SUITE, K2_PREVIEW_SUITE]]);
    // The sample of the preview matrix (no `KF9_FULL`): measured, and the reading fails.
    expect(measureK2({ run: run(737, 460) })).toMatchObject({ value: 100, pass: false });
    expect(measureK2({ run: run(737, 2944, 1) })).toMatchObject({ pass: false });
    // The preview cases never make up for missing frozen ones.
    expect(() => measureK2({ run: run(K2_MIN_CASES - 1, 5000) })).toThrow(/at least 500/);
  });
});
