// @vitest-environment node
// Tests of the pure parts of `node tools/kpi/ads-kernel.mjs` (KAD1): the arguments, the division into chunks, what a
// child said compared with what it was asked, the sum, the verdict, the reading and its row, and how children are
// handed out and stopped. No history is played here. Above all: "0 violations" is never said of histories that were
// not played.
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { guardChanges } from '../../../packages/ads/src/index.ts';
import { FAULTS } from '../../../packages/ads/test/kad1/plant.ts';
import { type Counts, noCounts } from '../../../packages/ads/test/kad1/shares.ts';
import { largeInput, TURN_ZONES } from '../../../packages/ads/test/kad1/speed.ts';
import {
  addUp,
  brokenReading,
  divide,
  isReading,
  logLine,
  parseArgs,
  plantedOf,
  problemsOf,
  rawOf,
  readingOf,
  readJob,
  runJobs,
  seedOf,
} from '../ads-kernel.mjs';
import { logRow } from '../k3.mjs';
import { gateExit, readKpi, record } from '../lib.mjs';

const SEED = 17;
interface Job {
  first: number;
  chunks: number;
  size: number;
}

/** Every share of Q41.130 is met: so many of each hundred histories. */
function goodCounts(histories: number): Counts {
  const share = (perCent: number) => Math.round((histories * perCent) / 100);
  const each = <K extends string>(counts: Record<K, number>, n: number) =>
    Object.fromEntries(Object.keys(counts).map((name) => [name, n])) as Record<K, number>;
  const none = noCounts();
  return {
    ...none,
    histories,
    watchdogHistories: share(50),
    months: 9 * histories,
    moments: 400 * histories,
    asked: 3 * histories,
    raiseAllowed: share(88),
    raiseRefused: share(94),
    heldTwoMonths: share(18),
    nearLimit: share(9),
    watchdogPaused: share(24),
    resumed: share(37),
    crashes: each(none.crashes, share(20)),
    reasons: each(none.reasons, share(5)),
    platforms: each(none.platforms, share(27)),
  };
}

/** What a worker says that played its whole job, with changes to the line of one chunk. */
function answerOf(job: Job, change: { chunk?: number; line?: object } = {}, more: object = {}) {
  const lines = Array.from({ length: job.chunks }, (_, n) => {
    const chunk = job.first + n;
    const line = { chunk, seed: seedOf(SEED, chunk), ...more, ...goodCounts(job.size), events: {} };
    return JSON.stringify(chunk === change.chunk ? { ...line, ...change.line } : line);
  });
  return { code: 0, lines };
}
const guard = { oneMonth: 1.25, twoMonths: 2.5 };
const run = { seed: SEED, seconds: 900, processors: 4, guard };
const FULL = goodCounts(100_000);

describe('the arguments', () => {
  it('are 100,000 histories of seed 17, and 20,000 with a planted fault', () => {
    expect(parseArgs([])).toEqual({ histories: 100_000, seed: 17, plants: null, gate: false });
    expect(parseArgs(['--histories', '2000', '--seed=5', '--gate'])).toEqual({
      histories: 2000,
      seed: 5,
      plants: null,
      gate: true,
    });
    const all = parseArgs(['--plant', 'all']);
    expect(all).toMatchObject({ histories: 20_000, plants: Object.keys(FAULTS) });
    expect(all.plants).toHaveLength(11);
    expect(all.plants).not.toContain('no_new_week');
    expect(parseArgs(['--plant', 'no_new_week']).plants).toEqual(['no_new_week']);
  });

  it.each([
    [['--histroies', '10']],
    [['10']],
    [['--histories']],
    [['--histories', '0']],
    [['--histories', '1e3']],
    [['--histories', '-5']],
    [['--seed', '1.5']],
    [['--seed', '1', '--seed', '2']],
    [['--plant', 'nothing']],
    [['--plant']],
    [['--plant', 'all', '--histories', '20001']],
  ])('%j are refused', (argv) => {
    expect(() => parseArgs(argv)).toThrow();
  });
});

