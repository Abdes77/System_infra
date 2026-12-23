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
const command = (argv: string[], result: { status: unknown; stdout: string }, kpis = KPIS) => {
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

describe('several KPIs', () => {
  it('run each test file once; one without its line does not hide the other', () => {
    const kpis = { ...KPIS, KZ: { ...KPIS.KTAS8F, line: 'KZ_RESULT' } } as never;
    const { code, files } = command([], printed(1), kpis);
    expect(files).toEqual([[KPIS.KTAS8F.file]]);
    expect(code).toBe(1);
    expect(readKpi(root)).toMatchObject({ KTAS8F: { pass: true }, KZ: { value: null } });
    expect(command(['--only', 'KTAS8F'], printed(1), kpis).code).toBe(0);
  });
});
