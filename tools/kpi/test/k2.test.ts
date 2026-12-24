// Tests of the K2 measurement: the reading of a matrix run and the suites it asks for (the frozen
// matrix, the preview and the workflow principal matrix, the key matrix, the views resolve file and
// the webhook payload matrix of design part 9, and every `*.test.ts` of the matrix folder, design part
// 03 D18). The suites themselves are not run here: the seam of `runSuite` writes a report.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  brokenFiles,
  casesPerSuite,
  K2_KEYS_MIN_CASES,
  K2_KEYS_SUITE,
  K2_MATRIX_DIR,
  K2_MIN_CASES,
  K2_PREVIEW_MIN_CASES,
  K2_PREVIEW_SUITE,
  K2_SERVICE_MIN_CASES,
  K2_SERVICE_SUITE,
  K2_SUITE,
  K2_VIEWS_MIN_CASES,
  K2_VIEWS_SUITE,
  K2_WEBHOOKS_MIN_CASES,
  K2_WEBHOOKS_SUITE,
  k2Reading,
  k2Suites,
  measureK2,
} from '../k2.mjs';
import { record } from '../lib.mjs';

const DETAIL =
  /^\d+ of \d+ matrix cases pass, \d+ fail \(frozen matrix \d+, preview matrix \d+, workflow principal matrix \d+, key matrix \d+, views resolve \d+, webhook payloads \d+, matrix folder \d+\)$/;

const FOLDER_FILE = `${K2_MATRIX_DIR}/part-03.test.ts`;

/**
 * A Vitest JSON report with `frozen`, `preview`, `service`, `folder`, `views`, `keys` and `webhooks`
 * cases (the folder ones in the matrix folder's `part-03.test.ts`), `failed` of the frozen ones
 * failing. A suite with no cases has no file in the report, as when it was not run.
 */
