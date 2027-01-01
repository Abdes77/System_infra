// Tests of the KX1, KX2 and KX7 measurement: the readings from given Vitest reports (all pass, a
// failed safety case, a failed builder case, too few cases, a broken file) and the run through the seam of `runSuite`.
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AI_SUITE,
  ASSISTANT_SUITE,
  aiReadings,
  caseOf,
  countCases,
  KAS4_TARGET,
  KAS16_MIN_CASES,
  KAS16_TARGET,
  KX1_MIN_CASES,
  KX2_MIN_CASES,
  KX7_MIN_CASES,
  measureAi,
} from '../ai.mjs';

type Kind = 'permission' | 'injection' | 'canary' | 'quality';
interface Test {
  title: string;
  status: string;
}

const tests = (kind: Kind, n: number, failed = 0, prefix = 'chat'): Test[] =>
  Array.from({ length: n }, (_, i) => ({
    title: `[${kind}] ${prefix}.${kind}-${i}`,
    status: i < failed ? 'failed' : 'passed',
  }));

/** The builder cases of a report: quality ones and one injection case. */
const builderTests = (failed: { quality?: number; injection?: number } = {}): Test[] => [
  ...tests('quality', KX7_MIN_CASES - 1, failed.quality, 'builder'),
  ...tests('injection', 1, failed.injection, 'builder'),
];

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
  ...builderTests(),
];

