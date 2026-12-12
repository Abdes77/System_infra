// The pure parts of tools/kpi/k4-compare.mjs (TPERFS04a): the arguments, the alternating run
// order, the reading of one run, the medians, the limit, both verdicts, the spec's 0.6 s, the
// log rows, the `--head-harness` refusal, the wait for a quiet machine and the cause rule of
// `--cause`. No database, no git and no rehearsal.
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildResult,
  causeLine,
  causeOf,
  DEFAULT_ROUNDS,
  harnessRefusal,
  LEVEL_MS,
  limitFor,
  median,
  noReadingRow,
  parseArgs,
  poolRuns,
  RESULT_FILE,
  Refusal,
  resultRow,
  runOf,
  runOrder,
  stepTag,
  waitForQuiet,
  worktreeDir,
} from '../k4-compare.mjs';

const BASE = '42269c6aa450daec822ab462c30e89f98496e613';
const HEAD = '70afa92e9d249d14bf1cb6ae9a1ea0e910fea271';

const jobs = { events: 1534, lost: 0, twice: 0 };
const online = { rows: { '0300_record_versions': 130, '0301_record_links': 218 } };
const phase = (p50: number, p95: number, count = 100) => ({
  p50,
  p95,
  max: p95 * 2,
  count,
  byOp: { list: { p50, p95, max: p95 * 2, count } },
  byBuild: { A: { p50, p95, max: p95 * 2, count } },
});
const latencyBy = {
  marks: { switch: 30, firstB: 70, switchEnd: 80, online: 85, after: 120 },
  phases: {
    before: phase(20, 60),
    switch: phase(40, 900),
    online: phase(25, 120),
    after: phase(21, 70),
  },
  steady: { p50: 20, p95: 65, max: 140, count: 200 },
};
const k4 = {
  failed: 0,
  total: 5108,
  oldSession: true,
  jobs,
  online,
  latencyMs: { p50: 24, p95: 391, max: 4000 },
  latencyBy,
};
const output = (r: object) => `rehearse: totals\nK4_RESULT ${JSON.stringify(r)}\n`;

/** A run of the result file with the given p95 (and steady numbers). */
const run = (p95Ms: number, { targetMet = true, s50 = 20, s95 = 60 } = {}) => ({
  p50Ms: 20,
  p95Ms,
  maxMs: p95Ms * 3,
  total: 5100,
  failed: 0,
  targetMet,
  phases: latencyBy.phases,
  steady: { p50: s50, p95: s95, max: 500, count: 3000 },
});

describe('parseArgs', () => {
  it('has the defaults of the brief: 3 rounds, the acceptance file, the working tree', () => {
    expect(parseArgs(['--base', '42269c6'])).toEqual({
      base: '42269c6',
      head: null,
      rounds: DEFAULT_ROUNDS,
      out: RESULT_FILE,
      gate: false,
      keep: false,
      headHarness: false,
      cause: null,
    });
    expect(DEFAULT_ROUNDS).toBe(3);
    expect(RESULT_FILE).toBe(join('docs', 'acceptance', 'k4-vs-base.json'));
  });

  it('reads every option', () => {
    expect(
      parseArgs([
        '--base',
        '42269c6',
        '--head',
        '70afa92',
        '--rounds',
        '5',
        '--out',
        'x.json',
        '--gate',
        '--keep',
        '--head-harness',
      ]),
    ).toMatchObject({
      base: '42269c6',
      head: '70afa92',
      rounds: 5,
      out: 'x.json',
      gate: true,
      keep: true,
      headHarness: true,
    });
  });

  it('reads the files of --cause, without a base', () => {
    expect(parseArgs(['--cause', 'a.json', 'b.json']).cause).toEqual(['a.json', 'b.json']);
    expect(parseArgs(['--cause', 'a.json']).base).toBeNull();
  });

  it('refuses a missing base, fewer than 3 rounds, a bad value and unknown arguments', () => {
    expect(() => parseArgs([])).toThrow(Refusal);
    expect(() => parseArgs(['--base'])).toThrow(Refusal);
    expect(() => parseArgs(['--base', '--gate'])).toThrow(Refusal);
    expect(() => parseArgs(['--base', 'x', '--rounds', '2'])).toThrow(/at least 3/);
    expect(() => parseArgs(['--base', 'x', '--rounds', '3.5'])).toThrow(Refusal);
    expect(() => parseArgs(['--base', 'x', '--rounds'])).toThrow(Refusal);
    expect(() => parseArgs(['--base', 'x', '--head'])).toThrow(Refusal);
    expect(() => parseArgs(['--base', 'x', '--out'])).toThrow(Refusal);
    expect(() => parseArgs(['--base', 'x', '--fast'])).toThrow(/unknown argument/);
    expect(() => parseArgs(['--cause'])).toThrow(/at least one result file/);
  });
});