describe('the division into chunks', () => {
  const chunksOf = (jobs: Job[]) =>
    jobs.flatMap(({ first, chunks }) => Array.from({ length: chunks }, (_, n) => first + n));

  it.each([1, 99, 100, 250, 2000, 20_000, 100_000])('%i histories, each once', (histories) => {
    const jobs: Job[] = divide(histories);
    expect(jobs.reduce((sum, { chunks, size }) => sum + chunks * size, 0)).toBe(histories);
    const chunks = chunksOf(jobs);
    expect(chunks).toEqual(chunks.map((_, n) => n));
    expect(jobs.length).toBeLessThanOrEqual(51);
  });

  it('gives every chunk a seed of its own, and no two the same histories', () => {
    expect(seedOf(17, 0)).not.toBe(seedOf(17, 1));
    expect(seedOf(17, 0)).not.toBe(seedOf(18, 0));
    for (const seed of [17, 1, 2 ** 40]) {
      const seeds = new Set(Array.from({ length: 1000 }, (_, chunk) => seedOf(seed, chunk)));
      expect(seeds.size).toBe(1000);
    }
  });
});

describe('what a child said', () => {
  const job: Job = { first: 40, chunks: 3, size: 100 };
  const read = (answer: { code: number; lines: string[] }) => readJob(job, SEED, answer);
  const violation = JSON.stringify({ chunk: 41, violation: { property: 1 }, history: {} });

  it('is taken when every chunk was played', () => {
    expect(read(answerOf(job)).chunks).toHaveLength(3);
    const { code: _, lines } = answerOf(job, { chunk: 41, line: { violations: 1 } });
    expect(read({ code: 1, lines: [...lines, violation] }).broken).toHaveLength(1);
  });

  it.each<[string, { code: number; lines: string[] }]>([
    ['nothing', { code: 0, lines: [] }],
    ['nothing, after an error', { code: 1, lines: [] }],
    ['the last chunk is missing', { code: 0, lines: answerOf(job).lines.slice(0, 2) }],
    ['one in the middle is missing', { code: 0, lines: answerOf(job).lines.toSpliced(1, 1) }],
    ['a chunk too many', answerOf({ ...job, chunks: 4 })],
    ['the chunks of another job', answerOf({ ...job, first: 0 })],
    ['another seed', answerOf(job, { chunk: 41, line: { seed: 1 } })],
    ['a planted fault nobody asked for', answerOf(job, {}, { plant: 'no_total' })],
    ['fewer histories', answerOf(job, { chunk: 41, line: { histories: 99 } })],
    ['no number of violations', answerOf(job, { chunk: 41, line: { violations: null } })],
    ['no crashes', answerOf(job, { chunk: 41, line: { crashes: {} } })],
    ['histories nobody looked at', answerOf(job, { chunk: 41, line: { moments: 0 } })],
    ['an error after the last chunk', { ...answerOf(job), code: 1 }],
    ['violations and exit code 0', answerOf(job, { chunk: 41, line: { violations: 1 } })],
    [
      'violations it does not tell',
      { ...answerOf(job, { chunk: 41, line: { violations: 1 } }), code: 1 },
    ],
    ['half a line', { code: 0, lines: [...answerOf(job).lines, '{"chunk":'] }],
  ])('%s: the measurement breaks', (_name, answer) => {
    expect(() => read(answer)).toThrow();
  });

  it('with a planted fault it may end with the first chunk that shows it', () => {
    const plant = 'no_total';
    const found = answerOf(
      { ...job, chunks: 2 },
      { chunk: 41, line: { violations: 2, histories: 7 } },
      { plant },
    );
    expect(readJob(job, SEED, found, plant).chunks).toHaveLength(2);
    expect(() => readJob(job, SEED, { ...found, code: 1 }, plant)).toThrow();
    // not found: all of them, and exit code 1
    const none = { ...answerOf(job, {}, { plant }), code: 1 };
    expect(readJob(job, SEED, none, plant).chunks).toHaveLength(3);
    expect(() => readJob(job, SEED, { ...none, code: 0 }, plant)).toThrow();
    expect(() => readJob(job, SEED, { code: 1, lines: none.lines.slice(1) }, plant)).toThrow();
    expect(() => readJob(job, SEED, { code: 1, lines: none.lines.slice(0, 1) }, plant)).toThrow();
  });
});

