// `pnpm kpi:totals` (tools/kpi/totals.mjs): when it writes a reading and when it does not, what a
// stop leaves, and one small run of its harness (totals-run.ts) on the test database.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { getTenantDb, type TenantWriteTx } from '../../../packages/db/src/index.ts';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  withConn,
} from '../../../packages/db/src/testing.ts';
import { TOTALS_SYNC_SECONDS } from '../../../packages/records/src/rollup/index.ts';
import { lockTotals, storedRollups } from '../../../packages/records/src/store/rollup/index.ts';
import { putRecords, record } from '../../../packages/records/test/rollup/support.ts';
import { type PerfState, schemaOf } from '../../perf/model.ts';
import { repoRoot } from '../lib.mjs';
import {
  answersReading,
  buildReading,
  checkRow,
  codeHash,
  exactnessReading,
  lagReading,
  lineAfter,
  NotMeasured,
  parseArgs,
  RECORDS,
  runTotals,
  STAGE_FILE,
} from '../totals.mjs';
import {
  answersPart,
  type Bench,
  buildPart,
  checkPart,
  clean,
  lagPart,
  PARTS,
  type Question,
  questions,
  rollupDefs,
  SIZES,
  togetherPart,
  withBench,
  workerOptions,
} from '../totals-run.ts';

const KT = ['TS9B-KT1', 'TS9B-KT3', 'TS9B-KT4'];
const times = (size: number, ms: number) => Array.from({ length: size }, () => ms);

/** What the harness gives for each part when all is well. */
const good = (): Record<string, Record<string, unknown>> => {
  const built = (rollup: string, seconds: number) => ({
    rollup,
    seconds,
    records: RECORDS,
    rows: 400,
    batchMs: 60,
    worked: 0.9,
  });
  return {
    'build.A': built('A', 300),
    'build.B': built('B', 310.5),
    'build.C': built('C', 290),
    together: { seconds: { A: 700, B: 710, C: 720 }, records: RECORDS },
    answers: {
      records: RECORDS,
      shapes: ['one', 'two', 'three', 'four'].map((name) => ({ name, ms: times(200, 20) })),
    },
    'lag.steady': { records: RECORDS, paced: times(300, 16_000), burst: [], rebuilds: 0 },
    'lag.rebuild': { records: RECORDS, paced: times(100, 18_000), burst: [], rebuilds: 1 },
    'lag.burst': {
      records: RECORDS,
      paced: times(100, 20_000),
      burst: times(10_000, 24_000),
      burstSeconds: 60,
      rebuilds: 0,
    },
    check: {
      records: RECORDS,
      seconds: 30,
      slices: [
        { rollup: 'A', ms: 900 },
        { rollup: 'D', ms: 3900 },
      ],
      unchecked: [],
    },
  };
};

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kpi-totals-test-'));
  for (const dir of ['autobuild', 'docs', '.tmp']) mkdirSync(join(root, dir));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

interface Entry {
  value: number | null;
  pass: boolean;
  detail: string;
}
const kpis = (): Record<string, Entry> =>
  JSON.parse(readFileSync(join(root, 'autobuild', 'kpi.json'), 'utf8'));
const kpi = (id: string) => kpis()[id] as Entry;
const rows = (): string[] => {
  try {
    return readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8')
      .trimEnd()
      .split('\n')
      .slice(2);
  } catch {
    return [];
  }
};
const stageFile = () => {
  try {
    return JSON.parse(readFileSync(join(root, STAGE_FILE), 'utf8'));
  } catch {
    return null;
  }
};

/** The outside of the command, played: every call is noted. */
function outside(over: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const parts = good();
  const io = {
    calls,
    parts,
    databases: () => ['postgres', 'erp_perf'],
    freeBytes: () => 60 * 1024 ** 3,
    ready: async (): Promise<object> => ({ marker: 'set-1', records: RECORDS }),
    async measure(stage: string): Promise<object> {
      calls.push(stage);
      return { result: parts[stage] };
    },
    async clean() {
      calls.push('clean');
    },
    oracle: async () => ({ output: '', status: 1 as number | string }),
    hash: () => 'code-1',
    log: () => {},
    stopped: (): string | null => null,
    ...over,
  };
  return io;
}