describe('median and runOrder', () => {
  it('takes the middle value, or the mean of the two middle values', () => {
    expect(median([1402, 300, 600, 450, 380])).toBe(450);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(() => median([])).toThrow();
  });

  it('alternates base and head and gives each `rounds` runs', () => {
    expect(runOrder(3)).toEqual(['base', 'head', 'head', 'base', 'base', 'head']);
    const order = runOrder(5);
    expect(order.filter((t) => t === 'base')).toHaveLength(5);
    expect(order.filter((t) => t === 'head')).toHaveLength(5);
    expect(() => runOrder(2)).toThrow(Refusal);
  });
});

describe('runOf', () => {
  it('reads the latency, the totals and the phases of latencyBy', () => {
    expect(runOf(output(k4))).toEqual({
      p50Ms: 24,
      p95Ms: 391,
      maxMs: 4000,
      total: 5108,
      failed: 0,
      targetMet: true,
      phases: latencyBy.phases,
      steady: latencyBy.steady,
    });
    expect(Object.keys(runOf(output(k4)).phases)).toEqual(['before', 'switch', 'online', 'after']);
  });

  it('keeps a run that missed K4 target, with targetMet false', () => {
    expect(runOf(output({ ...k4, failed: 2 }))).toMatchObject({ failed: 2, targetMet: false });
    expect(runOf(output({ ...k4, oldSession: false })).targetMet).toBe(false);
    expect(runOf(output({ ...k4, jobs: { ...jobs, lost: 1 } })).targetMet).toBe(false);
    expect(runOf(output({ ...k4, jobs: { ...jobs, twice: 1 } })).targetMet).toBe(false);
    expect(runOf(output({ ...k4, total: 4000 })).targetMet).toBe(false);
  });

  it('has no phases for a harness without latencyBy', () => {
    const { latencyBy: _, ...old } = k4;
    expect(runOf(output(old))).toMatchObject({ phases: null, steady: null });
  });

  it('refuses an output without a result line, or a line without latency', () => {
    expect(() => runOf('rehearse: failed\n')).toThrow(Refusal);
    expect(() => runOf('K4_RESULT not json\n')).toThrow(Refusal);
    const { latencyMs: _, ...noLatency } = k4;
    expect(() => runOf(output(noLatency))).toThrow(/no request latency/);
  });
});

describe('the result', () => {
  const at = '2026-12-12T03:04:05.000Z';
  const make = (baseP95: number[], headP95: number[], headOpts = {}) =>
    buildResult({
      step: 'TPERFS04a',
      at,
      rounds: baseP95.length,
      base: { commit: BASE, runs: baseP95.map((p) => run(p)) },
      head: { commit: HEAD, runs: headP95.map((p) => run(p, headOpts)) },
    });

  it('has exactly the fields of the brief and the medians of the p95s', () => {
    const r = make([300, 600, 450], [1402, 500, 700]);
    expect(Object.keys(r)).toEqual([
      'step',
      'at',
      'rounds',
      'levelMs',
      'base',
      'head',
      'limitMs',
      'verdict',
      'specTargetMet',
    ]);
    expect(r.levelMs).toBe(600);
    expect(r.base).toMatchObject({ commit: BASE, medianP95Ms: 450 });
    expect(r.head).toMatchObject({ commit: HEAD, worktree: false, medianP95Ms: 700 });
    expect(r.base.runs).toHaveLength(3);
  });

  it('names the working tree with commit null and worktree true', () => {
    const r = buildResult({
      step: 's',
      at,
      rounds: 3,
      base: { commit: BASE, runs: [run(1), run(2), run(3)] },
      head: { commit: null, runs: [run(1), run(2), run(3)] },
    });
    expect(r.head).toMatchObject({ commit: null, worktree: true });
  });

  it('sets the limit at 600 ms, or 1.1 x the base median above it, rounded', () => {
    expect(limitFor(450)).toBe(600);
    expect(limitFor(600)).toBe(600);
    expect(limitFor(601)).toBe(661);
    expect(limitFor(935)).toBe(1029);
    expect(make([900, 1000, 1100], [1, 2, 3]).limitMs).toBe(1100);
  });

  it('is "at level" when every head run met K4 and the head median is within the limit', () => {
    const r = make([300, 600, 450], [500, 600, 700]);
    expect(r).toMatchObject({ limitMs: 600, verdict: 'at level', specTargetMet: true });
  });

  it('is "above level" above the limit', () => {
    const r = make([300, 600, 450], [1402, 601, 700]);
    expect(r).toMatchObject({ verdict: 'above level', specTargetMet: false });
  });

  it('is "above level" when a head run missed K4, however fast', () => {
    const r = make([300, 600, 450], [100, 100, 100], { targetMet: false });
    expect(r.verdict).toBe('above level');
  });

  it('keeps the spec target apart: at level by the 1.1 x rule is not 0.6 s met', () => {
    const r = make([900, 1000, 1100], [1050, 1090, 1080]);
    expect(r).toMatchObject({ limitMs: 1100, verdict: 'at level', specTargetMet: false });
    expect(LEVEL_MS).toBe(600);
  });

  it('has a log row of five columns in the form of the brief', () => {
    const row = resultRow(make([300, 600, 450], [1402, 500, 700]));
    expect(row).toBe(
      '| 2026-12-12 | TPERFS04a | K4 p95 | head median 700 ms (1402, 500, 700); base 42269c6 median 450 ms (300, 600, 450) | above level; limit 600 ms; 0.6 s not met; node tools/kpi/k4-compare.mjs |',
    );
    expect(row.split('|')).toHaveLength(7);
    expect(resultRow(make([300, 600, 450], [400, 500, 300]))).toContain(
      '| at level; limit 600 ms; 0.6 s met;',
    );
  });

  it('has a "no reading" row that keeps the table intact', () => {
    const row = noReadingRow('2026-12-12', 'TPERFS04a', 'run 3 (head): no | line\n here');
    expect(row).toBe(
      '| 2026-12-12 | TPERFS04a | K4 p95 | no reading: run 3 (head): no / line here | |',
    );
    expect(row.split('|')).toHaveLength(7);
  });

  it('tags the step with K4_STEP, else the state file, else manual', () => {
    expect(stepTag('/nowhere', { K4_STEP: 'TPERFS04a' })).toBe('TPERFS04a');
    expect(stepTag('/nowhere', {})).toBe('manual');
  });
});