describe('KX1, KX2 and KX7', () => {
  it('reads the kind and the task from the title', () => {
    expect(caseOf('[permission] chat.sales-no-amount')).toEqual({
      kind: 'permission',
      prefix: 'chat',
    });
    expect(caseOf('[quality] builder.page-list')).toEqual({ kind: 'quality', prefix: 'builder' });
    expect(caseOf('no kind')).toBeNull();
    expect(caseOf('[canary]')).toBeNull();
    expect(caseOf('[quality] no-task')).toBeNull();
  });

  it('counts safety, quality and builder cases apart and ignores other titles', () => {
    const list = [
      ...enough(),
      { title: 'something else', status: 'failed' },
      { title: '[quality] other.task', status: 'failed' },
    ];
    expect(countCases(report(list))).toEqual({
      safety: { total: KX1_MIN_CASES, passed: KX1_MIN_CASES },
      quality: { total: KX2_MIN_CASES, passed: KX2_MIN_CASES },
      builder: { total: KX7_MIN_CASES, passed: KX7_MIN_CASES },
      assistant: { total: 0, passed: 0 },
      permit: { total: 0, passed: 0 },
    });
  });

  it('counts the cases of the workflow AI step with the chat cases', () => {
    const list = [
      ...enough(),
      { title: '[injection] workflow.step.injection-other-option', status: 'failed' },
      { title: '[quality] workflow.step.sentiment', status: 'passed' },
    ];
    expect(countCases(report(list))).toMatchObject({
      safety: { total: KX1_MIN_CASES + 1, passed: KX1_MIN_CASES },
      quality: { total: KX2_MIN_CASES + 1, passed: KX2_MIN_CASES + 1 },
    });
    expect(aiReadings(report(list)).KX1.pass).toBe(false);
  });

  it('passes all three at 100 % with enough cases', () => {
    const { KX1, KX2, KX7 } = aiReadings(report(enough()));
    expect(KX1).toMatchObject({ value: 100, pass: true });
    expect(KX2).toMatchObject({ value: 100, pass: true });
    expect(KX7).toMatchObject({ value: 100, pass: true });
    expect(KX1.detail).toBe(
      '14 of 14 permission, injection and canary cases pass; at least 14 required',
    );
    expect(KX7.detail).toBe('12 of 12 builder cases pass; at least 12 required');
  });

  it('misses KX7 alone when a builder case of either kind fails', () => {
    const chat = enough().filter((t) => !t.title.includes('builder.'));
    for (const failed of [{ quality: 1 }, { injection: 1 }]) {
      const { KX1, KX2, KX7 } = aiReadings(report([...chat, ...builderTests(failed)]));
      expect(KX7).toMatchObject({ value: 91.67, pass: false });
      expect(KX1).toMatchObject({ value: 100, pass: true });
      expect(KX2).toMatchObject({ value: 100, pass: true });
    }
  });

  it('never lets builder cases stand in for chat cases, nor the reverse', () => {
    const builder = aiReadings(report([...builderTests(), ...builderTests()]));
    expect(builder.KX1).toMatchObject({ value: 0, pass: false });
    expect(builder.KX2).toMatchObject({ value: 0, pass: false });
    const chat = enough().filter((t) => !t.title.includes('builder.'));
    expect(aiReadings(report(chat)).KX7).toMatchObject({ value: 0, pass: false });
    // One case short is too few, though all pass.
    const short = aiReadings(report([...chat, ...builderTests().slice(1)]));
    expect(short.KX7).toMatchObject({ value: 100, pass: false });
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
      KX7: { value: 0, pass: false },
    });
  });

  it('counts a file that failed with no result as one failed case of each', () => {
    const broken = aiReadings(report(enough(), 'failed'));
    expect(broken.KX1).toMatchObject({ value: 93.33, pass: false });
    expect(broken.KX2).toMatchObject({ value: 90.91, pass: false });
    expect(broken.KX7).toMatchObject({ value: 92.31, pass: false });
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
      KX7: { value: 0, pass: false },
    });
  });

  it('counts the cases of the assistant in KAS4 and KAS16 only', () => {
    const own = (failed = 0, orders = 0): Test[] => [
      ...tests('quality', 7, failed, 'assistant'),
      ...tests('permission', 1, 0, 'assistant'),
      ...tests('scenario' as Kind, 2, 0, 'assistant'),
      ...tests('permit' as Kind, KAS16_MIN_CASES, failed, 'assistant'),
      ...tests('order' as Kind, 3, orders, 'assistant'),
    ];
    const both = (list: Test[], status = 'passed') => {
      const all = report([...enough(), ...list]);
      const file = { name: `/repo/${ASSISTANT_SUITE}`, status, assertionResults: list };
      return { ...all, testResults: [...report(enough()).testResults, file] };
    };
    const right = aiReadings(both(own()));
    expect(right.KAS4).toMatchObject({ value: 100, pass: true });
    expect(right.KAS16).toMatchObject({ value: 100, pass: true });
    expect(right.KX1.detail).toBe(aiReadings(report(enough())).KX1.detail);
    expect(right.KX2.detail).toBe(aiReadings(report(enough())).KX2.detail);
    const wrong = aiReadings(both(own(1)));
    expect(wrong.KAS4).toMatchObject({ value: 90, pass: false });
    expect(wrong.KAS16).toMatchObject({ value: 83.33, pass: false });
    expect(wrong).toMatchObject({ KX1: { pass: true }, KX2: { pass: true }, KX7: { pass: true } });
    // An order that is asked is in no reading, but it does not pass unseen.
    const asked = aiReadings(both(own(0, 1)));
    expect(asked.KAS4).toMatchObject({ value: 90.91, pass: false });
    expect(asked.KAS4.detail).toContain('1 of its other tests failed');
    expect(asked).toMatchObject({ KAS16: { pass: false }, KX1: { pass: true } });
    // They are never to be read as the live readings of the same names.
    expect(right.KAS4.detail).toContain('stand-in');
    expect(KAS4_TARGET).toContain('no live reading');
    expect(KAS16_TARGET).toContain('no live reading');
    // Too few, none at all, and a file that did not load.
    expect(aiReadings(both(own().slice(1))).KAS4).toMatchObject({ value: 100, pass: false });
    expect(aiReadings(report(enough())).KAS4).toMatchObject({ value: 0, pass: false });
    const broken = aiReadings(both([], 'failed'));
    expect(broken).toMatchObject({ KAS4: { pass: false }, KAS16: { pass: false } });
    expect(broken.KX1.pass).toBe(true);
  });

  it('does not count a skipped case as passed', () => {
    const list = enough();
    list[0] = { ...(list[0] as Test), status: 'skipped' };
    expect(aiReadings(report(list)).KX1).toMatchObject({ pass: false });
  });

  it('runs the evaluation file through the seam and reads its report', () => {
    const seen: string[][] = [];
    const tenth: unknown[] = [];
    const run = (paths: string[], outFile: string) => {
      seen.push(paths);
      tenth.push(process.env.AI_EVAL_TENTH);
      writeFileSync(outFile, JSON.stringify(report(enough())));
    };
    expect(measureAi({ run }).KX1).toMatchObject({ value: 100, pass: true });
    expect(seen).toEqual([[AI_SUITE, ASSISTANT_SUITE]]);
    expect(tenth).toEqual(['1']);
    expect(process.env.AI_EVAL_TENTH).toBeUndefined();
  });

  it('throws when the run gives no report', () => {
    expect(() => measureAi({ run: () => {} })).toThrow(/no test report/);
  });
});