const run = (args: string, io: ReturnType<typeof outside>, env: Record<string, string> = {}) =>
  runTotals({
    argv: args.split(' ').filter(Boolean),
    root,
    env: { TS9B_STEP: 'TS9BS15', ...env },
    io,
  });

describe('the arguments', () => {
  it('without a part all five of the volume data; exactness and clean alone need none of them', () => {
    const all = ['build', 'together', 'answers', 'lag', 'check'];
    expect(parseArgs([])).toMatchObject({ volume: all, exactness: false });
    expect(parseArgs(['--gate']).volume).toEqual(all);
    expect(parseArgs(['--lag', '--build']).volume).toEqual(['build', 'lag']);
    expect(parseArgs(['--exactness', '--gate'])).toMatchObject({ volume: [], gate: true });
    expect(parseArgs(['--clean'])).toMatchObject({ volume: [], clean: true });
    expect(() => parseArgs(['--anwsers'])).toThrow('unknown argument');
    expect(() => parseArgs(['build'])).toThrow('unknown argument');
  });
});

describe('a complete run', () => {
  it('writes each reading with its step, time and sample, a row for each part, and cleans up', async () => {
    const io = outside();
    expect(await run('--gate', io)).toBe(0);
    expect(io.calls).toEqual(['clean', ...Object.keys(good()), 'clean']);
    expect(kpi('TS9B-KT1')).toMatchObject({ value: 20, pass: true });
    expect(kpi('TS9B-KT3')).toMatchObject({ value: 24, pass: true });
    expect(kpi('TS9B-KT4')).toMatchObject({ value: 310.5, pass: true });
    // What `ts9b-checks.mjs readings` wants of an entry.
    for (const id of KT) {
      expect(kpi(id).detail).toMatch(/^TS9BS15 \d{4}-\d\d-\d\dT[\d:.]+Z: /);
    }
    expect(kpi('TS9B-KT1').detail).toContain('200 calls');
    expect(kpi('TS9B-KT3').detail).toContain('300 saves');
    expect(kpi('TS9B-KT4').detail).toContain('2,000,000 records');
    const log = rows();
    expect(log.map((r) => r.split('|').slice(2, 4).join('|'))).toEqual([
      ' TS9BS15 | TS9B-KT4 ',
      ' TS9BS15 | TS9B together ',
      ' TS9BS15 | TS9B-KT1 ',
      ' TS9BS15 | TS9B-KT3 ',
      ' TS9BS15 | TS9B daily check ',
    ]);
    for (const row of log) expect(row.split('|')).toHaveLength(7);
    expect(log[0]).toContain('| target met |');
    expect(stageFile()).toBeNull();
  });

  it('--gate exits 1 on a missed target, which is written as missed; without it 0', async () => {
    for (const [args, code] of [
      ['--answers --gate', 1],
      ['--answers', 0],
    ] as const) {
      const io = outside();
      io.parts.answers = {
        records: RECORDS,
        shapes: ['one', 'two', 'three', 'four'].map((name) => ({ name, ms: times(200, 151) })),
      };
      io.hash = () => args;
      expect(await run(args, io)).toBe(code);
      expect(kpi('TS9B-KT1')).toMatchObject({ value: 151, pass: false });
      expect(rows().at(-1)).toContain('| target missed |');
    }
  });
});

