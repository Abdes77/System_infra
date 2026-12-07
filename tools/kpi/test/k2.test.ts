// Tests of the K2 measurement: the reading of a matrix run and the suite it asks for. The suite
// itself is not run here: the seam of `runSuite` writes a report.
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { K2_MIN_CASES, K2_SUITE, k2Reading, measureK2 } from '../k2.mjs';

const report = (total: number, passed: number) => ({
  numTotalTests: total,
  numPassedTests: passed,
  numFailedTests: total - passed,
});

describe('K2', () => {
  it('passes only with every case passing and at least 500 cases', () => {
    expect(k2Reading({ total: 640, passed: 640, failed: 0 })).toMatchObject({
      value: 100,
      pass: true,
    });
    expect(k2Reading({ total: 640, passed: 639, failed: 1 })).toMatchObject({
      value: 99.84,
      pass: false,
    });
    expect(k2Reading({ total: 499, passed: 499, failed: 0 }).pass).toBe(false);
    expect(k2Reading({ total: 0, passed: 0, failed: 0 })).toMatchObject({ value: 0, pass: false });
  });

  it('runs the matrix suite and refuses fewer than 500 cases', () => {
    const seen: string[][] = [];
    const run = (total: number, passed: number) => (paths: string[], outFile: string) => {
      seen.push(paths);
      writeFileSync(outFile, JSON.stringify(report(total, passed)));
    };
    expect(measureK2({ run: run(K2_MIN_CASES, K2_MIN_CASES) })).toMatchObject({ pass: true });
    expect(seen).toEqual([[K2_SUITE]]);
    expect(() => measureK2({ run: run(K2_MIN_CASES - 1, K2_MIN_CASES - 1) })).toThrow(
      /at least 500/,
    );
  });
});
