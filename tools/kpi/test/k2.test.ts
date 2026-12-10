// Tests of the K2 measurement: the reading of a matrix run and the suites it asks for. The suites
// themselves are not run here: the seam of `runSuite` writes a report.
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  casesPerSuite,
  K2_MIN_CASES,
  K2_PREVIEW_MIN_CASES,
  K2_PREVIEW_SUITE,
  K2_SERVICE_MIN_CASES,
  K2_SERVICE_SUITE,
  K2_SUITE,
  k2Reading,
  measureK2,
} from '../k2.mjs';

const DETAIL =
  /^\d+ of \d+ matrix cases pass, \d+ fail \(frozen matrix \d+, preview matrix \d+, workflow principal matrix \d+\)$/;

/**
 * A Vitest JSON report with `frozen`, `preview` and `service` cases, `failed` of the frozen ones
 * failing. A suite with no cases has no file in the report, as when it was not run.
 */
const report = (frozen: number, preview: number, service: number, failed = 0) => {
  const file = (name: string, n: number, failing: number) => ({
    name: `/repo/${name}`,
    assertionResults: Array.from({ length: n }, (_, i) => ({
      status: i < failing ? 'failed' : 'passed',
    })),
  });
  const total = frozen + preview + service;
  const files: [string, number][] = [
    [K2_SUITE, frozen],
    [K2_PREVIEW_SUITE, preview],
    [K2_SERVICE_SUITE, service],
  ];
  return {
    numTotalTests: total,
    numPassedTests: total - failed,
    numFailedTests: failed,
    testResults: files
      .filter(([, n]) => n > 0)
      .map(([name, n]) => file(name, n, name === K2_SUITE ? failed : 0)),
  };
};

describe('K2', () => {
  it('passes only with every case passing and enough cases of every suite', () => {
    const counts = { frozen: 737, preview: 2944, service: 988 };
    expect(k2Reading({ total: 4669, passed: 4669, failed: 0, ...counts })).toEqual({
      value: 100,
      pass: true,
      detail:
        '4669 of 4669 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 2944, workflow principal matrix 988)',
    });
    expect(k2Reading({ total: 4669, passed: 4668, failed: 1, ...counts })).toMatchObject({
      value: 99.98,
      pass: false,
    });
    // Too few cases of any suite fails, whatever the total.
    expect(k2Reading({ total: 3199, passed: 3199, failed: 0, ...counts, frozen: 499 }).pass).toBe(
      false,
    );
    expect(k2Reading({ total: 3724, passed: 3724, failed: 0, ...counts, preview: 1999 }).pass).toBe(
      false,
    );
    expect(k2Reading({ total: 4380, passed: 4380, failed: 0, ...counts, service: 699 }).pass).toBe(
      false,
    );
    // A run without the workflow principal matrix fails.
    const { service: _, ...withoutService } = counts;
    expect(k2Reading({ total: 3681, passed: 3681, failed: 0, ...withoutService })).toMatchObject({
      value: 100,
      pass: false,
    });
    expect(k2Reading({ total: 0, passed: 0, failed: 0 })).toMatchObject({ value: 0, pass: false });
    expect(k2Reading({ total: 0, passed: 0, failed: 0 }).detail).toMatch(DETAIL);
  });

  it('counts the cases of each suite from the report', () => {
    expect(casesPerSuite(report(737, 2944, 988))).toEqual({
      frozen: 737,
      preview: 2944,
      service: 988,
    });
    expect(casesPerSuite(report(737, 2944, 0))).toEqual({ frozen: 737, preview: 2944, service: 0 });
    expect(casesPerSuite({ numTotalTests: 3 })).toEqual({ frozen: 0, preview: 0, service: 0 });
  });

  it('runs the three suites together and refuses fewer than 500 cases of the frozen matrix', () => {
    const seen: string[][] = [];
    const run =
      (...args: Parameters<typeof report>) =>
      (paths: string[], outFile: string) => {
        seen.push(paths);
        writeFileSync(outFile, JSON.stringify(report(...args)));
      };
    const reading = measureK2({
      run: run(K2_MIN_CASES, K2_PREVIEW_MIN_CASES, K2_SERVICE_MIN_CASES),
    });
    expect(reading).toMatchObject({ value: 100, pass: true });
    expect(reading.detail).toBe(
      `3200 of 3200 matrix cases pass, 0 fail (frozen matrix 500, preview matrix 2000, workflow principal matrix 700)`,
    );
    expect(seen).toEqual([[K2_SUITE, K2_PREVIEW_SUITE, K2_SERVICE_SUITE]]);
    // The sample of the preview matrix (no `KF9_FULL`): measured, and the reading fails.
    expect(measureK2({ run: run(737, 460, 988) })).toMatchObject({ value: 100, pass: false });
    expect(measureK2({ run: run(737, 2944, 988, 1) })).toMatchObject({ pass: false });
    // A missing third suite fails the reading, however many cases the other two ran.
    const missing = measureK2({ run: run(737, 2944, 0) });
    expect(missing).toMatchObject({ value: 100, pass: false });
    expect(missing.detail).toMatch(/workflow principal matrix 0\)$/);
    expect(measureK2({ run: run(737, 2944, K2_SERVICE_MIN_CASES - 1) }).pass).toBe(false);
    // The other cases never make up for missing frozen ones.
    expect(() => measureK2({ run: run(K2_MIN_CASES - 1, 5000, 5000) })).toThrow(/at least 500/);
  });
});
