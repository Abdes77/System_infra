// Tests of tools/kpi/intake.ts with made-up scores against a temporary root: what it prints and
// writes, which misses fail its gate and which flags it takes.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS } from '../../../packages/intake/test/score.ts';
import { run, type Scores } from '../intake.ts';
import { readKpi, writeReading } from '../lib.mjs';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'intake-test-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const kinds = (share: number) => ({ columns: 100, right: share, share });
const mapping = () => ({
  withField: 100,
  right: 70,
  wrong: 1,
  rightShare: 70,
  wrongShare: 1,
  tables: 10,
  typeRight: 9,
  typeShare: 90,
});
const good = (): Scores => ({
  kinds: { all: kinds(97), heldOut: kinds(96) },
  mapping: { all: mapping(), heldOut: mapping(), fresh: mapping() },
  generated: { rows: 5000, tables: 2000, exceptions: 0, badShapes: 0 },
});
const changed = (change: (scores: Scores) => void): Scores => {
  const scores = good();
  change(scores);
  return scores;
};

const call = (argv: string[], scores: Scores = good()) => {
  const lines: string[] = [];
  const code = run(argv, { scores: () => scores, root, out: (line) => lines.push(line) });
  return { code, lines };
};
const logRows = () =>
  readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .slice(2);

describe('tools/kpi/intake.ts', () => {
  it('print: a line per KPI, the misses and the readings, and no file written', () => {
    const scores = changed((s) => {
      s.mapping.fresh.rightShare = 33.3;
    });
    const { code, lines } = call(['--print'], scores);
    expect(code).toBe(0);
    expect(lines.map((line) => line.split(':')[0])).toEqual([
      'KIMP2a',
      'KIMP2b',
      'KIMP2b fresh tables',
      'KIMP9',
      'MISSED KIMP2b fresh right',
      expect.stringContaining('READINGS {'),
    ]);
    expect(lines[4]).toBe('MISSED KIMP2b fresh right: 33.3 %, limit 60 %');
    expect(JSON.parse((lines.at(-1) as string).slice('READINGS '.length))).toEqual({
      KIMP2a: 97,
      KIMP2aHeldOut: 96,
      KIMP2b: { right: 70, wrong: 1, type: 90 },
      KIMP2bHeldOut: { right: 70, wrong: 1, type: 90 },
      KIMP2bFresh: { right: 33.3, wrong: 1, type: 90 },
      KIMP9: 0,
    });
    expect(readdirSync(root)).toEqual([]);
    // `--print` writes nothing, also beside `--step`.
    expect(call(['--print', '--step', 'S1']).code).toBe(0);
    expect(readdirSync(root)).toEqual([]);
  });

  it('write: three entries and three rows, the other entries kept', () => {
    writeReading('K1', { value: 0, pass: true }, root);
    expect(call(['--step', 'TIMPKS11']).code).toBe(0);
    const kpi = readKpi(root);
    expect(Object.keys(kpi).sort()).toEqual(['K1', 'KIMP2a', 'KIMP2b', 'KIMP9']);
    expect(kpi.KIMP2a).toMatchObject({ value: 97, pass: true });
    expect(kpi.KIMP2b).toMatchObject({ value: { right: 70, wrong: 1, type: 90 }, pass: true });
    expect(kpi.KIMP2b.detail).toContain('held-out: right 70 %');
    expect(kpi.KIMP2b.detail).toContain('fresh: right 70 %');
    expect(kpi.KIMP2b.detail).toContain('limits of O1 chosen with the held-out figures in view');
    expect(kpi.KIMP9).toMatchObject({ value: 0, pass: true });
    const rows = logRows();
    expect(rows).toHaveLength(3);
    for (const [at, name] of ['KIMP2a', 'KIMP2b', 'KIMP9'].entries()) {
      expect(rows[at]).toMatch(
        new RegExp(
          `^\\| \\d{4}-\\d{2}-\\d{2} \\| TIMPKS11 \\| ${name} \\| [^|]+ \\| met; [^|]+\\|$`,
        ),
      );
    }
  });

  it('write: KIMP2b carries both fresh readings with their limits, and how the pair was chosen', () => {
    const limits = { right: LIMITS.right, wrong: LIMITS.wrong, type: LIMITS.type };
    const reading = (right: number, wrong: number, type: number) =>
      `gave right fields ${right} % (limit: at least ${limits.right} %), ` +
      `wrong fields ${wrong} % (limit: at most ${limits.wrong} %), ` +
      `right types ${type} % (limit: at least ${limits.type} %)`;
    const missed = changed((s) => {
      s.mapping.fresh = { ...s.mapping.fresh, rightShare: 49.2, wrongShare: 1.6, typeShare: 66.6 };
    });
    for (const scores of [good(), missed]) {
      call(['--step', 'S1'], scores);
      const { KIMP2a, KIMP2b, KIMP9 } = readKpi(root);
      expect(KIMP2b.pass).toBe(scores !== missed);
      for (const text of [
        `0.5 and 0.1 ${reading(33.3, 1.6, 47.6)}`,
        `0.45 and 0.05, kept, ${reading(49.2, 1.6, 66.6)}`,
        'Both pairs of limits were fixed before the fresh tables were measured and the better of ' +
          'the two was kept, so their figure is slightly favourable.',
      ]) {
        expect(KIMP2b.detail).toContain(text);
        expect(logRows().at(-2)).toContain(text);
      }
      expect(KIMP2b.detail).not.toMatch(/[|\n]/);
      expect(`${KIMP2a.detail}${KIMP9.detail}`).not.toContain('favourable');
    }
  });

  it('write: a missed type and a missed fresh figure each give pass false', () => {
    const cases: [(s: Scores) => void, string][] = [
      [(s) => (s.mapping.all.typeShare = 79.9), 'KIMP2b all type: 79.9 %'],
      [(s) => (s.mapping.heldOut.typeShare = 66.6), 'KIMP2b held-out type: 66.6 %'],
      [(s) => (s.mapping.fresh.typeShare = 47.6), 'KIMP2b fresh type: 47.6 %'],
      [(s) => (s.mapping.fresh.rightShare = 33.3), 'KIMP2b fresh right: 33.3 %'],
      [(s) => (s.mapping.fresh.wrongShare = 2.1), 'KIMP2b fresh wrong: 2.1 %'],
    ];
    for (const [change, missed] of cases) {
      call(['--step', 'S1'], changed(change));
      const { KIMP2b, KIMP2a } = readKpi(root);
      expect(KIMP2b.pass, missed).toBe(false);
      expect(KIMP2b.detail).toContain(missed);
      expect(KIMP2a.pass).toBe(true);
      expect(logRows().at(-2)).toContain('| missed; ');
    }
  });

  it('gate: each figure that may not be missed fails it, on each set', () => {
    const cases: ((s: Scores) => void)[] = [
      (s) => (s.kinds.all.share = LIMITS.kinds - 0.1),
      (s) => (s.kinds.heldOut.share = LIMITS.kinds - 0.1),
      (s) => (s.mapping.all.wrongShare = LIMITS.wrong + 0.1),
      (s) => (s.mapping.heldOut.wrongShare = LIMITS.wrong + 0.1),
      (s) => (s.mapping.fresh.wrongShare = LIMITS.wrong + 0.1),
      (s) => (s.mapping.all.rightShare = LIMITS.right - 0.1),
      (s) => (s.mapping.heldOut.rightShare = LIMITS.right - 0.1),
      (s) => (s.generated.exceptions = 1),
      (s) => (s.generated.badShapes = 1),
    ];
    for (const change of cases) {
      const scores = changed(change);
      const { code, lines } = call(['--print', '--gate'], scores);
      expect(code, String(change)).toBe(1);
      expect(lines.filter((line) => line.startsWith('MISSED '))).toHaveLength(1);
      expect(call(['--print'], scores).code).toBe(0);
    }
  });

  it('gate: a missed type on any set and missed fresh right fields are only printed', () => {
    expect(call(['--gate']).code).toBe(0);
    const cases: ((s: Scores) => void)[] = [
      (s) => (s.mapping.all.typeShare = LIMITS.type - 0.1),
      (s) => (s.mapping.heldOut.typeShare = LIMITS.type - 0.1),
      (s) => (s.mapping.fresh.typeShare = LIMITS.type - 0.1),
      (s) => (s.mapping.fresh.rightShare = LIMITS.right - 0.1),
    ];
    for (const change of cases) {
      const { code, lines } = call(['--print', '--gate'], changed(change));
      expect(code, String(change)).toBe(0);
      expect(lines.filter((line) => line.startsWith('MISSED KIMP2b '))).toHaveLength(1);
    }
  });

  it('flags: an unknown flag and --step without a value exit 2 and write nothing', () => {
    for (const argv of [['--nope'], ['--step'], ['--step', '--gate'], ['--step', 'S1', 'x']]) {
      expect(call(argv).code, argv.join(' ')).toBe(2);
    }
    expect(existsSync(join(root, 'autobuild'))).toBe(false);
    expect(readdirSync(root)).toEqual([]);
  });
});