const report = (
  frozen: number,
  preview: number,
  service: number,
  failed = 0,
  folder = 0,
  views = 0,
  keys = 0,
  webhooks = 0,
) => {
  const file = (name: string, n: number, failing: number) => ({
    name: `/repo/${name}`,
    status: failing > 0 ? 'failed' : 'passed',
    assertionResults: Array.from({ length: n }, (_, i) => ({
      status: i < failing ? 'failed' : 'passed',
    })),
  });
  const total = frozen + preview + service + keys + views + webhooks + folder;
  const files: [string, number][] = [
    [K2_SUITE, frozen],
    [K2_PREVIEW_SUITE, preview],
    [K2_SERVICE_SUITE, service],
    [K2_KEYS_SUITE, keys],
    [K2_VIEWS_SUITE, views],
    [K2_WEBHOOKS_SUITE, webhooks],
    [FOLDER_FILE, folder],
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

/** A report of a run where every suite has enough cases, plus `folder` cases of the folder. */
const full = (folder = 0, failed = 0) =>
  report(
    K2_MIN_CASES,
    K2_PREVIEW_MIN_CASES,
    K2_SERVICE_MIN_CASES,
    failed,
    folder,
    K2_VIEWS_MIN_CASES,
    K2_KEYS_MIN_CASES,
    K2_WEBHOOKS_MIN_CASES,
  );

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'k2-test-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('K2', () => {
  it('passes only with every case passing and enough cases of every suite', () => {
    const counts = {
      frozen: 737,
      preview: 2944,
      service: 988,
      keys: 371,
      views: 147,
      webhooks: 150,
      folder: 402,
    };
    expect(k2Reading({ total: 5739, passed: 5739, failed: 0, ...counts })).toEqual({
      value: 100,
      pass: true,
      detail:
        '5739 of 5739 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 2944, workflow principal matrix 988, key matrix 371, views resolve 147, webhook payloads 150, matrix folder 402)',
    });
    expect(k2Reading({ total: 5739, passed: 5738, failed: 1, ...counts })).toMatchObject({
      value: 99.98,
      pass: false,
    });
    // Too few cases of any named suite fails, whatever the total.
    expect(k2Reading({ total: 5501, passed: 5501, failed: 0, ...counts, frozen: 499 }).pass).toBe(
      false,
    );
    expect(k2Reading({ total: 4794, passed: 4794, failed: 0, ...counts, preview: 1999 }).pass).toBe(
      false,
    );
    expect(k2Reading({ total: 5450, passed: 5450, failed: 0, ...counts, service: 699 }).pass).toBe(
      false,
    );
    expect(k2Reading({ total: 5681, passed: 5681, failed: 0, ...counts, views: 89 }).pass).toBe(
      false,
    );
    expect(k2Reading({ total: 5682, passed: 5682, failed: 0, ...counts, views: 90 }).pass).toBe(
      true,
    );
    // A sample of the key matrix never passes for the whole.
    expect(k2Reading({ total: 5426, passed: 5426, failed: 0, ...counts, keys: 58 }).pass).toBe(
      false,
    );
    expect(k2Reading({ total: 5737, passed: 5737, failed: 0, ...counts, keys: 369 }).pass).toBe(
      false,
    );
    expect(k2Reading({ total: 5738, passed: 5738, failed: 0, ...counts, keys: 370 }).pass).toBe(
      true,
    );
    // A run without the key matrix fails.
    const { keys: _k, ...withoutKeys } = counts;
    expect(k2Reading({ total: 5368, passed: 5368, failed: 0, ...withoutKeys })).toMatchObject({
      value: 100,
      pass: false,
    });
    // A run without the views resolve file fails.
    const { views: _v, ...withoutViews } = counts;
    expect(k2Reading({ total: 5592, passed: 5592, failed: 0, ...withoutViews })).toMatchObject({
      value: 100,
      pass: false,
    });
    // Nor does one with too few cases of the webhook payload matrix, or without the file.
    expect(k2Reading({ total: 5738, passed: 5738, failed: 0, ...counts, webhooks: 149 }).pass).toBe(
      false,
    );
    const { webhooks: _w, ...withoutWebhooks } = counts;
    expect(k2Reading({ total: 5589, passed: 5589, failed: 0, ...withoutWebhooks })).toMatchObject({
      value: 100,
      pass: false,
    });
    // A run without the workflow principal matrix fails.
    const { service: _, ...withoutService } = counts;
    expect(k2Reading({ total: 4751, passed: 4751, failed: 0, ...withoutService })).toMatchObject({
      value: 100,
      pass: false,
    });
    expect(k2Reading({ total: 0, passed: 0, failed: 0 })).toMatchObject({ value: 0, pass: false });
    expect(k2Reading({ total: 0, passed: 0, failed: 0 }).detail).toMatch(DETAIL);
  });

  it('counts the cases of each suite from the report', () => {
    expect(casesPerSuite(report(737, 2944, 988, 0, 402, 147, 371, 150))).toEqual({
      frozen: 737,
      preview: 2944,
      service: 988,
      keys: 371,
      views: 147,
      webhooks: 150,
      folder: 402,
    });
    expect(casesPerSuite(report(737, 2944, 0))).toEqual({
      frozen: 737,
      preview: 2944,
      service: 0,
      keys: 0,
      views: 0,
      webhooks: 0,
      folder: 0,
    });
    expect(casesPerSuite({ numTotalTests: 3 })).toEqual({
      frozen: 0,
      preview: 0,
      service: 0,
      keys: 0,
      views: 0,
      webhooks: 0,
      folder: 0,
    });
  });

  it('runs every suite together and refuses fewer than 500 cases of the frozen matrix', () => {
    const seen: string[][] = [];
    const run =
      (...args: Parameters<typeof report>) =>
      (paths: string[], outFile: string) => {
        seen.push(paths);
        writeFileSync(outFile, JSON.stringify(report(...args)));
      };
    const enough = [K2_MIN_CASES, K2_PREVIEW_MIN_CASES, K2_SERVICE_MIN_CASES] as const;
    const reading = measureK2({
      run: run(...enough, 0, 0, K2_VIEWS_MIN_CASES, K2_KEYS_MIN_CASES, K2_WEBHOOKS_MIN_CASES),
    });
    expect(reading).toMatchObject({ value: 100, pass: true });
    expect(reading.detail).toBe(
      `3810 of 3810 matrix cases pass, 0 fail (frozen matrix 500, preview matrix 2000, workflow principal matrix 700, key matrix 370, views resolve 90, webhook payloads 150, matrix folder 0)`,
    );
    expect(seen).toEqual([k2Suites()]);
    expect(seen[0]?.slice(0, 6)).toEqual([
      K2_SUITE,
      K2_PREVIEW_SUITE,
      K2_SERVICE_SUITE,
      K2_KEYS_SUITE,
      K2_VIEWS_SUITE,
      K2_WEBHOOKS_SUITE,
    ]);
    // The sample of the preview matrix (no `KF9_FULL`): measured, and the reading fails.
    expect(measureK2({ run: run(737, 460, 988) })).toMatchObject({ value: 100, pass: false });
    expect(measureK2({ run: run(737, 2944, 988, 1, 0, 147, 371, 150) })).toMatchObject({
      pass: false,
    });
    // The sample of the key matrix (no `KC3_FULL`): measured, and the reading fails.
    expect(measureK2({ run: run(737, 2944, 988, 0, 0, 147, 58, 150) })).toMatchObject({
      value: 100,
      pass: false,
    });
    // A missing third suite fails the reading, however many cases the other two ran.
    const missing = measureK2({ run: run(737, 2944, 0) });
    expect(missing).toMatchObject({ value: 100, pass: false });
    expect(missing.detail).toMatch(
      /workflow principal matrix 0, key matrix 0, views resolve 0, webhook payloads 0, matrix folder 0\)$/,
    );
    expect(
      measureK2({ run: run(737, 2944, K2_SERVICE_MIN_CASES - 1, 0, 0, 147, 371, 150) }).pass,
    ).toBe(false);
    // Too few cases of the views resolve file fail the reading, however many the others ran.
    const fewViews = measureK2({
      run: run(
        737,
        2944,
        988,
        0,
        0,
        K2_VIEWS_MIN_CASES - 1,
        K2_KEYS_MIN_CASES,
        K2_WEBHOOKS_MIN_CASES,
      ),
    });
    expect(fewViews).toMatchObject({ value: 100, pass: false });
    expect(fewViews.detail).toMatch(/views resolve 89, webhook payloads 150, matrix folder 0\)$/);
    expect(measureK2({ run: run(737, 2944, 988, 0, 0) }).pass).toBe(false);
    const last = [K2_VIEWS_MIN_CASES, K2_KEYS_MIN_CASES] as const;
    expect(measureK2({ run: run(737, 2944, 988, 0, 0, ...last, K2_WEBHOOKS_MIN_CASES) }).pass).toBe(
      true,
    );
    // The same for the webhook payload matrix.
    const fewWebhooks = measureK2({
      run: run(737, 2944, 988, 0, 0, ...last, K2_WEBHOOKS_MIN_CASES - 1),
    });
    expect(fewWebhooks).toMatchObject({ value: 100, pass: false });
    expect(fewWebhooks.detail).toMatch(/webhook payloads 149, matrix folder 0\)$/);
    // The other cases never make up for missing frozen ones.
    expect(() => measureK2({ run: run(K2_MIN_CASES - 1, 5000, 5000) })).toThrow(/at least 500/);
  });

  it('measures the named suites and the matrix folder of the repository', () => {
    const suites = k2Suites();
    expect(suites.slice(0, 6)).toEqual([
      K2_SUITE,
      K2_PREVIEW_SUITE,
      K2_SERVICE_SUITE,
      K2_KEYS_SUITE,
      K2_VIEWS_SUITE,
      K2_WEBHOOKS_SUITE,
    ]);
    expect(suites).toContain(FOLDER_FILE);
    expect(suites).not.toContain(`${K2_MATRIX_DIR}/part-03-oracle.ts`);
  });

  it('globs every *.test.ts directly in the matrix folder, so later parts add files', () => {
    expect(k2Suites(root)).toEqual([
      K2_SUITE,
      K2_PREVIEW_SUITE,
      K2_SERVICE_SUITE,
      K2_KEYS_SUITE,
      K2_VIEWS_SUITE,
      K2_WEBHOOKS_SUITE,
    ]);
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
        writeFileSync(outFile, JSON.stringify(full(400)));
      },
    });
    const expected = [
      K2_SUITE,
      K2_PREVIEW_SUITE,
      K2_SERVICE_SUITE,
      K2_KEYS_SUITE,
      K2_VIEWS_SUITE,
      K2_WEBHOOKS_SUITE,
      `${K2_MATRIX_DIR}/part-03.test.ts`,
      `${K2_MATRIX_DIR}/part-04.test.ts`,
    ];
    expect(seen).toEqual([expected]);
    expect(reading).toEqual({
      value: 100,
      pass: true,
      detail:
        '4210 of 4210 matrix cases pass, 0 fail (frozen matrix 500, preview matrix 2000, workflow principal matrix 700, key matrix 370, views resolve 90, webhook payloads 150, matrix folder 400)',
    });
  });

  it('fails the gate when a case of any suite fails', () => {
    // One report covers every suite of the run: a failing case of the frozen matrix or of a file
    // of the matrix folder is one failed test of it, and the reading misses its target.
    /** A full report in which one case of the file `name` fails. */
    const failingIn = (name: string) => {
      const failing = full(400);
      const file = failing.testResults.find((f) => f.name.endsWith(name));
      if (!file?.assertionResults[0]) throw new Error(`no file ${name}`);
      file.status = 'failed';
      file.assertionResults[0].status = 'failed';
      failing.numPassedTests -= 1;
      failing.numFailedTests += 1;
      return failing;
    };
    for (const [failing, rep] of [
      [K2_SUITE, full(400, 1)],
      [FOLDER_FILE, failingIn(FOLDER_FILE)],
      [K2_VIEWS_SUITE, failingIn(K2_VIEWS_SUITE)],
      [K2_KEYS_SUITE, failingIn(K2_KEYS_SUITE)],
      [K2_WEBHOOKS_SUITE, failingIn(K2_WEBHOOKS_SUITE)],
    ] as const) {
      const reading = measureK2({
        run: (paths: string[], outFile: string) => {
          expect(paths).toContain(failing);
          writeFileSync(outFile, JSON.stringify(rep));
        },
      });
      expect(reading).toMatchObject({
        pass: false,
        detail:
          '4209 of 4210 matrix cases pass, 1 fail (frozen matrix 500, preview matrix 2000, workflow principal matrix 700, key matrix 370, views resolve 90, webhook payloads 150, matrix folder 400)',
      });
      expect(record('K2', reading, ['--gate'], root).exitCode).toBe(1);
      expect(record('K2', reading, [], root).exitCode).toBe(0);
    }
    const passing = measureK2({
      run: (_paths: string[], outFile: string) => writeFileSync(outFile, JSON.stringify(full(400))),
    });
    expect(record('K2', passing, ['--gate'], root).exitCode).toBe(0);
  });

  it('fails the gate when a suite fails without a case, such as a matrix file that does not load', () => {
    // Vitest reports a file whose import throws as a failed file with no case: the cases of the
    // other suites alone would otherwise read 100%.
    const broken = full(0);
    broken.testResults.push({
      name: `/repo/${FOLDER_FILE}`,
      status: 'failed',
      assertionResults: [],
    });
    expect(brokenFiles(broken)).toBe(1);
    const reading = measureK2({
      run: (_paths: string[], outFile: string) => writeFileSync(outFile, JSON.stringify(broken)),
    });
    expect(reading).toMatchObject({
      pass: false,
      detail:
        '3810 of 3811 matrix cases pass, 1 fail (frozen matrix 500, preview matrix 2000, workflow principal matrix 700, key matrix 370, views resolve 90, webhook payloads 150, matrix folder 0)',
    });
    expect(record('K2', reading, ['--gate'], root).exitCode).toBe(1);
    // A file with a failed case is counted by its cases only, not once more as a broken file.
    const failing = full(0);
    failing.testResults.push({
      name: `/repo/${FOLDER_FILE}`,
      status: 'failed',
      assertionResults: [{ status: 'failed' }],
    });
    failing.numTotalTests += 1;
    failing.numFailedTests += 1;
    expect(brokenFiles(failing)).toBe(0);
    expect(
      measureK2({
        run: (_paths: string[], outFile: string) => writeFileSync(outFile, JSON.stringify(failing)),
      }),
    ).toMatchObject({
      pass: false,
      detail:
        '3810 of 3811 matrix cases pass, 1 fail (frozen matrix 500, preview matrix 2000, workflow principal matrix 700, key matrix 370, views resolve 90, webhook payloads 150, matrix folder 1)',
    });
  });
});
