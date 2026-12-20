// The pure parts of tools/kpi/k3-compare.mjs: the median, the alternating run order, the reading
// of one run, the verdict, the result object and its log row. No database and no git.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TOTAL_MAX_MS } from '../k3.mjs';
import {
  baseDir,
  buildResult,
  judge,
  median,
  noReadingRow,
  parseArgs,
  parseRun,
  Refusal,
  resolvesInside,
  resultRow,
  runOrder,
} from '../k3-compare.mjs';

describe('median', () => {
  it('is the middle value of an odd count, whatever the order', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([900, 1100, 850, 1000, 950, 1200, 870])).toBe(950);
  });

  it('is the mean of the two middle values of an even count', () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([10, 20])).toBe(15);
  });

  it('does not reorder its input and refuses no values', () => {
    const values = [3, 1, 2];
    median(values);
    expect(values).toEqual([3, 1, 2]);
    expect(() => median([])).toThrow();
  });
});

describe('runOrder', () => {
  it('alternates the order of each pair: base, branch, branch, base, base, branch, …', () => {
    expect(runOrder(3)).toEqual(['base', 'branch', 'branch', 'base', 'base', 'branch']);
    expect(runOrder(4)).toEqual([
      'base',
      'branch',
      'branch',
      'base',
      'base',
      'branch',
      'branch',
      'base',
    ]);
  });

  it('gives each tree exactly `rounds` runs', () => {
    const order = runOrder(7);
    expect(order).toHaveLength(14);
    expect(order.filter((t) => t === 'base')).toHaveLength(7);
    expect(order.filter((t) => t === 'branch')).toHaveLength(7);
  });

  it('refuses fewer than 3 rounds', () => {
    expect(() => runOrder(2)).toThrow(Refusal);
    expect(() => runOrder(0)).toThrow(Refusal);
    expect(() => runOrder(2.5)).toThrow(Refusal);
  });
});

describe('parseArgs', () => {
  it('has the defaults of the brief: 3 rounds, 5 %, no list bound, no keep', () => {
    expect(parseArgs(['--base', 'c01fc3d4'])).toEqual({
      base: 'c01fc3d4',
      rounds: 3,
      maxWorse: 5,
      listMax: null,
      keep: false,
    });
  });

  it('reads every option', () => {
    expect(
      parseArgs([
        '--base',
        'abc',
        '--rounds',
        '7',
        '--max-worse',
        '5',
        '--list-max',
        '60',
        '--keep',
      ]),
    ).toEqual({ base: 'abc', rounds: 7, maxWorse: 5, listMax: 60, keep: true });
  });

  it('refuses fewer than 3 rounds, a missing base and unknown arguments', () => {
    expect(() => parseArgs(['--base', 'abc', '--rounds', '2'])).toThrow(Refusal);
    expect(() => parseArgs(['--rounds', '7'])).toThrow(Refusal);
    expect(() => parseArgs(['--base'])).toThrow(Refusal);
    expect(() => parseArgs(['--base', 'abc', '--fast'])).toThrow(Refusal);
    expect(() => parseArgs(['--base', 'abc', '--max-worse', 'x'])).toThrow(Refusal);
  });
});

describe('parseRun', () => {
  const line = (r: object) => `k3: warmed\nK3_RESULT ${JSON.stringify(r)}\n`;

  it('reads the total and the list p95 of the result line', () => {
    expect(
      parseRun(
        line({ conditionApplied: true, listP95Ms: 33.8, totalMs: 844.9, records: 2_000_000 }),
      ),
    ).toEqual({ totalMs: 844.9, listP95Ms: 33.8 });
  });

  it('refuses a run without a result line, an unreadable one or one without the read condition', () => {
    expect(() => parseRun('k3: refused: the data set is not seeded\n')).toThrow(Refusal);
    expect(() => parseRun('K3_RESULT {not json\n')).toThrow(Refusal);
    expect(() => parseRun(line({ conditionApplied: true, listP95Ms: 30 }))).toThrow(Refusal);
    expect(() => parseRun(line({ conditionApplied: false, listP95Ms: 30, totalMs: 800 }))).toThrow(
      /WITHOUT the read condition/,
    );
    expect(() => parseRun(line({ listP95Ms: 30, totalMs: 800 }))).toThrow(Refusal);
  });
});

