// KWS12 in small (tools/kpi/sites/kws12.mjs): 10,000 page views of 20 companies go through the real
// queue, running jobs are killed, strangers flood, and every view must be in exactly one visit. Then
// one view is folded again, and the command must end with 1. Before that the pure parts: what a turn
// of a company is, the verdict with each target missed alone, and what stops a run.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { repoRoot } from '../lib.mjs';
import { enoughDisk, freeOf, parseArgs, verdictOf } from '../sites/kws12.mjs';
import { type FoldRun, rank, timesOf, turnsOf } from '../sites/kws12-plan.ts';
import { CEILING, type Judged, mustBeExact, together } from '../sites/kws12-truth.ts';

const judged = (over: Partial<Judged> = {}): Judged => ({
  input: 10,
  visits: 4,
  sums: 6,
  views: 9,
  dropped: { rate: 1 },
  wrong: { visits: 0, sums: 0, audit: 0 },
  examples: [],
  most: 3,
  full: 1,
  ...over,
});

describe('the count', () => {
  it('ends the run for a wrong visit, a wrong sum, a wrong audit row, and a sum above the ceiling', () => {
    expect(() => mustBeExact(judged({ most: CEILING }))).not.toThrow();
    expect(() => mustBeExact(judged({ most: CEILING + 1 }))).toThrow(/204 rows .* ceiling is 203/);
    for (const key of ['visits', 'sums', 'audit'] as const) {
      const wrong = { visits: 0, sums: 0, audit: 0, [key]: 1 };
      expect(() => mustBeExact(judged({ wrong }))).toThrow(/not every page view was counted/);
    }
  });

  it('adds the parts of the companies and keeps what is wrong in any of them', () => {
    const bad = { wrong: { visits: 1, sums: 0, audit: 2 }, examples: ['visit of a'], most: 7 };
    const all = together([judged(), judged({ ...bad, dropped: { rate: 2, old: 1 } })]);
    expect(all).toMatchObject({ input: 20, visits: 8, sums: 12, views: 18, most: 7, full: 2 });
    expect(all.dropped).toEqual({ rate: 3, old: 1 });
    expect(all.wrong).toEqual(bad.wrong);
    expect(all.examples).toEqual(['visit of a']);
  });
});

describe('a company and tick', () => {
  const run = (over: Partial<FoldRun>): FoldRun => ({
    tenant: 'a',
    queued: 0,
    start: 100,
    end: 200,
    again: false,
    ...over,
  });

  it('lasts from its tick until nothing is left, over more runs and a killed one', () => {
    const { turns, open } = turnsOf(
      [
        run({ queued: 250, start: 300, end: 450, again: true }),
        run({ start: 100, end: null }),
        run({ tenant: 'b', queued: 50, start: 120, end: 130 }),
        run({ queued: 500, start: 510, end: 600 }),
        run({ queued: 1_000, start: 1_100, end: 1_150 }),
      ],
      [
        { due: 900, claimed: 990 },
        { due: 20, claimed: 40 },
      ],
    );
    expect(open).toEqual([]);
    expect(turns).toEqual([
      {
        tenant: 'b',
        tick: 20,
        queued: 50,
        start: 120,
        end: 130,
        worked: 10,
        runs: 1,
        killed: false,
      },
      { tenant: 'a', tick: 0, queued: 0, start: 100, end: 600, worked: 240, runs: 3, killed: true },
      {
        tenant: 'a',
        tick: 900,
        queued: 1_000,
        start: 1_100,
        end: 1_150,
        worked: 50,
        runs: 1,
        killed: false,
      },
    ]);
  });

  it('goes on while another job of the company finds it at work, and is not cut short by that one', () => {
    const long = [
      run({ start: 100, end: 1_000, again: true }),
      run({ queued: 300, start: 310, end: 312 }),
      run({ queued: 1_001, start: 1_010, end: 1_500 }),
      run({ queued: 1_400, start: 1_450, end: 1_900 }),
    ];
    const { turns, open } = turnsOf(long, [{ due: 0, claimed: 0 }]);
    expect(open).toEqual([]);
    expect(turns).toMatchObject([{ tick: 0, start: 100, end: 1_900, runs: 4 }]);
    expect(turnsOf(long.slice(0, 2), []).open).toEqual(['a']);
  });

  it('is open when its last run was killed or asked for another', () => {
    expect(turnsOf([run({ end: null }), run({ tenant: 'b', again: true })], [])).toEqual({
      turns: [],
      open: ['a', 'b'],
    });
  });

  it('is ranked by the nearest value', () => {
    const hundred = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(timesOf(hundred)).toEqual({ n: 100, p50: 50, p95: 95, max: 100 });
    expect(rank([], 0.95)).toBeNull();
  });
});

