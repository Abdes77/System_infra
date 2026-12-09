// Tests of the K2 measurement: the reading of a matrix run and the suites it asks for (the frozen
// matrix and every `*.test.ts` of the matrix folder, design part 03 D18). The suites themselves
// are not run here: the seam of `runSuite` writes a report.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  brokenFiles,
  K2_MATRIX_DIR,
  K2_MIN_CASES,
  K2_SUITE,
  k2Reading,
  k2Suites,
  measureK2,
} from '../k2.mjs';
import { record } from '../lib.mjs';

const report = (total: number, passed: number) => ({
  numTotalTests: total,
  numPassedTests: passed,
  numFailedTests: total - passed,
});

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'k2-test-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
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

  it('runs the matrix suites and refuses fewer than 500 cases', () => {
    const seen: string[][] = [];
    const run = (total: number, passed: number) => (paths: string[], outFile: string) => {
      seen.push(paths);
      writeFileSync(outFile, JSON.stringify(report(total, passed)));
    };
    expect(measureK2({ run: run(K2_MIN_CASES, K2_MIN_CASES) })).toMatchObject({ pass: true });
    expect(seen).toEqual([k2Suites()]);
    expect(() => measureK2({ run: run(K2_MIN_CASES - 1, K2_MIN_CASES - 1) })).toThrow(
      /at least 500/,
    );
  });

  it('measures the frozen matrix and the matrix folder of the repository', () => {
    const suites = k2Suites();
    expect(suites[0]).toBe(K2_SUITE);
    expect(suites).toContain(`${K2_MATRIX_DIR}/part-03.test.ts`);
    expect(suites).not.toContain(`${K2_MATRIX_DIR}/part-03-oracle.ts`);
  });

  it('globs every *.test.ts directly in the matrix folder, so later parts add files', () => {
    expect(k2Suites(root)).toEqual([K2_SUITE]);
    const dir = join(root, K2_MATRIX_DIR);
    mkdirSync(join(dir, 'nested'), { recursive: true });
    for (const name of ['part-04.test.ts', 'part-03.test.ts', 'oracle.ts', 'notes.md']) {
      writeFileSync(join(dir, name), '');
    }
    writeFileSync(join(dir, 'nested', 'deep.test.ts'), '');
    mkdirSync(join(dir, 'folder.test.ts'));
    const seen: string[][] = [];
    const reading = measureK2({
      root,
      run: (paths: string[], outFile: string) => {
        seen.push(paths);
        writeFileSync(outFile, JSON.stringify(report(900, 900)));
      },
    });
    const expected = [
      K2_SUITE,
      `${K2_MATRIX_DIR}/part-03.test.ts`,
      `${K2_MATRIX_DIR}/part-04.test.ts`,
    ];
    expect(seen).toEqual([expected]);
    expect(reading).toEqual({
      value: 100,
      pass: true,
      detail: '900 of 900 matrix cases pass, 0 fail',
    });
  });

  it('fails the gate when a case of either suite fails', () => {
    // One report covers every suite of the run: a failing case of the frozen matrix or of a file
    // of the matrix folder is one failed test of it, and the reading misses its target.
    for (const failing of [K2_SUITE, `${K2_MATRIX_DIR}/part-03.test.ts`]) {
      const reading = measureK2({
        run: (paths: string[], outFile: string) => {
          expect(paths).toContain(failing);
          writeFileSync(outFile, JSON.stringify(report(1122, 1121)));
        },
      });
      expect(reading).toMatchObject({
        pass: false,
        detail: '1121 of 1122 matrix cases pass, 1 fail',
      });
      expect(record('K2', reading, ['--gate'], root).exitCode).toBe(1);
      expect(record('K2', reading, [], root).exitCode).toBe(0);
    }
    const passing = measureK2({
      run: (_paths: string[], outFile: string) =>
        writeFileSync(outFile, JSON.stringify(report(1122, 1122))),
    });
    expect(record('K2', passing, ['--gate'], root).exitCode).toBe(0);
  });
  it('fails the gate when a suite fails without a case, such as a matrix file that does not load', () => {
    // Vitest reports a file whose import throws as a failed file with no case: the 737 frozen
    // cases alone would otherwise read 100%.
    const file = (name: string, status: string, cases: string[]) => ({
      name,
      status,
      assertionResults: cases.map((s) => ({ status: s })),
    });
    const broken = {
      numTotalTests: 737,
      numPassedTests: 737,
      numFailedTests: 0,
      testResults: [
        file(K2_SUITE, 'passed', Array(737).fill('passed')),
        file(`${K2_MATRIX_DIR}/part-03.test.ts`, 'failed', []),
      ],
    };
    expect(brokenFiles(broken)).toBe(1);
    const reading = measureK2({
      run: (_paths: string[], outFile: string) => writeFileSync(outFile, JSON.stringify(broken)),
    });
    expect(reading).toMatchObject({
      pass: false,
      detail: '737 of 738 matrix cases pass, 1 fail',
    });
    expect(record('K2', reading, ['--gate'], root).exitCode).toBe(1);
    // A file with a failed case is counted by its cases only, not once more as a broken file.
    const failing = {
      ...broken,
      numTotalTests: 738,
      numFailedTests: 1,
      testResults: [
        broken.testResults[0],
        file(`${K2_MATRIX_DIR}/part-03.test.ts`, 'failed', ['failed']),
      ],
    };
    expect(brokenFiles(failing)).toBe(0);
    expect(
      measureK2({
        run: (_paths: string[], outFile: string) => writeFileSync(outFile, JSON.stringify(failing)),
      }),
    ).toMatchObject({ pass: false, detail: '737 of 738 matrix cases pass, 1 fail' });
  });
});
