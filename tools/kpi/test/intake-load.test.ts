// Tests of the KIMP5 measurement (TIMPSS10): the reading from what was measured, the seconds told
// apart, and the arguments that are refused before anything is built.
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { optionsOf, partsOf, RECORDS, readingOf, STAGED, sizesOf } from '../intake-load.mjs';
import { repoRoot } from '../lib.mjs';

const MACHINE = { cpus: 4, model: 'a processor', fsync: 'off', commit: 'on' };
const measured = (over: object = {}, staged: object = {}) => ({
  ...{ records: RECORDS, later: 5_000, loadSeconds: 3_600, previewSeconds: 600 },
  ...{ waitingSeconds: 200, failedRuns: 0, wrong: [] as string[] },
  parts: { prepare: 400, import: 3_000, settle: 150, verify: 50 },
  staged: {
    ...{ rows: STAGED, firstSeconds: 30, secondSeconds: 40, failed: 0, longestMs: 0 },
    ...staged,
  },
  ...over,
});

describe('the reading', () => {
  it('meets the target at its very edge, and tells all it is made of', () => {
    const { value, pass, detail } = readingOf(measured(), MACHINE);
    expect(value).toEqual({ loadMinutes: 60, previewMinutes: 10 });
    expect(pass).toBe(true);
    for (const part of ['prepare 400 s', 'import 3000 s', 'settle 150 s', 'verify 50 s']) {
      expect(detail).toContain(part);
    }
    expect(detail).toContain('200 s waiting in the queue');
    expect(detail).toContain('4 CPUs');
    expect(detail).toContain('fsync off, synchronous_commit on');
  });

  it.each([
    ['a load a second too slow', measured({ loadSeconds: 3_601 })],
    ['a preview a second too slow', measured({ previewSeconds: 601 })],
    ['a transaction over 5 seconds', measured({}, { longestMs: 5_001 })],
    ['a run that failed beside the limit of 5 seconds', measured({}, { failed: 1 })],
    ['fewer records', measured({ records: RECORDS - 1 })],
    ['fewer staged rows', measured({}, { rows: STAGED - 1 })],
  ])('misses it with %s', (_, of) => {
    expect(readingOf(of, MACHINE).pass).toBe(false);
  });

  it('is none when the import did not write what it should', () => {
    const wrong = ['records of deals: 9, not 10'];
    expect(() => readingOf(measured({ wrong }), MACHINE)).toThrow('9, not 10');
  });
});

it('tells the seconds of a load apart by what each interval ended with, and loses none', () => {
  const marks = [
    { what: 'prepare', at: 3_000 },
    { what: 'import', at: 9_000 },
    { what: 'settle', at: 10_000 },
    { what: 'prepare', at: 12_500 },
    { what: 'import', at: 20_000 },
    { what: 'settle', at: 21_000 },
    { what: 'verify', at: 21_500 },
  ];
  const parts = partsOf(1_000, marks);
  expect(parts).toEqual({ prepare: 4.5, import: 13.5, settle: 2, verify: 0.5 });
  expect(Object.values(parts).reduce((a, b) => a + b, 0)).toBe(20.5);
});

it.each([100, 101, 1_000, RECORDS, STAGED])('shares %i rows among the three tables', (records) => {
  const sizes = sizesOf(records);
  expect(Object.values(sizes).reduce((a, b) => a + b, 0)).toBe(records);
  for (const rows of Object.values(sizes)) expect(rows).toBeGreaterThan(0);
});

describe('the command', () => {
  it('measures the whole when nothing is said', () => {
    expect(optionsOf([])).toMatchObject({ records: RECORDS, gate: false, print: false });
    expect(optionsOf(['--gate', '--step', 'TIMPSS10'])).toMatchObject({ step: 'TIMPSS10' });
  });

  it.each([
    [['--records', '1000', '--gate']],
    [['--records', '0']],
    [['--records', 'many']],
    [['--step', 'a | b']],
    [['--quick']],
  ])('refuses %j', (argv) => {
    expect(() => optionsOf(argv)).toThrow();
  });

  it('exits 2 for a trial with `--gate`, and builds nothing', () => {
    const ran = spawnSync('node', ['tools/kpi/intake-load.mjs', '--gate', '--records', '1000'], {
      ...{ cwd: repoRoot, encoding: 'utf8' },
    });
    expect(ran.status).toBe(2);
    expect(ran.stderr).toContain('--gate takes no trial');
    expect(ran.stdout).toBe('');
  });
});