describe('the sum', () => {
  const jobs: Job[] = divide(450);
  const said = jobs.map((job) => readJob(job, SEED, answerOf(job)));

  it('has every history, in whatever order the children finished', () => {
    const counts = addUp(450, said);
    expect(counts).toMatchObject({ histories: 450, months: 4050, moments: 180_000 });
    expect(addUp(450, said.toReversed())).toEqual(counts);
    expect(Object.keys(counts)).toEqual(Object.keys(noCounts()));
  });

  it('breaks when a job is missing or counts twice', () => {
    expect(() => addUp(450, said.slice(1))).toThrow('of 450 histories');
    expect(() => addUp(450, [...said.slice(1), said[1]])).toThrow('came twice');
  });
});

describe('the verdict', () => {
  const problems = (change: Partial<Counts>, how: Partial<Record<string, number>> = {}) =>
    problemsOf({ ...FULL, ...change }, { seconds: 900, guardMedianMs: 2, ...how });

  it('has nothing to say when all holds', () => {
    expect(problems({})).toEqual([]);
    expect(problems({}, { seconds: 1800, guardMedianMs: 5 })).toEqual([]);
  });

  it.each<[string, Partial<Counts>]>([
    ['1 violations', { violations: 1 }],
    ['a raise allowed', { raiseAllowed: 79_999 }],
    ['a raise refused', { raiseRefused: 49_999 }],
    ['95 % of its limit', { nearLimit: 4999 }],
    ['held back in two months', { heldTwoMonths: 999 }],
    ['no watchdog', { watchdogHistories: 60_001 }],
    ['no watchdog', { watchdogHistories: 39_999 }],
    ['a pause of the watchdog', { watchdogPaused: 0 }],
    ['resumed after a safety pause', { resumed: 0 }],
    ['crash after_claim', { crashes: { ...FULL.crashes, after_claim: 999 } }],
    ['tiktok', { platforms: { ...FULL.platforms, tiktok: 999 } }],
    ['reason edit_rate', { reasons: { ...FULL.reasons, edit_rate: 999 } }],
    ['reason not_ours', { reasons: { ...FULL.reasons, not_ours: 0 } }],
    ['months checked', { months: 100_000 }],
    ['moments checked', { moments: 100_000 }],
    ['guard calls asked again', { asked: 0 }],
  ])('names what is wrong: %s', (text, change) => {
    const found = problems(change);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(text);
  });

  it('a guard that is too slow or was not measured, and a run that is too long', () => {
    expect(problems({}, { guardMedianMs: 5.01 })).toHaveLength(1);
    expect(problems({}, { guardMedianMs: 0 })).toHaveLength(1);
    expect(problems({}, { guardMedianMs: Number.NaN })).toHaveLength(1);
    expect(problems({}, { seconds: 1801 })).toHaveLength(1);
    expect(problems({}, { seconds: Number.NaN })).toHaveLength(1);
  });
});

