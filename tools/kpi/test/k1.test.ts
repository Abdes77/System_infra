// Tests of the K1 measurement and its self-test harness: the reading of an isolation run, the
// coverage it asks for, and the search for a product switch. The suite itself is not run here:
// the seam of `isolationRun` writes a report.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { casesOf, coverageOf, K1_MIN_CASES, K1_SUITE, k1Reading, measureK1 } from '../k1.mjs';
import { FAULT_VARIABLE, productSwitches } from '../k1-selftest.mjs';

const expected = { tables: ['records', 'files'], procedures: ['me.get', 'records.get'] };

const titles = [
  'tenant table records: with no tenant set, no row is reached',
  'tenant table files: with no tenant set, no row is reached',
  "tenant procedure me.get: A's session on B's host, with B's ids",
  "tenant procedure records.get: A's member with B's recordId in place of A's recordId",
];
const report = (statuses: string[], extra: string[] = []) => ({
  numTotalTests: statuses.length + extra.length,
  numPassedTests: [...statuses, ...extra.map(() => 'passed')].filter((s) => s === 'passed').length,
  numFailedTests: statuses.filter((s) => s === 'failed').length,
  testResults: [
    {
      name: 'isolation.test.ts',
      status: statuses.includes('failed') ? 'failed' : 'passed',
      assertionResults: [
        ...titles.map((title, i) => ({ title, status: statuses[i] ?? 'passed' })),
        ...extra.map((title) => ({ title, status: 'passed' })),
      ],
    },
  ],
});
const filler = Array.from({ length: K1_MIN_CASES }, (_, i) => `client role: case ${i}`);

describe('K1', () => {
  it('reads the cases and the files that failed to run from a report', () => {
    const { cases, failedFiles } = casesOf({
      testResults: [
        { name: 'a.test.ts', status: 'failed', assertionResults: [] },
        {
          name: 'b.test.ts',
          status: 'passed',
          assertionResults: [{ title: 't', status: 'passed' }],
        },
      ],
    });
    expect(cases).toEqual([{ title: 't', status: 'passed' }]);
    expect(failedFiles).toEqual(['a.test.ts']);
  });

  it('counts a table or procedure covered when a case names it', () => {
    const cases = titles.slice(0, 3).map((title) => ({ title, status: 'passed' }));
    expect(coverageOf(cases, expected)).toEqual({
      tables: ['records', 'files'],
      procedures: ['me.get'],
      missing: ['procedure records.get'],
    });
  });

  it('passes only with no failed case, no failed file, 40 cases and full coverage', () => {
    const all = titles.map((title) => ({ title, status: 'passed' }));
    const seen = { cases: all, failedFiles: [] as string[] };
    const ok = k1Reading({ total: 44, passed: 44, failed: 0 }, seen, expected);
    expect(ok).toMatchObject({ value: 0, pass: true });
    expect(ok.detail).toBe(
      '44 cases, 0 failed; tenant tables covered 2 of 2; tenant procedures covered 2 of 2',
    );
    expect(k1Reading({ total: 44, passed: 43, failed: 1 }, seen, expected)).toMatchObject({
      value: 1,
      pass: false,
    });
    expect(
      k1Reading({ total: 44, passed: 44, failed: 0 }, { ...seen, failedFiles: ['x'] }, expected),
    ).toMatchObject({ value: 1, pass: false });
    expect(k1Reading({ total: 39, passed: 39, failed: 0 }, seen, expected).pass).toBe(false);
    const partial = { cases: all.slice(1), failedFiles: [] };
    const short = k1Reading({ total: 44, passed: 44, failed: 0 }, partial, expected);
    expect(short.pass).toBe(false);
    expect(short.detail).toContain('not covered: table records');
  });

  it('runs the isolation suite and refuses fewer than 40 cases', async () => {
    const seen: string[][] = [];
    const exec = (statuses: string[], extra: string[]) => (paths: string[], outFile: string) => {
      seen.push(paths);
      writeFileSync(outFile, JSON.stringify(report(statuses, extra)));
    };
    const reading = await measureK1({
      exec: exec(['passed', 'passed', 'passed', 'failed'], filler),
      expected,
    });
    expect(seen).toEqual([[K1_SUITE]]);
    expect(reading).toMatchObject({ value: 1, pass: false });
    await expect(measureK1({ exec: exec([], []), expected })).rejects.toThrow(/at least 40/);
  });

  it('finds the fault variable in product files only', () => {
    const root = mkdtempSync(join(tmpdir(), 'k1-switch-'));
    try {
      for (const dir of ['apps/client/src', 'packages/db/src', 'packages/db/test']) {
        mkdirSync(join(root, dir), { recursive: true });
      }
      writeFileSync(join(root, 'packages/db/test/x.ts'), `process.env.${FAULT_VARIABLE}`);
      expect(productSwitches(root)).toEqual([]);
      writeFileSync(join(root, 'packages/db/src/y.ts'), `process.env.${FAULT_VARIABLE}`);
      writeFileSync(join(root, 'apps/client/src/z.tsx'), `const f = '${FAULT_VARIABLE}';`);
      expect(productSwitches(root)).toEqual(['apps/client/src/z.tsx', 'packages/db/src/y.ts']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('finds no product switch in this repository', () => {
    expect(productSwitches()).toEqual([]);
  });
});
