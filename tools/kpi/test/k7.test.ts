// K7 (tools/kpi/k7.mjs): the reading takes the fixture suite and the conversion suite together;
// 100% of both cases is the target, and too few cases is no reading.
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { K7_CONVERT_SUITE, K7_MIN_CASES, K7_SUITE, k7Reading, measureK7 } from '../k7.mjs';

/** A run seam that writes a Vitest JSON report with these counts. */
const reportOf =
  (passed: number, failed: number, seen: string[][] = []) =>
  (paths: string[], outFile: string) => {
    seen.push(paths);
    writeFileSync(
      outFile,
      JSON.stringify({
        numTotalTests: passed + failed,
        numPassedTests: passed,
        numFailedTests: failed,
      }),
    );
  };

describe('K7', () => {
  it('runs the fixture suite beside the conversion suite', () => {
    const seen: string[][] = [];
    const reading = measureK7({ run: reportOf(60, 0, seen) });
    expect(seen).toEqual([[K7_SUITE, K7_CONVERT_SUITE]]);
    expect(K7_CONVERT_SUITE).toBe('packages/config/test/server/convert.test.ts');
    expect(reading).toEqual({
      value: 100,
      pass: true,
      detail: '60 of 60 fixture cases open, 0 fail',
    });
  });

  it('fails below 100% and refuses a run with too few cases', () => {
    expect(measureK7({ run: reportOf(59, 1) })).toMatchObject({ value: 98.33, pass: false });
    expect(() => measureK7({ run: reportOf(K7_MIN_CASES - 1, 0) })).toThrow(/at least/);
    expect(k7Reading({ total: 0, passed: 0, failed: 0 })).toMatchObject({ value: 0, pass: false });
  });
});
