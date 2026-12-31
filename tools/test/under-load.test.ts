// tools/test/under-load.mjs: the verdict on one run and the escaping of the test name, with small
// fake vitest JSON reports; the real suite is never started here.
import { describe, expect, it } from 'vitest';
import { escapeRegex, judge, LIMIT_MS, parseArgs, summary } from './under-load.mjs';

type Status = 'passed' | 'failed' | 'skipped' | 'pending' | 'todo';
const NAME = 'email the admins of the tenant, and nobody else, once per event';

const test = (title: string, status: Status = 'passed', duration = 300) => ({
  ancestorTitles: ['the outbox handlers'],
  fullName: `the outbox handlers ${title}`,
  title,
  status,
  duration,
  failureMessages: [],
});
const report = (...tests: ReturnType<typeof test>[]) => ({
  numTotalTests: tests.length,
  testResults: [
    {
      name: '/repo/x.test.ts',
      startTime: 1000,
      endTime: 9000,
      status: 'passed',
      assertionResults: tests,
    },
  ],
});

describe('judge: one target run', () => {
  it('counts one passed match below 5,000 ms beside skipped tests', () => {
    const verdict = judge(
      report(test('refuse an event', 'skipped', 0), test(NAME, 'passed', 4999.9)),
      NAME,
      0,
    );
    expect(verdict).toMatchObject({
      counted: true,
      duration: 4999.9,
      endTime: 9000,
    });
  });

  it('fails a run whose test is missing', () => {
    expect(judge(report(test('another one', 'skipped', 0)), NAME, 0)).toMatchObject({
      counted: false,
      reason: expect.stringMatching(/no test named/),
    });
  });

  it('fails a run with no report', () => {
    expect(judge(null, NAME, 1)).toMatchObject({
      counted: false,
      reason: 'no JSON report',
    });
  });

  it('fails a run with two matching tests', () => {
    expect(judge(report(test(NAME), test(`${NAME} again`)), NAME, 0)).toMatchObject({
      counted: false,
      reason: expect.stringMatching(/^2 tests named/),
    });
  });

  it('fails a run in which another test ran, passed or failed', () => {
    for (const status of ['passed', 'failed'] as const) {
      expect(judge(report(test(NAME), test('another one', status)), NAME, 0)).toMatchObject({
        counted: false,
        reason: expect.stringMatching(/another test ran/),
      });
    }
  });

  it('fails a run whose test was skipped, pending or todo', () => {
    for (const status of ['skipped', 'pending', 'todo'] as const) {
      expect(judge(report(test(NAME, status, 0)), NAME, 0)).toMatchObject({
        counted: false,
        reason: `the test is ${status}`,
      });
    }
  });

  it('fails a run whose test failed', () => {
    expect(judge(report(test(NAME, 'failed', 120)), NAME, 1)).toMatchObject({
      counted: false,
      reason: 'the test is failed',
      duration: 120,
    });
  });

  it('fails a run of 5,000 ms or more', () => {
    expect(LIMIT_MS).toBe(5000);
    for (const ms of [5000, 5000.1, 7200]) {
      expect(judge(report(test(NAME, 'passed', ms)), NAME, 0)).toMatchObject({
        counted: false,
        reason: expect.stringMatching(/5000 or more/),
        duration: ms,
      });
    }
  });

  it('fails a run whose vitest exited non-zero though the test passed', () => {
    expect(judge(report(test(NAME)), NAME, 1)).toMatchObject({
      counted: false,
      reason: 'vitest exited 1',
    });
  });

  it('matches the full name built from the titles when the report has none', () => {
    const { fullName: _, ...plain } = test(NAME);
    expect(
      judge({ testResults: [{ endTime: 1, assertionResults: [plain] }] }, NAME, 0),
    ).toMatchObject({ counted: true });
  });
});

describe('escapeRegex: the name given to vitest -t', () => {
  it('matches the name itself and nothing wider', () => {
    const names = [
      'nor through the union of several roles',
      NAME,
      'a (b) [c] {d} e.f g*h i+j k?l m^n o$p q|r s\\t u/v w-x',
    ];
    for (const name of names) {
      const re = new RegExp(escapeRegex(name));
      expect(re.test(`suite ${name} tail`)).toBe(true);
      expect(new RegExp(escapeRegex(name), 'u').test(name)).toBe(true);
    }
    expect(new RegExp(escapeRegex('a.b')).test('axb')).toBe(false);
    expect(new RegExp(escapeRegex('x (property)')).test('x property')).toBe(false);
    expect(escapeRegex('a (b)')).toBe('a \\(b\\)');
  });
});

describe('summary and arguments', () => {
  it('prints passed of n with the max and median of the measured durations', () => {
    const verdicts = [
      { counted: true, reason: 'passed', duration: 900, endTime: 1 },
      { counted: false, reason: 'x', duration: 5100, endTime: 1 },
      { counted: true, reason: 'passed', duration: 1000.4, endTime: 1 },
      {
        counted: false,
        reason: 'no JSON report',
        duration: null,
        endTime: null,
      },
    ];
    expect(summary('a.test.ts', 'n', verdicts)).toBe(
      'under-load: a.test.ts "n": 2/4 passed, max 5100 ms, median 1000 ms',
    );
  });

  it('takes --runs, --file and --name, and refuses anything else', () => {
    expect(parseArgs(['--runs', '20', '--file', 'f.test.ts', '--name', 'n'])).toEqual({
      runs: 20,
      file: 'f.test.ts',
      name: 'n',
      limitMs: 5000,
    });
    expect(() => parseArgs(['--runs', '0', '--file', 'f', '--name', 'n'])).toThrow(/runs/);
    expect(() => parseArgs(['--file', 'f', '--name', 'n', '--timeout', '9'])).toThrow(/unknown/);
    expect(() => parseArgs(['--runs', '2', '--file', 'f'])).toThrow(/required/);
  });

  it('has the default limit and parses --limit-ms', () => {
    expect(LIMIT_MS).toBe(5000);
    const base = ['--runs', '3', '--file', 'f', '--name', 'n'];
    expect(parseArgs(base).limitMs).toBe(LIMIT_MS);
    expect(parseArgs([...base, '--limit-ms', '90000'])).toMatchObject({
      runs: 3,
      limitMs: 90000,
    });
  });

  it('refuses a --limit-ms that is not a whole number above 0', () => {
    const base = ['--runs', '3', '--file', 'f', '--name', 'n'];
    for (const bad of ['0', '-1', '1.5', 'abc', '']) {
      expect(() => parseArgs([...base, '--limit-ms', bad])).toThrow(/limit-ms/);
    }
    expect(() => parseArgs([...base, '--limit-ms'])).toThrow(/unknown or incomplete/);
  });
});

describe('judge: a given limit', () => {
  it('counts a run below the limit and not one at or over it', () => {
    const run = (ms: number, limit: number) =>
      judge(report(test(NAME, 'passed', ms)), NAME, 0, limit);
    expect(run(5000, 90000)).toMatchObject({ counted: true });
    expect(run(89999, 90000)).toMatchObject({ counted: true });
    expect(run(90000, 90000)).toMatchObject({
      counted: false,
      reason: expect.stringMatching(/90000 or more/),
    });
    expect(run(4000, 3000)).toMatchObject({ counted: false });
  });
});