describe('an entry before its measurement', () => {
  it('is reset first, so a crash leaves no older number', async () => {
    const old = { value: 1, pass: true, detail: 'TS9BS15 2026-01-01T00:00:00.000Z: old' };
    writeFileSync(
      join(root, 'autobuild', 'kpi.json'),
      JSON.stringify({ 'TS9B-KT1': old, 'TS9B-KT4': old, K3: old }),
    );
    const io = outside({
      ready: async () => {
        throw new Error('crash');
      },
    });
    await expect(run('--answers', io)).rejects.toThrow('crash');
    expect(kpi('TS9B-KT1')).toMatchObject({ value: null, pass: false });
    expect(kpi('TS9B-KT1').detail).toMatch(/^not measured: started TS9BS15 \d{4}-/);
    // What was not asked for stays.
    expect(kpis()['TS9B-KT4']).toEqual(old);
    expect(kpis().K3).toEqual(old);
  });
});

describe('not measured, with its reason', () => {
  const refused = async (over: Record<string, unknown>, why: string) => {
    const io = outside(over);
    expect(await run('', io)).toBe(1);
    expect(io.calls).toEqual([]);
    for (const id of KT) {
      expect(kpi(id)).toMatchObject({ value: null, pass: false });
      expect(kpi(id).detail.startsWith(`not measured: ${why}`)).toBe(true);
      expect(rows().some((r) => r.includes(`| TS9BS15 | ${id} | not measured: ${why}`))).toBe(true);
    }
    expect(rows()).toHaveLength(3);
  };

  it('without the database, without the server, and when the data set is not ready', async () => {
    await refused({ databases: () => ['postgres'] }, 'database erp_perf is missing');
  });

  it('without a server', () =>
    refused(
      {
        databases: () => {
          throw new Error('refused');
        },
      },
      'the database server cannot be reached',
    ));

  it('when the data set is not complete, not split or its index not ready', () =>
    refused(
      { ready: async () => ({ reason: 'the big tenant is legacy, not split' }) },
      'the big tenant is legacy, not split',
    ));

  it('with too little disk space for the data set K3 says so too: four entries, four rows', async () => {
    const io = outside({ databases: () => ['postgres'], freeBytes: () => 19 * 1024 ** 3 });
    // Whatever was asked for: none of the four can be measured here.
    expect(await run('--answers', io, { K3_STEP: 'TS9BS17' })).toBe(1);
    expect(Object.keys(kpis()).sort()).toEqual(['K3', ...KT].sort());
    for (const id of ['K3', ...KT]) {
      expect(kpi(id)).toMatchObject({ value: null, pass: false });
      expect(kpi(id).detail).toMatch(
        /^not measured: database erp_perf is missing and 19 GB are free/,
      );
      expect(rows().filter((r) => r.includes(`| ${id} | not measured: `))).toHaveLength(1);
    }
    expect(rows()).toHaveLength(4);
    expect(rows().at(-1)).toContain('| TS9BS17 | K3 |');
  });

  it('a part that fails: how far it got, no number, and nothing is measured on rollups that were not built', async () => {
    const io = outside();
    io.measure = async (stage) => {
      io.calls.push(stage);
      return stage === 'build.B'
        ? { reason: 'rollup B held 1,200,000 of 2,000,000 records after 3600 s' }
        : { result: io.parts[stage] };
    };
    expect(await run('--build --answers', io)).toBe(1);
    expect(io.calls).toEqual(['clean', 'build.A', 'build.B']);
    expect(kpi('TS9B-KT4').value).toBeNull();
    expect(kpi('TS9B-KT4').detail).toContain('1,200,000 of 2,000,000 records');
    expect(kpi('TS9B-KT4').detail).toContain('measured before: build.A');
    expect(kpi('TS9B-KT1').detail).toContain('not measured: the rollups were not built');
    expect(rows()).toHaveLength(2);
  });
});