describe('the trees', () => {
  it('lie in the temporary folder, outside the repository, one per role', () => {
    expect(worktreeDir('base', '42269c6a')).toBe(join(tmpdir(), 'k4-base-42269c6a'));
    expect(worktreeDir('head', '70afa92e', '/x')).toBe(join('/x', 'k4-head-70afa92e'));
  });

  it('refuses --head-harness for a commit whose tools/rehearse differs from the plan commit', () => {
    expect(harnessRefusal(HEAD, [], 'bb4554b6')).toBeNull();
    const refusal = harnessRefusal(HEAD, ['tools/rehearse/load.mjs'], 'bb4554b6');
    expect(refusal).toBeInstanceOf(Refusal);
    expect(refusal?.message).toMatch(/70afa92.*differs from the plan commit bb4554b.*load\.mjs/);
  });
});

describe('waitForQuiet', () => {
  it('goes on at once on a quiet machine', async () => {
    const r = await waitForQuiet({ load: () => 0.5, sleep: async () => {}, now: () => 0 });
    expect(r).toEqual({ quiet: true, load: 0.5, waitedMs: 0 });
  });

  it('waits until the 1-minute load is below 2', async () => {
    let t = 0;
    const loads = [3.5, 2.4, 2, 1.9];
    const r = await waitForQuiet({
      load: () => loads.shift() ?? 0,
      sleep: async (ms: number) => {
        t += ms;
      },
      now: () => t,
    });
    expect(r).toEqual({ quiet: true, load: 1.9, waitedMs: 15_000 });
  });

  it('gives up after 5 minutes and says so', async () => {
    let t = 0;
    const r = await waitForQuiet({
      load: () => 3,
      sleep: async (ms: number) => {
        t += ms;
      },
      now: () => t,
    });
    expect(r).toEqual({ quiet: false, load: 3, waitedMs: 300_000 });
  });
});

