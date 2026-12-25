// `pnpm kpi:assistant` (TAS8S06r): what counts as a reading, what is an error and what the command
// writes and exits with. The run of the tests is a stand-in; a temporary folder is the repository.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KPIS, measure, parseArgs, readingOf } from '../assistant.mjs';
import { readKpi, writeReading } from '../lib.mjs';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kpi-assistant-'));
  mkdirSync(join(root, 'docs'));
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const printed = (p95Ms: unknown, queries: unknown = 50) => ({
  status: 0,
  stdout: `stdout | find.test.ts > KTAS8F\nKTAS8F_RESULT ${JSON.stringify({ p95Ms, queries })}\n\n ✓ done\n`,
});
const rows = () =>
  readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8')
    .trim()
    .split('\n')
    .slice(2);
/** The KPI most tests measure alone, so that one line is a whole run. */
const alone = { KTAS8F: KPIS.KTAS8F } as typeof KPIS;
const command = (argv: string[], result: { status: unknown; stdout: string }, kpis = alone) => {
  const run = vi.fn((_files: string[]) => result);
  const code = measure(argv, { run, kpis, root, env: { KAS_STEP: 'TX' } } as never);
  return { code, files: run.mock.calls.map(([files]) => files) };
};

describe('the table', () => {
  it('names a test file that is there and prints the line', () => {
    for (const [id, kpi] of Object.entries(KPIS)) {
      expect(existsSync(kpi.file), id).toBe(true);
      expect(readFileSync(kpi.file, 'utf8'), id).toContain(kpi.line);
      expect(kpi.target, id).not.toBe('');
    }
    expect(KPIS.KTAS8F.target).toBe('findActions at most 5 ms at p95 over all procedures');
    expect(KPIS.KAS2.target).toBe('0 of at least 10,000 generated decisions differ');
    expect(KPIS.KAS1.target).toBe(
      '100 % of all procedures give the same answer through both doors',
    );
  });
});

describe('the arguments', () => {
  it('all KPIs, or those of --only', () => {
    expect(parseArgs([])).toEqual({ gate: false, ids: Object.keys(KPIS) });
    expect(parseArgs(['--', '--gate', '--only', 'KTAS8F,KTAS8F'])).toEqual({
      gate: true,
      ids: ['KTAS8F'],
    });
    expect(parseArgs(['--only=KTAS8F'])).toEqual({ gate: false, ids: ['KTAS8F'] });
  });
  it.each([['--only'], ['--only='], ['--only', 'KTAS8F,KX'], ['--only', 'constructor'], ['--gat']])(
    'refuses %s %s',
    (...argv) => {
      expect(() => parseArgs(argv.filter((arg) => arg !== undefined))).toThrow();
    },
  );
});

describe('a reading', () => {
  it('5 ms passes, more is a miss that only --gate fails', () => {
    expect(command(['--gate'], printed(5)).code).toBe(0);
    expect(readKpi(root).KTAS8F).toEqual({
      value: 5,
      target: KPIS.KTAS8F.target,
      pass: true,
      detail: 'findActions p95 5 ms over 50 queries',
    });
    expect(command([], printed(5.001)).code).toBe(0);
    expect(readKpi(root).KTAS8F).toMatchObject({ value: 5.001, pass: false });
    expect(command(['--gate'], printed(5.001)).code).toBe(1);
    expect(rows()).toHaveLength(3);
    expect(rows()[0]).toMatch(
      /^\| \d{4}-\d\d-\d\d \| TX \| KTAS8F \| findActions p95 5 ms .* \| target met; /,
    );
    expect(rows()[1]).toContain('| target missed; ');
  });

  const good = printed(1);
  it.each([
    ['a failed test', { ...good, status: 1 }],
    ['a run that did not start', { status: 'ENOENT', stdout: '' }],
    ['no line', { status: 0, stdout: ' ✓ done\n' }],
    ['two lines', { status: 0, stdout: good.stdout + good.stdout }],
    ['a line that is not JSON', { status: 0, stdout: 'KTAS8F_RESULT {"p95Ms":\n' }],
    ['a line of null', { status: 0, stdout: 'KTAS8F_RESULT null\n' }],
    ['no number', printed('1')],
    ['a negative time', printed(-1)],
    ['too few queries', printed(1, 49)],
  ])('%s is an error, with and without --gate, and never a pass', (_name, result) => {
    writeReading('KTAS8F', { value: 1, target: 'x', pass: true }, root);
    writeReading('K1', { value: 0, pass: true }, root);
    for (const argv of [[], ['--gate']]) expect(command(argv, result).code).toBe(1);
    expect(readKpi(root).KTAS8F).toMatchObject({ value: null, pass: false });
    expect(readKpi(root).KTAS8F.detail).toMatch(/^no reading: /);
    expect(readKpi(root).K1.pass).toBe(true);
    expect(rows()[0]).toContain('| not measured; ');
    expect(readingOf(KPIS.KTAS8F, result as never).value).toBeNull();
  });
});