describe('a stop', () => {
  /** A run that is stopped while it measures `at`. */
  const stoppedAt = async (args: string, at: string, over: Record<string, unknown> = {}) => {
    let signal: string | null = null;
    const io = outside({ stopped: () => signal, ...over });
    io.measure = async (stage) => {
      io.calls.push(stage);
      if (stage !== at) return { result: io.parts[stage] };
      signal = 'SIGTERM';
      return { reason: 'stopped by SIGTERM' };
    };
    expect(await run(args, io)).toBe(1);
    return io;
  };

  it('keeps the rollups and the stage file; the next call goes on with the parts left', async () => {
    const io = await stoppedAt('--build --answers', 'build.C');
    // Cleaned once, at its start.
    expect(io.calls).toEqual(['clean', 'build.A', 'build.B', 'build.C']);
    for (const id of ['TS9B-KT4', 'TS9B-KT1']) {
      expect(kpi(id).value).toBeNull();
      expect(kpi(id).detail).toContain('stopped by SIGTERM');
    }
    expect(Object.keys(stageFile().stages)).toEqual(['build.A', 'build.B']);

    const next = outside();
    expect(await run('--build --answers', next)).toBe(0);
    expect(next.calls).toEqual(['build.C', 'answers']);
    expect(kpi('TS9B-KT4')).toMatchObject({ value: 310.5, pass: true });

    // Asked again there is nothing left: the same reading with its own time, and no second row.
    const before = kpi('TS9B-KT4');
    const log = rows();
    const again = outside();
    expect(await run('--build --answers', again)).toBe(0);
    expect(again.calls).toEqual([]);
    expect(kpi('TS9B-KT4')).toEqual(before);
    expect(rows()).toEqual(log);
  });

  it('a call that cannot measure in between: the reading comes back, as the last row too', async () => {
    const io = outside();
    expect(await run('--answers', io)).toBe(0);
    const reading = kpi('TS9B-KT1');
    // The database server is down once; then a build is stopped beside the finished answers.
    const down = outside({
      databases: () => {
        throw new Error('refused');
      },
    });
    expect(await run('--answers', down)).toBe(1);
    expect(kpi('TS9B-KT1').value).toBeNull();
    expect(rows().at(-1)).toContain('| TS9B-KT1 | not measured: ');

    const next = outside();
    expect(await run('--answers', next)).toBe(0);
    expect(next.calls).toEqual([]);
    expect(kpi('TS9B-KT1')).toEqual(reading);
    expect(rows()).toHaveLength(3);
    expect(rows().at(-1)).toBe(rows()[0]);

    await stoppedAt('--build --answers', 'build.B');
    expect(kpi('TS9B-KT4').value).toBeNull();
    expect(kpi('TS9B-KT1')).toEqual(reading);
    expect(rows()).toHaveLength(4);
  });

  it('another hash of the code, data set or step: the stages and the rollups are thrown away', async () => {
    for (const [over, env] of [
      [{ hash: () => 'code-2' }, {}],
      [{ ready: async () => ({ marker: 'set-2' }) }, {}],
      [{}, { TS9B_STEP: 'TS9BS17' }],
    ] as const) {
      rmSync(join(root, STAGE_FILE), { force: true });
      await stoppedAt('--build', 'build.C');
      const next = outside(over);
      expect(await run('--build', next, env)).toBe(0);
      expect(next.calls).toEqual(['clean', 'build.A', 'build.B', 'build.C']);
    }
  });

  it('the hash is of the measured files as they are, committed or not', () => {
    mkdirSync(join(root, 'src'));
    writeFileSync(join(root, 'src', 'a.ts'), 'one');
    writeFileSync(join(root, 'b.ts'), 'two');
    const paths = ['src', 'b.ts'];
    const before = codeHash(root, paths);
    expect(codeHash(root, paths)).toBe(before);
    writeFileSync(join(root, 'src', 'a.ts'), 'three');
    expect(codeHash(root, paths)).not.toBe(before);
    // Every file the tool names is there.
    expect(codeHash()).toMatch(/^[0-9a-f]{64}$/);
  });

  it('--clean removes the rollups and the stage file, and measures nothing', async () => {
    await stoppedAt('--build', 'build.B');
    const entries = kpis();
    const io = outside();
    expect(await run('--clean', io)).toBe(0);
    expect(io.calls).toEqual(['clean']);
    expect(stageFile()).toBeNull();
    expect(kpis()).toEqual(entries);
  });
});