describe('the reading', () => {
  it('says what Q41.131 and Q41.132 ask for, in counts and shares', () => {
    const reading = readingOf(FULL, run);
    expect(reading).toMatchObject({ value: 0, pass: true });
    for (const text of [
      '100000 histories, seed 17: 0 violations',
      '900000 months and 40000000 moments checked, 300000 guard calls asked again',
      'allowed in 88000 (88.0 %)',
      'refused in 94000 (94.0 %)',
      'with the watchdog 50000 (50.0 %), paused in 24000 (24.0 %), resumed in 37000 (37.0 %)',
      'without the watchdog 50000 (50.0 %)',
      'above the limit in force at their end',
      'guardChanges 1.25 ms at the median, 2.50 ms at a month end',
      '900 s on 4 processors',
    ]) {
      expect(reading.detail).toContain(text);
    }
  });

  it('is no pass with a violation, a missed share or a slow guard, and says so', () => {
    const bad = readingOf({ ...FULL, violations: 3 }, run);
    expect(bad).toMatchObject({ value: 3, pass: false });
    const poor = readingOf({ ...FULL, nearLimit: 1 }, run);
    expect(poor).toMatchObject({ value: 0, pass: false });
    expect(poor.detail).toContain('missed share: an account month of 95 %');
    expect(readingOf(FULL, { ...run, guard: { oneMonth: 1, twoMonths: 6 } }).pass).toBe(false);
  });

  it('has raw counts from which every share can be worked out again', () => {
    const raw = rawOf(FULL, run);
    expect(raw).toMatchObject({ seed: 17, histories: 100_000, seconds: 900, processors: 4 });
    expect(raw).toMatchObject({ violations: 0, guardMedianMs: 2.5, heldTwoMonths: 18_000 });
    expect(Object.keys(raw.crashes)).toHaveLength(5);
    expect(Object.keys(raw.platforms)).toHaveLength(6);
    expect(Object.keys(raw.reasons)).toHaveLength(17);
  });

  it('is written with a row, and one that broke fails the gate', () => {
    const root = mkdtempSync(join(tmpdir(), 'ads-kernel-'));
    mkdirSync(join(root, 'docs'));
    try {
      const { entry } = record('KAD1', readingOf(FULL, run), [], root);
      logRow(root, logLine('2026-12-24', 'TADKS17B', entry));
      expect(readKpi(root).KAD1).toMatchObject({ value: 0, pass: true });
      const row = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8')
        .trim()
        .split('\n')
        .at(-1);
      expect(row).toMatch(
        /^\| 2026-12-24 \| TADKS17B \| KAD1 \| 0 violations \| target met; 100000 histories, [^|]+ \|$/,
      );
      const broken = record('KAD1', brokenReading(new Error('a | b\nc')), [], root).entry;
      expect(broken).toMatchObject({ value: null, pass: false });
      expect(gateExit(broken, ['--gate'])).toBe(1);
      expect(logLine('2026-12-24', 'TADKS17B', broken)).toBe(
        '| 2026-12-24 | TADKS17B | KAD1 | no reading | measurement broke: a / b c; node tools/kpi/ads-kernel.mjs |',
      );
    } finally {
      rmSync(root, { recursive: true });
    }
  });

  it('is there for the 100,000 alone: not for fewer, and not with a planted fault', () => {
    expect(isReading(parseArgs([]))).toBe(true);
    expect(isReading(parseArgs(['--histories', '99999', '--gate']))).toBe(false);
    expect(isReading(parseArgs(['--plant', 'all']))).toBe(false);
  });
});

describe('a planted fault', () => {
  const plant = 'no_total';
  const line = (chunk: number, histories = 100, violations = 0) => ({
    chunks: [{ chunk, histories, violations }],
  });

  it('is found by the first history that shows it, whichever child was first', () => {
    const said = [line(2, 9, 1), line(0), line(1, 42, 3), line(3)];
    expect(plantedOf(2000, said)).toEqual({ histories: 142, violations: 3 });
  });

  it('is not found when all were played, and nothing is said when one is missing', () => {
    expect(plantedOf(200, [line(1), line(0)])).toEqual({ histories: 200, violations: 0 });
    expect(() => plantedOf(300, [line(1), line(0)])).toThrow('200 of 300');
    expect(() => plantedOf(300, [line(0), line(2, 5, 1)])).toThrow('chunk 1 was not played');
    expect(plant in FAULTS).toBe(true);
  });
});

