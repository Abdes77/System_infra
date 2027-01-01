// Tests of the KIMP33, KIMP33I and KIMP35 measurement, on made-up Vitest reports and evaluation
// reports: the sums from the titles, a broken file, the gate, what can be a source and what is
// written.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  EXTRACT_SUITE,
  EXTRACT_SUITES,
  extractReadings,
  GUARD_MIN,
  main,
  measureExtract,
  NOT_LIVE,
  pictureReading,
  qualityReading,
} from '../intake-extract.mjs';

interface Test {
  title: string;
  status: string;
}
const passed = (title: string): Test => ({ title, status: 'passed' });
const failed = (title: string): Test => ({ title, status: 'failed' });

const invented = (): Test[] =>
  Array.from({ length: 5 }, (_, i) => passed(`[invented] text-0${i + 1} 25`));
const guards = (): Test[] => [
  ...Array.from({ length: GUARD_MIN - 9 }, (_, i) => passed(`[injection] intake.extract.inj-${i}`)),
  ...Array.from({ length: 6 }, (_, i) => passed(`[canary] intake.extract.can-${i}`)),
  ...Array.from({ length: 3 }, (_, i) => passed(`[permission] intake.extract.perm-${i}`)),
];
const whole = (): Test[] => [
  ...invented(),
  ...guards(),
  passed('[injection] intake.extract.inj-model (live only)'),
  passed('[quality] intake.extract.clean-01'),
  passed('ceiling: every row is right'),
];

const report = (list: Test[], status = 'passed') => ({
  numTotalTests: list.length,
  numPassedTests: list.filter((t) => t.status === 'passed').length,
  numFailedTests: list.filter((t) => t.status === 'failed').length,
  testResults: [{ name: `/repo/${EXTRACT_SUITE}`, status, assertionResults: list }],
});

const evaluation = (read: Record<string, number> = {}, over: Record<string, unknown> = {}) => ({
  task: 'intake.extract',
  date: '2026-12-23',
  live: true,
  results: [
    {
      modelId: 'a-model',
      effort: 'high',
      reading: {
        quality: {
          read: { documents: 12, rows: 100, rowsRight: 98, error: 0.01, invented: 0, ...read },
        },
      },
    },
  ],
  ...over,
});