describe('the readings', () => {
  const answers = (ms: number[]) => {
    const { answers: one } = good();
    (one as { shapes: { ms: number[] }[] }).shapes[1] = { name: 'two', ms } as never;
    return { answers: one };
  };

  it('p95 is the nearest rank: 10 slow calls of 200 are within it, 11 are not', () => {
    const slow = (count: number) => [...times(200 - count, 100), ...times(count, 900)];
    expect(answersReading(answers(slow(10)))).toMatchObject({ value: 100, pass: true });
    expect(answersReading(answers(slow(11)))).toMatchObject({ value: 900, pass: false });
  });

  it('two-keys-shape: a reading wants all four questions, and the slowest of them is the reading', () => {
    const { answers: all } = good() as { answers: { shapes: { name: string; ms: number[] }[] } };
    all.shapes[3] = { name: 'four', ms: times(200, 151) };
    expect(answersReading({ answers: all })).toMatchObject({ value: 151, pass: false });
    expect(answersReading({ answers: all }).said).toContain('four p95 151 ms');
    all.shapes.pop();
    expect(() => answersReading({ answers: all })).toThrow('3 of 4 questions were asked');
  });

  it('less than the full sample is no reading', () => {
    expect(() => answersReading(answers(times(199, 1)))).toThrow('199 of 200');
    expect(() => answersReading(answers([...times(199, 1), Number.NaN]))).toThrow(NotMeasured);
    const short = good();
    (short['lag.burst'] as { burst: number[] }).burst.pop();
    expect(() => lagReading(short)).toThrow('9,999 of 10,000');
    const few = good();
    (few['build.C'] as { records: number }).records = 1_999_999;
    expect(() => buildReading(few)).toThrow('1,999,999 of 2,000,000 records');
    const { 'build.B': _b, ...two } = good();
    expect(() => buildReading(two)).toThrow('2 of 3 parts');
    const idle = good();
    (idle['lag.rebuild'] as { rebuilds: number }).rebuilds = 0;
    expect(() => lagReading(idle)).toThrow('no rollup was built anew');
  });

  it('the lag is the worst p95 of its parts, the saves of the burst among them', () => {
    const r = good();
    (r['lag.burst'] as { burst: number[] }).burst = times(10_000, 31_000);
    expect(lagReading(r)).toMatchObject({ value: 31, pass: false });
    // Just over the target is over it.
    (r['lag.burst'] as { burst: number[] }).burst = times(10_000, 30_040);
    expect(lagReading(r)).toMatchObject({ value: 30.04, pass: false });
  });

  it('the daily comparison: a slow slice, a failed one and a difference are findings', () => {
    expect(checkRow(good()).verdict).toBe('no target; no finding');
    const bad = good();
    bad.check = {
      records: RECORDS,
      seconds: 60,
      slices: [
        { rollup: 'A', ms: 900 },
        { rollup: 'D', ms: 10_020, code: '57014' },
      ],
      unchecked: [{ rollup: 'D', why: 'a slice failed after 10020 ms (57014)' }],
    };
    const { said, verdict } = checkRow(bad);
    expect(said).toContain('longest slice 10 s (rollup D)');
    expect(verdict).toMatch(/^finding: /);
    expect(verdict).toContain('rollup D was not found right: a slice failed after 10020 ms');
    expect(verdict).toContain('a slice of rollup D took 10 s, over 4 s');
  });
});