describe('the verdict', () => {
  const times = (p95: number | null) => ({ n: 1, p50: p95, p95, max: p95 });
  const measured = (waited = 5_000, worked = 5_000, beside: number | null = 900) => ({
    turns: {
      all: { waited: times(waited), worked: times(worked), queueing: times(1), began: times(1) },
      steady: { waited: times(1) },
      besideFlood: { waited: times(1) },
      othersSteady: times(1),
      othersBesideFlood: times(1),
    },
    probes: { steady: times(beside), storm: times(1), killing: times(1), without: times(400) },
    judged: judged(),
    kills: { jobs: 200, inside: 90 },
    door: { strangers: { written: 5, sent: 5 } },
    changes: times(1),
    asked: {
      beside: times(1),
      steady: times(1),
      alone: { tenants: 5_000, took: [900, 2_000, 1_000] },
    },
    hourly: { runs: times(1) },
    ticks: { n: 1, questions: 4, claimed: times(1) },
    fsync: 'off',
    jobsPerSecond: { storm: 4 },
    busy: { storm: 20 },
    seconds: { storm: 1, all: 2 },
  });

  it('passes at the limits and misses each alone', () => {
    expect(verdictOf(measured())).toMatchObject({ pass: true, value: { waitedP95Ms: 5_000 } });
    expect(verdictOf(measured()).detail).toContain('so 50000 can be asked before');
    const waited = verdictOf(measured(5_001));
    expect(waited.pass).toBe(false);
    expect(waited.reading).toMatch(/from the tick \(NOT MET\), .* of work \(met\)/);
    const worked = verdictOf(measured(5_000, 5_001));
    expect(worked.pass).toBe(false);
    expect(worked.reading).toMatch(/from the tick \(met\), .* of work \(NOT MET\)/);
    const automation = verdictOf(measured(5_000, 5_000, 901));
    expect(automation.pass).toBe(false);
    expect(automation.detail).toContain('NOT MET');
    expect(verdictOf(measured(5_000, 5_000, null)).pass).toBe(false);
  });

  it('asks for the disk first', () => {
    expect(enoughDisk(10_000_000, 40 * 1024 ** 3)).toMatch(/need 29\.9 GB of disk, 40\.0 GB are/);
    expect(() => enoughDisk(10_000_000, 20 * 1024 ** 3)).toThrow(/^not enough disk: /);
  });

  it('goes on where the folder of the database is not on this machine, and says so', async () => {
    // As on GitHub, where PostgreSQL runs in a container and says "/var/lib/postgresql/data".
    expect(await freeOf(join(repoRoot, 'no-such-folder', 'data'))).toBeNull();
    expect(enoughDisk(10_000_000, null)).toMatch(
      /need 29\.9 GB of disk; how much is free is not known/,
    );
    // Where it is there, or cannot be looked at for another reason, nothing is let pass.
    expect(await freeOf(repoRoot)).toBeGreaterThan(0);
    await expect(freeOf(join(repoRoot, 'package.json', 'data'))).rejects.toThrow('ENOTDIR');
    expect(() => enoughDisk(10_000_000, 0)).toThrow(/^not enough disk: /);
  });

  it('takes only the plants there are', () => {
    expect(parseArgs(['--only', 'KWS12'])).toEqual({ small: false, plant: null });
    expect(parseArgs(['--small', '--plant', 'twice'])).toEqual({ small: true, plant: 'twice' });
    for (const argv of [['--plant'], ['--plant', 'thrice']]) {
      expect(() => parseArgs(argv)).toThrow('--plant takes');
    }
  });
});

describe('the run in small', () => {
  it('counts every page view once beside killed jobs, and ends with 1 when one is folded twice', async () => {
    const argv = ['tools/kpi/sites.mjs', '--only', 'KWS12', '--small', '--plant', 'twice'];
    const child = spawn(process.execPath, argv, { cwd: repoRoot });
    // It drops its database and ends its processes when it is told to.
    onTestFinished(() => void child.kill('SIGTERM'));
    let said = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (data: Buffer) => {
        said += data.toString();
      });
    }
    const code = await new Promise((resolve) => child.once('close', resolve));
    expect(said).toMatch(
      /(?:[89]|1\d) running jobs killed with \d+ processes, [1-9]\d* inside their transaction/,
    );
    const right = / (\d+) page views, (\d+) visits and (\d+) sums are right/.exec(said);
    expect(Number(right?.[1]), said).toBeGreaterThan(10_000);
    expect(Number(right?.[2])).toBeGreaterThan(1_000);
    expect(said).toMatch(
      /not every page view was counted exactly once: 1 of \d+ visits, 1 of \d+ sums/,
    );
    expect(said).toContain('KWS12: no reading, nothing recorded');
    expect(code).toBe(1);
  }, 240_000);
});