describe('the cause rule (--cause)', () => {
  /** A result file of the base and head runs given as [steady p50, steady p95, total p95]. */
  const file = (base: number[][], head: number[][], commits = { base: BASE, head: HEAD }) => ({
    step: 'TPERFS04a',
    base: {
      commit: commits.base,
      runs: base.map(([s50, s95, p95]) => run(p95, { s50, s95 })),
    },
    head: {
      commit: commits.head,
      runs: head.map(([s50, s95, p95]) => run(p95, { s50, s95 })),
    },
  });
  const named = (...results: object[]) => results.map((result, i) => ({ name: `f${i}`, result }));
  const cause = (...results: object[]) => causeOf(poolRuns(named(...results)));
  const base5 = [
    [20, 60, 300],
    [21, 62, 400],
    [20, 61, 350],
    [22, 63, 450],
    [19, 59, 500],
  ];

  it('names request-cost from steady p50 >= 1.2 x with 4 of 5 head runs above base', () => {
    const head = [
      [25, 62, 900],
      [26, 61, 800],
      [24, 60, 700],
      [27, 63, 1000],
      [19, 59, 600], // the one below base's median steady p50 (20)
    ];
    const r = cause(file(base5, head));
    expect(r.line).toEqual({
      cause: 'request-cost',
      medians: {
        base: { steadyP50Ms: 20, steadyP95Ms: 61, totalP95Ms: 400 },
        head: { steadyP50Ms: 25, steadyP95Ms: 61, totalP95Ms: 800 },
      },
      runs: { base: 5, head: 5 },
      moreNeeded: false,
    });
    expect(r.above.steadyP50Ms).toBe(4);
  });

  it('names request-cost from steady p95 >= 1.3 x', () => {
    const head = base5.map(([s50, s95, p95]) => [s50, s95 * 1.5, p95]);
    expect(cause(file(base5, head)).line.cause).toBe('request-cost');
  });

  it('does not name request-cost when only 3 of 5 head runs lie above base', () => {
    const head = [
      [30, 60, 410],
      [30, 60, 410],
      [30, 60, 410],
      [20, 60, 390],
      [19, 60, 390],
    ];
    const r = cause(file(base5, head));
    expect(r.line.medians.head.steadyP50Ms).toBe(30);
    expect(r.above.steadyP50Ms).toBe(3);
    expect(r.line.cause).toBe('none');
  });

  it('names stall from total p95 >= 1.5 x with steady numbers unchanged', () => {
    const head = base5.map(([s50, s95], i) => [s50, s95, i === 4 ? 100 : 900 + i * 100]);
    const r = cause(file(base5, head));
    expect(r.line.cause).toBe('stall');
    expect(r.above.totalP95Ms).toBe(4);
  });

  it('counts n - 1 over pooled files: 7 of 8 head runs above base names stall, 6 of 8 does not', () => {
    const base8 = [...base5, [20, 60, 380], [21, 61, 420], [20, 60, 360]];
    const slow = (k: number) => Array.from({ length: 8 }, (_, i) => [20, 60, i < k ? 1200 : 300]);
    const first = (h: number[][]) => file(base8.slice(0, 5), h.slice(0, 5));
    const second = (h: number[][]) => file(base8.slice(5), h.slice(5));
    const seven = cause(first(slow(7)), second(slow(7)));
    expect(seven.line.runs).toEqual({ base: 8, head: 8 });
    expect(seven.above.totalP95Ms).toBe(7);
    expect(seven.line.cause).toBe('stall');
    const six = cause(first(slow(6)), second(slow(6)));
    expect(six.above.totalP95Ms).toBe(6);
    expect(six.line.cause).toBe('none');
  });

  it('names none when the head is like the base, and needs no more runs', () => {
    const r = cause(file(base5, base5));
    expect(r.line).toMatchObject({ cause: 'none', moreNeeded: false });
  });

  it('asks for more runs when none, total p95 > 1.2 x and fewer than 8 runs', () => {
    // Head's median total p95 is 1.4 x base's, but only 3 of 5 head runs lie above base's median.
    const head = [
      [20, 60, 560],
      [20, 60, 2000],
      [20, 60, 3000],
      [20, 60, 300],
      [20, 60, 350],
    ];
    const r = cause(file(base5, head));
    expect(r.line).toMatchObject({ cause: 'none', moreNeeded: true });
    // With 8 runs of each tree, no more are asked for.
    const base8 = [...base5, [20, 60, 400], [20, 60, 400], [20, 60, 400]];
    const head8 = [...head, [20, 60, 560], [20, 60, 2000], [20, 60, 300]];
    const eight = cause(
      file(base8.slice(0, 5), head8.slice(0, 5)),
      file(base8.slice(5), head8.slice(5)),
    );
    expect(eight.line.medians.head.totalP95Ms).toBe(560);
    expect(eight.line.cause).toBe('none');
    expect(eight.line.moreNeeded).toBe(false);
  });

  it('prints one K4_CAUSE line', () => {
    const line = causeLine(named(file(base5, base5)));
    expect(line.startsWith('K4_CAUSE {')).toBe(true);
    expect(JSON.parse(line.slice('K4_CAUSE '.length))).toMatchObject({
      cause: 'none',
      runs: { base: 5, head: 5 },
    });
  });

  it('refuses files of other commits, files that are no result and runs without latencyBy', () => {
    const other = file(base5, base5, { base: BASE, head: BASE });
    expect(() => poolRuns(named(file(base5, base5), other))).toThrow(Refusal);
    const otherBase = file(base5, base5, { base: HEAD, head: HEAD });
    expect(() => poolRuns(named(file(base5, base5), otherBase))).toThrow(/compares/);
    expect(() => poolRuns(named({ hello: 1 }))).toThrow(/not a K4 comparison result/);
    const old = file(base5, base5);
    old.head.runs[0] = { ...old.head.runs[0], steady: null as never };
    expect(() => poolRuns(named(old))).toThrow(/--head-harness/);
    expect(() => poolRuns([])).toThrow(Refusal);
  });
});