describe('--exactness', () => {
  const line = (comparisons: number, differences: number) =>
    `noise\nTS9B-KT2: ${comparisons} comparisons, ${differences} differences, 12 live\nmore\n`;

  it('reads the line of the oracle', () => {
    expect(exactnessReading(line(5243, 0), 0)).toMatchObject({ value: 0, pass: true });
    expect(exactnessReading(line(5243, 1), 1)).toMatchObject({ value: 1, pass: false });
    expect(exactnessReading(line(10, 1), 1)).toMatchObject({ value: 1, pass: false });
    expect(() => exactnessReading(line(4999, 0), 1)).toThrow('4,999 of at least 5,000');
    expect(() => exactnessReading(line(5243, 0), 1)).toThrow('the oracle failed (exit 1)');
    expect(() => exactnessReading('no line', 0)).toThrow('printed no TS9B-KT2 line');
  });

  it('needs no volume data, and writes entry and row', async () => {
    const databases = () => {
      throw new Error('not asked');
    };
    const io = outside({
      databases,
      oracle: async () => ({ output: line(5243, 0), status: 0 }),
    });
    expect(await run('--exactness --gate', io)).toBe(0);
    expect(Object.keys(kpis())).toEqual(['TS9B-KT2']);
    expect(kpi('TS9B-KT2')).toMatchObject({ value: 0, pass: true });
    expect(kpi('TS9B-KT2').detail).toMatch(/^TS9BS15 \S+Z: 0 differences in 5,243 comparisons/);
    expect(rows()[0]).toContain('| TS9BS15 | TS9B-KT2 | 0 differences in 5,243 comparisons');

    expect(await run('--exactness', outside())).toBe(1);
    expect(kpi('TS9B-KT2')).toMatchObject({ value: null, pass: false });
    expect(kpi('TS9B-KT2').detail).toMatch(/^not measured: the oracle printed no/);
    expect(rows()[1]).toContain('| TS9B-KT2 | not measured: ');
  });

  it('the last line with a prefix is the one that counts', () => {
    expect(lineAfter('X 1\nY 2\nX 3\n', 'X ')).toBe('3');
    expect(lineAfter('Y 2\n', 'X ')).toBeUndefined();
  });
});

describe('the harness', () => {
  const tenantId = '01a26000-0000-7000-8000-000000000001';

  it('the worker works for the one tenant, and runs the schedule of the upkeep', () => {
    expect(workerOptions(tenantId)).toMatchObject({
      role: 'client',
      dispatch: true,
      tenantIds: [tenantId],
      scheduleNames: ['totals.sync'],
    });
    expect(workerOptions(tenantId).queues).toContain('bulk');
  });

  it('its sizes and parts are the ones the readings want', () => {
    expect(SIZES).toMatchObject({
      calls: 200,
      steady: 300,
      whileBuilt: 100,
      burst: 10_000,
      afterBurst: 100,
      everyMs: 1000,
    });
    expect(Object.keys(PARTS)).toEqual(Object.keys(good()));
  });
});