describe('KAS2', () => {
  const decided = (result: unknown) => ({
    status: 0,
    stdout: `KAS2_RESULT ${JSON.stringify(result)}\n`,
  });
  const only = ['--gate', '--only', 'KAS2'];

  it('passes with no wrong decision of 10,000; one wrong is a miss', () => {
    const good = command(only, decided({ cases: 10_000, wrong: 0 }), KPIS);
    expect(good).toEqual({ code: 0, files: [[KPIS.KAS2.file]] });
    expect(readKpi(root).KAS2).toEqual({
      value: 0,
      target: KPIS.KAS2.target,
      pass: true,
      detail: '0 of 10000 generated decisions differ',
    });
    const missed = decided({ cases: 12_000, wrong: 1 });
    expect(command(only, missed, KPIS).code).toBe(1);
    expect(readKpi(root).KAS2).toMatchObject({ value: 1, pass: false });
    expect(command(['--only', 'KAS2'], missed, KPIS).code).toBe(0);
  });

  it.each([
    ['too few cases', { cases: 9_999, wrong: 0 }],
    ['no count of wrong ones', { cases: 12_000 }],
    ['no count of cases', { wrong: 0 }],
    ['a text for a number', { cases: 12_000, wrong: '0' }],
    ['a negative count', { cases: 12_000, wrong: -1 }],
    ['more wrong than cases', { cases: 12_000, wrong: 12_001 }],
    ['null', null],
  ])('%s is no reading', (_name, result) => {
    expect(readingOf(KPIS.KAS2, decided(result))).toMatchObject({ value: null, pass: false });
  });

  it('is measured with the others in one run without --only', () => {
    const result = {
      status: 0,
      stdout: printed(1).stdout + decided({ cases: 12_000, wrong: 0 }).stdout + compared({}).stdout,
    };
    const { code, files } = command(['--gate'], result, KPIS);
    expect(files).toEqual([[KPIS.KTAS8F.file, KPIS.KAS2.file, KPIS.KAS1.file]]);
    expect(code).toBe(0);
    expect(readKpi(root)).toMatchObject({
      KTAS8F: { pass: true },
      KAS2: { pass: true },
      KAS1: { pass: true },
    });
  });
});

/** The line of KAS1, by default of a full run without a difference. */
const compared = (more: Record<string, unknown>) => ({
  status: 0,
  stdout: `KAS1_RESULT ${JSON.stringify({ procedures: 200, cells: 16, compared: 6000, same: 6000, ...more })}\n`,
});

describe('KAS1', () => {
  const only = ['--gate', '--only', 'KAS1'];

  it('passes with every answer the same; one difference is a miss and never reads as 100', () => {
    expect(command(only, compared({}), KPIS)).toEqual({ code: 0, files: [[KPIS.KAS1.file]] });
    expect(readKpi(root).KAS1).toEqual({
      value: 100,
      target: KPIS.KAS1.target,
      pass: true,
      detail: '6000 of 6000 answers the same: 200 procedures in 16 cells',
    });
    expect(command(only, compared({ compared: 60_000, same: 59_999 }), KPIS).code).toBe(1);
    expect(readKpi(root).KAS1).toMatchObject({ value: 99.99, pass: false });
  });

  it.each([
    ['the four cells of the normal suite', { cells: 4 }],
    ['no count of cells', { cells: undefined }],
    ['no procedure', { procedures: 0 }],
    ['fewer answers than procedures in all cells', { compared: 3199, same: 3199 }],
    ['more the same than compared', { same: 6001 }],
    ['a text for a number', { same: '6000' }],
  ])('%s is no reading', (_name, more) => {
    expect(readingOf(KPIS.KAS1, compared(more))).toMatchObject({ value: null, pass: false });
  });
});

describe('several KPIs', () => {
  it('run each test file once; one without its line does not hide the other', () => {
    const kpis = { ...alone, KZ: { ...KPIS.KTAS8F, line: 'KZ_RESULT' } } as never;
    const { code, files } = command([], printed(1), kpis);
    expect(files).toEqual([[KPIS.KTAS8F.file]]);
    expect(code).toBe(1);
    expect(readKpi(root)).toMatchObject({ KTAS8F: { pass: true }, KZ: { value: null } });
    expect(command(['--only', 'KTAS8F'], printed(1), kpis).code).toBe(0);
  });
});