describe('the children', () => {
  const jobs: Job[] = [0, 1, 2, 3, 4, 5].map((first) => ({ first, chunks: 1, size: 100 }));

  /** Children that end when the test says so. */
  function stage() {
    const all = new Map<number, ReturnType<typeof childOf>>();
    const childOf = (first: number) => {
      const { promise, resolve, reject } = Promise.withResolvers<string>();
      const child = {
        first,
        isKilled: false,
        done: promise,
        kill() {
          child.isKilled = true;
          reject(new Error('killed'));
        },
        ends: async (answer = 'ok') => {
          resolve(answer);
          await new Promise((next) => setImmediate(next));
        },
        breaks: async () => {
          reject(new Error('it broke'));
          await new Promise((next) => setImmediate(next));
        },
      };
      all.set(first, child);
      return child;
    };
    const child = (first: number) => all.get(first) as ReturnType<typeof childOf>;
    return { all, child, start: ({ first }: Job) => childOf(first) };
  }

  it('get the next job as each of them finishes, never more at once than there are processors', async () => {
    const { all, child, start } = stage();
    const taken: number[] = [];
    const ready = runJobs(jobs, 2, start, ({ first }: Job) => {
      taken.push(first);
    });
    expect([...all.keys()]).toEqual([0, 1]);
    await child(1).ends();
    expect([...all.keys()]).toEqual([0, 1, 2]);
    for (const first of [2, 3, 4, 0, 5]) await child(first).ends();
    await ready;
    expect(taken).toEqual([1, 2, 3, 4, 0, 5]);
  });

  it('are all stopped when one breaks, and no other one starts', async () => {
    const { all, child, start } = stage();
    const ready = runJobs(jobs, 3, start, () => undefined);
    const failed = expect(ready).rejects.toThrow('it broke');
    await child(1).breaks();
    await failed;
    expect([0, 2].map((first) => child(first).isKilled)).toEqual([true, true]);
    expect(all.size).toBe(3);
  });

  it('are all stopped when an answer is wrong, or after the time', async () => {
    const { child, start } = stage();
    const ready = runJobs(jobs, 2, start, () => {
      throw new Error('a chunk is missing');
    });
    const failed = expect(ready).rejects.toThrow('a chunk is missing');
    await child(0).ends();
    await failed;
    expect(child(1).isKilled).toBe(true);

    const slow = stage();
    await expect(runJobs(jobs, 2, slow.start, () => undefined, 5)).rejects.toThrow('not ready');
    expect([0, 1].map((first) => slow.child(first).isKilled)).toEqual([true, true]);
  });

  it('with a planted fault those after the first find are stopped, those before it are waited for', async () => {
    const { all, child, start } = stage();
    let isReady = false;
    const ready = runJobs(jobs, 4, start, ({ first }: Job, answer: string) =>
      answer === 'found' ? first : undefined,
    ).then(() => {
      isReady = true;
    });
    await child(2).ends('found');
    expect([0, 1, 3].map((first) => child(first).isKilled)).toEqual([false, false, true]);
    await child(0).ends();
    expect(isReady).toBe(false);
    await child(1).ends('found');
    await ready;
    expect(all.size).toBe(4);
  });
});

describe('the input the guard is timed with', () => {
  it('is answered in full: every raise is allowed but those held back in the older of two months', () => {
    const allowed = (now: string, zones: string[]) =>
      guardChanges(largeInput(now, zones)).filter(({ verdict }) => verdict === 'allowed').length;
    expect(allowed('2027-01-20T12:00:00Z', ['UTC'])).toBe(10);
    expect(allowed('2027-01-31T23:30:00Z', [...TURN_ZONES])).toBe(7);
  });

  it('has the size of Q41.132: 6 accounts of 20 items, 35 days and 10 changes', () => {
    const { accounts, changes } = largeInput('2027-01-20T12:00:00Z', ['UTC']);
    expect(accounts).toHaveLength(6);
    expect(changes).toHaveLength(10);
    for (const { items, from } of accounts) {
      expect(items).toHaveLength(20);
      expect(from).toBe('2026-12-17');
      for (const { days } of items) expect(days).toHaveLength(35);
    }
  });
});