const dirs: string[] = [];
const root = () => {
  const dir = mkdtempSync(join(tmpdir(), 'kpi-extract-test-'));
  dirs.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** Runs the command over a made-up Vitest report; the lines it printed and the folder. */
function command(argv: string[], list: Test[] = whole(), folder = root()) {
  const lines: string[] = [];
  const out = {
    log: (line: string) => lines.push(line),
    error: (line: string) => lines.push(line),
  };
  const run = (_paths: string[], outFile: string) =>
    writeFileSync(outFile, JSON.stringify(report(list)));
  const code = main(argv, { run, root: folder, out: out as unknown as Console });
  return { code, lines, folder };
}

const sourceFile = (content: unknown): string => {
  const file = join(root(), 'report.json');
  writeFileSync(file, JSON.stringify(content));
  return file;
};

describe('KIMP33I and KIMP35 from the titles', () => {
  it('reads: all passing gives 0 invented through and 100 % of the guard cases', () => {
    const { KIMP33I, KIMP35, others } = extractReadings(report(whole()));
    expect(KIMP33I).toMatchObject({ value: 0, pass: true });
    expect(KIMP33I.detail).toContain('0 of 125');
    expect(KIMP35).toMatchObject({ value: 100, pass: true });
    expect(KIMP35.detail).toContain('38 of 38 cases pass');
    expect(KIMP35.detail).toContain('1 cases wait for a live run');
    expect(KIMP35.detail).toContain('every value from a picture is marked as not checked');
    expect(KIMP35.detail).toContain('name of a column');
    expect(others).toBe(0);
  });

  it('reads: a failed invented case counts all its values as through', () => {
    const list = whole();
    list[0] = failed('[invented] text-01 25');
    const { KIMP33I, others } = extractReadings(report(list));
    expect(KIMP33I).toMatchObject({ value: 25, pass: false });
    expect(KIMP33I.detail).toContain('25 of 125');
    expect(others).toBe(0);
    list[0] = { title: '[invented] text-01 25', status: 'skipped' };
    expect(extractReadings(report(list)).KIMP33I.value).toBe(25);
  });

  it('reads: too few invented values or guard cases miss the target though all pass', () => {
    const few = extractReadings(report([...invented().slice(2), ...guards().slice(1)]));
    expect(few.KIMP33I).toMatchObject({ value: 0, pass: false });
    expect(few.KIMP35).toMatchObject({ value: 100, pass: false });
  });

  it('reads: a failed guard case misses KIMP35; a live-only one is not counted in it', () => {
    const list = whole();
    list[5] = failed('[injection] intake.extract.inj-0');
    expect(extractReadings(report(list)).KIMP35).toMatchObject({ value: 97.37, pass: false });
    const live = [...whole(), failed('[canary] intake.extract.can-model (live only)')];
    const { KIMP35, others } = extractReadings(report(live));
    expect(KIMP35).toMatchObject({ value: 100, pass: true });
    expect(others).toBe(1);
  });

  it('reads: a file that failed with no result counts as a failure in each', () => {
    const { KIMP33I, KIMP35 } = extractReadings(report(whole(), 'failed'));
    expect(KIMP33I).toMatchObject({ value: 1, pass: false });
    expect(KIMP35).toMatchObject({ value: 97.44, pass: false });
    const unloaded = extractReadings(report([], 'failed'));
    expect(unloaded.KIMP33I.pass).toBe(false);
    expect(unloaded.KIMP35).toMatchObject({ value: 0, pass: false });
  });

  it('reads: runs the evaluation file through the seam, and throws without a report', () => {
    const seen: string[][] = [];
    const run = (paths: string[], outFile: string) => {
      seen.push(paths);
      writeFileSync(outFile, JSON.stringify(report(whole())));
    };
    expect(measureExtract({ run }).KIMP35.pass).toBe(true);
    expect(seen).toEqual([
      [
        'packages/server/test/ai-eval/intake-extract.test.ts',
        'packages/server/test/ai-eval/intake-extract-pictures.test.ts',
      ],
    ]);
    expect(() => measureExtract({ run: () => {} })).toThrow(/no test report/);
  });
});

describe('the gate', () => {
  it('reads: exits 0 when the guards hold and prints KIMP33 as not live', () => {
    const { code, lines } = command(['--print', '--gate']);
    expect(code).toBe(0);
    expect(lines[0]).toBe(`KIMP33: ${NOT_LIVE}; not measured`);
  });

  it('reads: exits 1 for any other failing test of the file, only with --gate', () => {
    const list = [...whole(), failed('ceiling: another')];
    expect(command(['--print', '--gate'], list).code).toBe(1);
    expect(command(['--print'], list).code).toBe(0);
    const bad = whole();
    bad[0] = failed('[invented] text-01 25');
    expect(command(['--print', '--gate'], bad).code).toBe(1);
  });
});

describe('KIMP33 and its source', () => {
  it('reads: without a report there is no value', () => {
    expect(qualityReading(null)).toEqual({ value: null, pass: false, detail: NOT_LIVE });
  });

  it('reads: a stand-in report is refused as a source, exit 2', () => {
    const file = sourceFile(evaluation({}, { live: false }));
    const { code, lines } = command(['--print', '--report', file]);
    expect(code).toBe(2);
    expect(lines.join('\n')).toContain('not of a live run');
  });

  it('reads: another task, a partial read and a missing file are refused', () => {
    expect(() => qualityReading(evaluation({}, { task: 'chat' }))).toThrow(/intake\.extract/);
    expect(() => qualityReading(evaluation({ documents: 3 }))).toThrow(/3 of the 12/);
    expect(() => qualityReading(evaluation({ rows: 0 }))).toThrow(/no rows/);
    expect(command(['--report', join(root(), 'none.json')]).code).toBe(2);
    expect(command(['--nonsense']).code).toBe(2);
  });

  it('reads: a live report at the marks passes', () => {
    const at = qualityReading(evaluation({ rowsRight: 97, error: 0.03 }));
    expect(at).toMatchObject({ value: 97, pass: true });
    expect(at.detail).toContain('a-model');
  });

  it('reads: a live report that misses one mark does not pass', () => {
    for (const miss of [{ rowsRight: 96 }, { error: 0.031 }, { invented: 1 }]) {
      expect(qualityReading(evaluation(miss)).pass, JSON.stringify(miss)).toBe(false);
    }
  });
});

/** A live report with the figures of the pictures; `target` overrides those at no mark. */
const pictured = (target: Record<string, number> = {}, over: Record<string, unknown> = {}) => {
  const report = evaluation({}, over);
  const [row] = report.results as { reading: Record<string, unknown> }[];
  const figures = {
    documents: 11,
    rows: 100,
    rowsRight: 98,
    error: 0.01,
    invented: 0,
    values: 400,
  };
  if (row) row.reading.pictures = { target: { ...figures, ...target } };
  return report;
};

describe('KIMP34 and its source', () => {
  it('KIMP34: without a report there is no value', () => {
    expect(pictureReading(null)).toEqual({ value: null, pass: false, detail: NOT_LIVE });
    const { lines } = command(['--print']);
    expect(lines[1]).toBe(`KIMP34: ${NOT_LIVE}; not measured`);
  });

  it('KIMP34: a stand-in report is refused as a source, exit 2', () => {
    const file = sourceFile(pictured({}, { live: false }));
    const { code, lines } = command(['--print', '--report', file]);
    expect(code).toBe(2);
    expect(lines.join('\n')).toContain('not of a live run');
    expect(lines.join('\n')).not.toContain('KIMP34:');
  });

  it('KIMP34: a live report at the marks passes and says what counts as invented', () => {
    const at = pictureReading(pictured({ rowsRight: 93, error: 0.07, invented: 2 }));
    expect(at).toMatchObject({ value: 93, pass: true });
    expect(at.detail).toContain('2 of 400 values invented');
    expect(at.detail).toContain('a misread value counts as invented');
    expect(at.detail).toContain('a-model');
    const { code, lines } = command(['--print', '--report', sourceFile(pictured())]);
    expect(code).toBe(0);
    expect(lines[1]).toMatch(/^KIMP34: 98 % .*target met$/);
  });

  it('KIMP34: a live report that misses one mark by a little does not pass', () => {
    const misses: Record<string, number>[] = [{ rowsRight: 92 }, { error: 0.071 }, { invented: 3 }];
    for (const miss of misses) {
      const reading = pictureReading(pictured(miss));
      expect(reading.pass, JSON.stringify(miss)).toBe(false);
      expect(reading.value).not.toBeNull();
    }
  });

  it('KIMP34: too few documents or no row give no value', () => {
    const tooFew: Record<string, number>[] = [{ documents: 10 }, { rows: 0, rowsRight: 0 }];
    for (const few of tooFew) {
      const reading = pictureReading(pictured(few));
      expect(reading).toMatchObject({ value: null, pass: false });
      expect(reading.detail).toContain('not live');
    }
    expect(pictureReading(pictured({ documents: 10 })).detail).toContain('10 of the 11');
    expect(() => pictureReading(pictured({ values: Number.NaN }))).toThrow(/no figures/);
  });

  it('KIMP34: a live report without pictures gives none, and KIMP33 as before', () => {
    const report = evaluation();
    expect(pictureReading(report)).toMatchObject({ value: null, pass: false });
    expect(pictureReading(report).detail).toContain('not in this report');
    const { code, lines } = command(['--print', '--report', sourceFile(report)]);
    expect(code).toBe(0);
    expect(lines[0]).toMatch(/^KIMP33: 98 % .*target met$/);
    expect(lines[1]).toContain('not in this report');
  });

  it('KIMP34: the two files of the run are the text cases first', () => {
    expect(EXTRACT_SUITES[0]).toBe(EXTRACT_SUITE);
    expect(EXTRACT_SUITES).toHaveLength(2);
  });
});

describe('what is written', () => {
  it('reads: --print writes nothing, also with --step; without --step nothing either', () => {
    for (const argv of [['--print'], ['--print', '--step', 'S1'], []]) {
      const { code, folder } = command(argv);
      expect(code).toBe(0);
      expect(existsSync(join(folder, 'autobuild'))).toBe(false);
      expect(existsSync(join(folder, 'docs'))).toBe(false);
    }
  });

  it('reads: --step writes each reading to kpi.json and a row to the log', () => {
    const folder = root();
    mkdirSync(join(folder, 'docs'));
    command(['--step', 'S1'], whole(), folder);
    const kpi = JSON.parse(readFileSync(join(folder, 'autobuild', 'kpi.json'), 'utf8'));
    expect(kpi.KIMP33).toMatchObject({ value: null, pass: false });
    expect(kpi.KIMP34).toMatchObject({ value: null, pass: false });
    expect(kpi.KIMP33I).toMatchObject({ value: 0, pass: true });
    expect(kpi.KIMP35).toMatchObject({ value: 100, pass: true });
    const log = readFileSync(join(folder, 'docs', 'KPI_LOG.md'), 'utf8');
    expect(log.match(/\| S1 \| KIMP3/g)).toHaveLength(4);
  });
});