describe('judge', () => {
  it('is "not worse" exactly at 5 % above the base (ratio 1.05)', () => {
    expect(
      judge({ baseTotalMs: 1000, branchTotalMs: 1050, branchListP95Ms: 40, maxWorse: 5 }),
    ).toEqual({
      ratio: 1.05,
      verdict: 'not worse',
    });
    expect(
      judge({ baseTotalMs: 840, branchTotalMs: 882, branchListP95Ms: 40, maxWorse: 5 }).verdict,
    ).toBe('not worse');
  });

  it('is "worse" just above 5 %', () => {
    expect(
      judge({ baseTotalMs: 1000, branchTotalMs: 1050.1, branchListP95Ms: 40, maxWorse: 5 }),
    ).toEqual({
      ratio: 1.05,
      verdict: 'worse',
    });
    expect(
      judge({ baseTotalMs: 1000, branchTotalMs: 1100, branchListP95Ms: 40, maxWorse: 5 }).verdict,
    ).toBe('worse');
  });

  it('is "not worse" when the branch is faster', () => {
    expect(
      judge({ baseTotalMs: 1000, branchTotalMs: 900, branchListP95Ms: 40, maxWorse: 5 }),
    ).toEqual({
      ratio: 0.9,
      verdict: 'not worse',
    });
  });

  it('holds the branch list p95 to the list bound when one is given', () => {
    const at = { baseTotalMs: 1000, branchTotalMs: 1000, maxWorse: 5, listMax: 60 };
    expect(judge({ ...at, branchListP95Ms: 60 }).verdict).toBe('not worse');
    expect(judge({ ...at, branchListP95Ms: 60.1 }).verdict).toBe('worse');
    expect(judge({ ...at, branchListP95Ms: 500, listMax: null }).verdict).toBe('not worse');
  });
});

describe('the result', () => {
  const reading = (totalMs: number, listP95Ms: number) => ({ totalMs, listP95Ms });
  const result = buildResult({
    step: 'T03S30a',
    date: '2026-12-09',
    base: {
      commit: 'c01fc3d4'.padEnd(40, '0'),
      readings: [reading(900, 40), reading(1000, 44), reading(950, 42)],
    },
    branch: {
      commit: 'f'.repeat(40),
      dirty: true,
      readings: [reading(980, 41), reading(940, 43), reading(1010, 45)],
    },
    maxWorse: 5,
    listMax: 60,
  });

  it('has exactly the fields of the brief, the medians and the verdict', () => {
    expect(result).toEqual({
      step: 'T03S30a',
      date: '2026-12-09',
      base: {
        commit: 'c01fc3d4'.padEnd(40, '0'),
        readings: [reading(900, 40), reading(1000, 44), reading(950, 42)],
        medianTotalMs: 950,
        medianListP95Ms: 42,
      },
      branch: {
        commit: 'f'.repeat(40),
        dirty: true,
        readings: [reading(980, 41), reading(940, 43), reading(1010, 45)],
        medianTotalMs: 980,
        medianListP95Ms: 43,
      },
      ratio: 1.032,
      maxWorsePct: 5,
      listMaxMs: 60,
      absoluteTotalMaxMs: TOTAL_MAX_MS,
      absoluteMet: true,
      verdict: 'not worse',
    });
    expect(TOTAL_MAX_MS).toBe(1000);
  });

  it('reports the absolute 1000 ms as not met above it, without changing the verdict', () => {
    const slow = buildResult({
      step: 'T03S30a',
      date: '2026-12-09',
      base: {
        commit: 'a'.repeat(40),
        readings: [reading(1040, 40), reading(1060, 40), reading(1050, 40)],
      },
      branch: {
        commit: 'b'.repeat(40),
        dirty: false,
        readings: [reading(1030, 40), reading(1070, 40), reading(1045, 40)],
      },
      maxWorse: 5,
    });
    expect(slow.absoluteMet).toBe(false);
    expect(slow.verdict).toBe('not worse');
    expect(slow.listMaxMs).toBeNull();
  });

  it('has a log row of five columns', () => {
    const row = resultRow(result);
    expect(row).toBe(
      '| 2026-12-09 | T03S30a | K3 vs base | branch median total 980 ms, base 950 ms (ratio 1.032); list p95 median 43 ms | not worse than c01fc3d4; 3 rounds each; absolute 1000 ms met |',
    );
    expect(row.split('|')).toHaveLength(7);
  });

  it('has a "no reading" row that keeps the table intact', () => {
    const row = noReadingRow('2026-12-09', 'T03S30a', 'the record index is not ready | x\ny');
    expect(row).toBe(
      '| 2026-12-09 | T03S30a | K3 vs base | no reading: the record index is not ready / x y | |',
    );
    expect(row.split('|')).toHaveLength(7);
  });
});

describe('the base tree', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'k3-compare-test-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('lies in the temporary folder, outside the repository', () => {
    expect(baseDir('c01fc3d4', '/tmp')).toBe(join('/tmp', 'k3-base-c01fc3d4'));
    expect(baseDir('c01fc3d4').startsWith(tmpdir())).toBe(true);
  });

  it('accepts a package link that resolves inside the tree and refuses one that leaves it', () => {
    const tree = join(root, 'tree');
    const other = join(root, 'other');
    mkdirSync(join(tree, 'packages', 'db'), { recursive: true });
    mkdirSync(join(other, 'packages', 'db'), { recursive: true });
    mkdirSync(join(tree, 'node_modules'), { recursive: true });
    symlinkSync(join(tree, 'packages', 'db'), join(tree, 'node_modules', 'inside'));
    symlinkSync(join(other, 'packages', 'db'), join(tree, 'node_modules', 'outside'));
    expect(resolvesInside(join(tree, 'node_modules', 'inside'), tree)).toBe(true);
    expect(resolvesInside(join(tree, 'node_modules', 'outside'), tree)).toBe(false);
    expect(resolvesInside(join(tree, 'node_modules', 'missing'), tree)).toBe(false);
  });
});