describe('a small run on the test database', () => {
  const RECORDS_HERE = 60;
  const ids = () => Array.from({ length: 2 }, () => newId());
  let state: PerfState;
  let scratch: ScratchQueue;

  beforeAll(async () => {
    const { tenantId } = await createTestTenant();
    const keys = ['status', 'category', 'amount', 'price', 'day', 'moment', 'title', 'assignee'];
    state = {
      bigTenantId: tenantId,
      smallTenantIds: [],
      typeId: newId(),
      fields: Object.fromEntries(keys.map((k) => [k, newId()])) as PerfState['fields'],
      statusOptions: ['status_1', 'status_2'],
      categoryOptions: ['category_1'],
      unusedCategory: 'category_archived',
      userIds: ids(),
      bigRecords: RECORDS_HERE,
      smallTenants: 0,
      perSmallTenant: 0,
      seededAt: new Date().toISOString(),
    };
    const [type] = schemaOf(state).types;
    if (!type) throw new Error('no type');
    const month = (i: number) => String((i % 12) + 1).padStart(2, '0');
    await putRecords(
      getTenantDb(tenantId),
      type,
      Array.from({ length: RECORDS_HERE }, (_, i) =>
        record({
          status: state.statusOptions[i % 2],
          category: 'category_1',
          amount: i,
          price: { amount: 100 + i, currency: i % 4 === 0 ? 'USD' : 'EUR' },
          day: `2022-${month(i)}-03`,
          moment: `2022-${month(i)}-03T04:05:06.000Z`,
          title: `Record ${i}`,
          assignee: state.userIds[i % 2],
        }),
      ),
    );
    scratch = await scratchQueue({ retryDelay: 0 });
  }, 60_000);

  afterAll(async () => {
    await scratch?.drop();
    if (state) await purgeTenant(state.bigTenantId);
  }, 60_000);

  const rollups = () => getTenantDb(state.bigTenantId).read((tx) => storedRollups(tx));

  it('two-keys-shape: the list has four questions; the lag still asks the second, the new one is last', () => {
    const asked = questions(state);
    expect(asked).toHaveLength(4);
    expect(asked[1]?.name).toBe('sum of price by status');
    const { status, assignee, price } = state.fields;
    expect(asked[3]).toEqual({
      name: 'sum by two keys',
      reads: 'all',
      query: {
        typeId: state.typeId,
        groupBy: { field: status },
        thenBy: { field: assignee },
        measures: [{ fn: 'sum', field: price }],
      },
    });
  });

  it('two-keys-shape: a small run builds, answers, times saves during a rebuild and after a burst, compares, and is cleaned away', async () => {
    const sizes = { warmup: 1, calls: 3, whileBuilt: 2, burst: 6, afterBurst: 2, everyMs: 200 };
    const { schema } = scratch;
    const done = await withBench(state, { schema, sizes }, async (bench: Bench) => ({
      built: await buildPart(bench, 'B'),
      // B is there already: it is not timed again as a new one.
      together: await togetherPart(bench),
      answers: await answersPart(bench),
      rebuild: await lagPart(bench, 'rebuild'),
      burst: await lagPart(bench, 'burst'),
      check: await checkPart(bench),
      pid: bench.worker.proc.pid as number,
    }));
    expect(done.built).toMatchObject({ rollup: 'B', records: RECORDS_HERE, rows: 2 });
    expect(done.built.seconds).toBeGreaterThan(0);
    expect(done.built.batchMs).toBeGreaterThan(0);
    expect(Object.keys(done.together.seconds).sort()).toEqual(['A', 'B', 'C']);
    // Each call came from stored totals and equals the live answer, else the part throws.
    expect(done.answers.records).toBe(RECORDS_HERE);
    expect(done.answers.shapes.map((s) => s.ms.length)).toEqual([3, 3, 3, 3]);
    expect(done.answers.shapes.at(-1)?.name).toBe('sum by two keys');
    for (const ms of done.answers.shapes.at(-1)?.ms ?? []) expect(ms).toBeGreaterThan(0);
    expect(done.rebuild).toMatchObject({ records: RECORDS_HERE });
    expect(done.rebuild.paced).toHaveLength(2);
    expect(done.rebuild.rebuilds).toBeGreaterThanOrEqual(1);
    expect(done.burst.burst).toHaveLength(6);
    expect(done.burst.paced).toHaveLength(2);
    for (const ms of [...done.rebuild.paced, ...done.burst.burst, ...done.burst.paced]) {
      expect(ms).toBeGreaterThanOrEqual(0);
      expect(ms).toBeLessThan(2 * TOTALS_SYNC_SECONDS * 1000 + 30_000);
    }
    expect(done.check.unchecked).toEqual([]);
    expect([...new Set(done.check.slices.map((s) => s.rollup))].sort()).toEqual([
      'A',
      'B',
      'C',
      'D',
    ]);
    // Over so few records nothing of it is a reading.
    expect(() => buildReading({ 'build.A': done.built })).toThrow(NotMeasured);
    expect(() => answersReading({ answers: done.answers })).toThrow('of 2,000,000 records');

    // The worker is gone, the rollups are kept for the next part.
    expect(() => process.kill(done.pid, 0)).toThrow();
    const live = (await rollups()).filter((r) => r.state === 'live').map((r) => r.defHash);
    expect(live.sort()).toEqual(
      Object.values(rollupDefs(state))
        .map((d) => d.defHash)
        .sort(),
    );
    // The worker of a killed call may still be in a batch: the clean-up waits for the lock of the
    // stored totals, and what the batch left behind without a rollup goes too.
    const cleaned = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [state.bigTenantId]);
      await lockTotals({
        tenantId: state.bigTenantId,
        query: (text: string, params?: unknown[]) => c.query(text, params),
      } as TenantWriteTx);
      await c.query(
        `insert into tenant.totals_rollup_members (tenant_id, rollup_id, record_id, version, bucket)
         values ($1::uuid, $2::uuid, $3::uuid, 1, '-infinity')`,
        [state.bigTenantId, newId(), newId()],
      );
      let ended = false;
      const cleaning = clean(state, schema).finally(() => {
        ended = true;
      });
      await new Promise((r) => setTimeout(r, 500));
      expect(ended).toBe(false);
      await c.query('commit');
      return cleaning;
    });
    expect(cleaned).toBeGreaterThanOrEqual(4);
    expect(await rollups()).toEqual([]);
    const members = await getTenantDb(state.bigTenantId).read((tx) =>
      tx.query('select 1 from tenant.totals_rollup_members where tenant_id = $1::uuid', [
        state.bigTenantId,
      ]),
    );
    expect(members).toEqual([]);
    const left = await withConn('migrator', 'platform', (c) =>
      c.query('select 1 from platform.tenant_overrides where tenant_id = $1::uuid', [
        state.bigTenantId,
      ]),
    );
    expect(left).toEqual([]);
  }, 180_000);

  it('two-keys-live: an answer without `computedAt` gives no reading', async () => {
    const sizes = { warmup: 1, calls: 3, everyMs: 200 };
    const two = questions(state).at(-1) as Question;
    // `category` is a dimension of no rollup: the same question is answered, but on the records.
    const live: Question = {
      ...two,
      query: { ...two.query, thenBy: { field: state.fields.category } },
    };
    const { schema } = scratch;
    try {
      await withBench(state, { schema, sizes }, async (bench: Bench) => {
        await expect(answersPart(bench, [], [live])).rejects.toThrow(
          /^"sum by two keys": call 1 was computed on the records \(.+\), 0 of 3 calls timed$/,
        );
        // The question itself has its reading from the same rollups.
        const { shapes } = await answersPart(bench, [], [two]);
        expect(shapes.map((s) => s.ms.length)).toEqual([3]);
      });
    } finally {
      await clean(state, schema);
    }
  }, 180_000);

  it('the worker ends with the process that started it, killed as hard as can be', async () => {
    const config = JSON.stringify({ state, schema: scratch.schema });
    // A parent that starts the worker as the harness does, tells its id, and waits.
    const code = `import { spawnWorker } from './tools/kpi/totals-run.ts';
      const w = await spawnWorker(${config}); console.log('PID ' + w.proc.pid); setInterval(() => {}, 1000);`;
    const parent = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const pid = await new Promise<number>((resolve, reject) => {
      let out = '';
      parent.stdout.on('data', (chunk) => {
        out += chunk;
        const m = /PID (\d+)\n/.exec(out);
        if (m) resolve(Number(m[1]));
      });
      parent.on('exit', () => reject(new Error('the parent ended')));
    });
    process.kill(pid, 0);
    parent.kill('SIGKILL');
    const gone = () => {
      try {
        // A zombie that nobody reaps is an ended process too.
        return execFileSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' })
          .trim()
          .startsWith('Z');
      } catch {
        return true;
      }
    };
    const until = Date.now() + 40_000;
    while (!gone() && Date.now() < until) await new Promise((r) => setTimeout(r, 200));
    expect(gone()).toBe(true);
  }, 90_000);
});
