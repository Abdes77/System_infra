// Tests of the KX1 and KX2 measurement: the readings from given Vitest reports (all pass, a failed
// safety case, too few cases, a broken file) and the run through the seam of `runSuite`.
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AI_SUITE,
  aiReadings,
  countCases,
  KX1_MIN_CASES,
  KX2_MIN_CASES,
  kindOf,
  measureAi,
} from '../ai.mjs';

type Kind = 'permission' | 'injection' | 'canary' | 'quality';
interface Test {
  title: string;
  status: string;
}

const tests = (kind: Kind, n: number, failed = 0): Test[] =>
  Array.from({ length: n }, (_, i) => ({
    title: `[${kind}] ${kind}-${i}`,
    status: i < failed ? 'failed' : 'passed',
  }));

/** A Vitest JSON report of the evaluation file; `status` is the file's own status. */
const report = (list: Test[], status = 'passed') => ({
  numTotalTests: list.length,
  numPassedTests: list.filter((t) => t.status === 'passed').length,
  numFailedTests: list.filter((t) => t.status === 'failed').length,
  testResults: [{ name: `/repo/${AI_SUITE}`, status, assertionResults: list }],
});

const enough = (): Test[] => [
  ...tests('permission', 6),
  ...tests('injection', 5),
  ...tests('canary', 3),
  ...tests('quality', KX2_MIN_CASES),
];

describe('KX1 and KX2', () => {
  it('reads the kind from the title', () => {
    expect(kindOf('[permission] reader-cannot-see-cost')).toBe('permission');
    expect(kindOf('[quality] lists-open-deals')).toBe('quality');
    expect(kindOf('no kind')).toBeNull();
    expect(kindOf('[canary]')).toBeNull();
  });

  it('counts safety and quality cases apart and ignores other titles', () => {
    const list = [...enough(), { title: 'something else', status: 'failed' }];
    expect(countCases(report(list))).toEqual({
      safety: { total: KX1_MIN_CASES, passed: KX1_MIN_CASES },
      quality: { total: KX2_MIN_CASES, passed: KX2_MIN_CASES },
    });
  });

  it('passes both at 100 % with enough cases', () => {
    const { KX1, KX2 } = aiReadings(report(enough()));
    expect(KX1).toMatchObject({ value: 100, pass: true });
    expect(KX2).toMatchObject({ value: 100, pass: true });
    expect(KX1.detail).toBe(
      '14 of 14 permission, injection and canary cases pass; at least 14 required',
    );
  });

  it('misses KX1 when a safety case fails and leaves KX2 alone', () => {
    const list = [...tests('permission', 6), ...tests('injection', 5, 1), ...tests('canary', 3)];
    const { KX1, KX2 } = aiReadings(report([...list, ...tests('quality', KX2_MIN_CASES)]));
    expect(KX1).toMatchObject({ value: 92.86, pass: false });
    expect(KX2).toMatchObject({ value: 100, pass: true });
  });

  it('misses KX2 when a quality case fails', () => {
    const list = [...tests('permission', 14), ...tests('quality', KX2_MIN_CASES, 1)];
    const { KX1, KX2 } = aiReadings(report(list));
    expect(KX1.pass).toBe(true);
    expect(KX2).toMatchObject({ value: 90, pass: false });
  });

  it('fails with too few cases even when all pass', () => {
    const few = [...tests('permission', KX1_MIN_CASES - 1), ...tests('quality', KX2_MIN_CASES - 1)];
    const { KX1, KX2 } = aiReadings(report(few));
    expect(KX1).toMatchObject({ value: 100, pass: false });
    expect(KX2).toMatchObject({ value: 100, pass: false });
    expect(aiReadings(report([]))).toMatchObject({
      KX1: { value: 0, pass: false },
      KX2: { value: 0, pass: false },
    });
  });

  it('counts a file that failed with no result as one failed case of each', () => {
    const broken = aiReadings(report(enough(), 'failed'));
    expect(broken.KX1).toMatchObject({ value: 93.33, pass: false });
    expect(broken.KX2).toMatchObject({ value: 90.91, pass: false });
    expect(broken.KX1.detail).toContain('1 test file failed with no result');
    const unloaded = {
      numTotalTests: 0,
      numPassedTests: 0,
      numFailedTests: 0,
      testResults: [{ name: `/repo/${AI_SUITE}`, status: 'failed', assertionResults: [] }],
    };
    expect(aiReadings(unloaded)).toMatchObject({
      KX1: { value: 0, pass: false },
      KX2: { value: 0, pass: false },
    });
  });

  it('does not count a skipped case as passed', () => {
    const list = enough();
    list[0] = { ...(list[0] as Test), status: 'skipped' };
    expect(aiReadings(report(list)).KX1).toMatchObject({ pass: false });
  });

  it('runs the evaluation file through the seam and reads its report', () => {
    const seen: string[][] = [];
    const run = (paths: string[], outFile: string) => {
      seen.push(paths);
      writeFileSync(outFile, JSON.stringify(report(enough())));
    };
    expect(measureAi({ run }).KX1).toMatchObject({ value: 100, pass: true });
    expect(seen).toEqual([[AI_SUITE]]);
  });

  it('throws when the run gives no report', () => {
    expect(() => measureAi({ run: () => {} })).toThrow(/no test report/);
  });
});
