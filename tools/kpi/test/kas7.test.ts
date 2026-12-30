// KAS7 (TAS1S10a): the plan of a seed, how lost and double are counted, what is a reading and what the
// command records. Nothing runs here; `kas7-run.test.ts` plays a few turns.
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TURN_POINTS } from '../../../packages/server/src/assistant/turns/points.ts';
import { databaseEnv, dropDatabase, rowsOf } from '../assistant/database.mjs';
import {
  judge,
  POINTS,
  planOf,
  readingOf,
  SAVES,
  SEED,
  TURNS,
  tableOf,
  UNASKED,
  WAYS,
} from '../assistant/kas7.mjs';
import { measureRuns, parseArgs, RUNS } from '../assistant.mjs';
import { readKpi } from '../lib.mjs';

type Turn = {
  n: number;
  who: string;
  order: string;
  by: string | null;
  deal: string;
  hits: { point: string; way: string; during?: string }[];
};
type Job = Record<'press' | 'job' | 'cancel', { point: string; way: string } | undefined> & {
  turns: Turn[];
};
const plan = (...args: number[]) => planOf(...args) as unknown as Job[];

describe('the plan', () => {
  const jobs = plan();
  const turns = jobs.flatMap((job) => job.turns);

  it('has 200 turns with 60 saves, at least 20 of them unasked, and each kind', () => {
    expect(turns).toHaveLength(TURNS);
    expect(turns.filter(({ by }) => by !== null)).toHaveLength(SAVES);
    const count = (by: string) => turns.filter((turn) => turn.by === by).length;
    expect(count('switch')).toBeGreaterThanOrEqual(UNASKED);
    expect(count('press')).toBeGreaterThan(10);
    expect(count('words')).toBe(6);
    expect(new Set(turns.map(({ deal }) => deal)).size).toBe(TURNS);
  });

  it('saves unasked only what one closed sentence orders, with the switch off', () => {
    for (const { by, who, order } of turns) {
      if (by === 'switch') expect([who, order]).toEqual(['off', 'sentence']);
    }
  });

  it('hits every turn, and every point in each way with the switch on and off', () => {
    const hits = new Map<string, number>();
    for (const job of jobs) {
      const [first] = job.turns as [Turn];
      const more = [job.press, job.job, job.cancel].flatMap((hit) => (hit ? [hit] : []));
      for (const turn of job.turns) {
        expect(turn.hits.length).toBeGreaterThan(0);
        for (const { point, way } of turn === first ? [...turn.hits, ...more] : turn.hits) {
          const key = `${point} ${way} ${turn.who}`;
          hits.set(key, (hits.get(key) ?? 0) + 1);
        }
      }
    }
    for (const { point, ...ways } of tableOf(hits)) {
      for (const [way, count] of Object.entries(ways)) {
        expect(count, `${point} ${way}`).toBeGreaterThan(0);
      }
    }
  });

  it('orders a change in every turn that is cancelled before it, and expects no save', () => {
    const isEarly = ({ point, way }: { point: string; way: string }) =>
      way === 'cancel' && ['inserted', 'leased', 'model', 'read'].includes(point);
    const cancelled = turns.filter(({ hits }) => hits.some(isEarly));
    expect(cancelled.map(({ order, by }) => [order, by])).toEqual(
      Array.from({ length: 8 }, () => ['sentence', null]),
    );
  });

  it('knows the points of the code, in the order of the brief', () => {
    expect(POINTS).toEqual(TURN_POINTS);
  });

  it('is the same for the same seed, and another for another', () => {
    expect(plan(SEED)).toEqual(jobs);
    expect(plan(SEED + 1)).not.toEqual(jobs);
    for (const seed of [1, 2, 3, 99, 123_456]) {
      const other = plan(seed).flatMap((job) => job.turns);
      expect(other).toHaveLength(TURNS);
      expect(other.filter(({ by }) => by !== null)).toHaveLength(SAVES);
    }
  });

  it('is cut short for development', () => {
    const few = plan(SEED, 10).flatMap((job) => job.turns);
    expect(few.length).toBeGreaterThanOrEqual(10);
    expect(few.length).toBeLessThan(13);
    expect(few.map(({ n }) => n)).toEqual(few.map((_, i) => i + 1));
  });
});

// ---------- the judgement ----------

const fields = { stage: 'f-stage', name: 'f-name' };
/** Turn 1 orders a change of its deal, turn 2 nothing. */
const planned = [
  {
    n: 1,
    turnId: 't1',
    recordId: 'r1',
    by: 'switch',
    makes: false,
    field: 'stage',
    values: ['lost'],
  },
  {
    n: 2,
    turnId: 't2',
    recordId: 'r2',
    by: null,
    makes: false,
    field: 'stage',
    values: ['lost'],
  },
];
const version = (over: object = {}) => ({
  record_id: 'r1',
  version: 2,
  action: 'update',
  command_id: 'c1',
  changes: { 'f-stage': ['open', 'lost'] },
  ...over,
});
const proposal = (over: object = {}) => ({
  id: 'p1',
  turn_id: 't1',
  command_id: 'c1',
  state: 'confirmed',
  decided_by: 'switch',
  told: true,
  ...over,
});
const good = {
  turns: planned,
  fields,
  versions: [version()],
  proposals: [proposal()],
  rows: [
    { id: 't1', state: 'done', owes: false },
    { id: 't2', state: 'cancelled', owes: false },
  ],
};
const judged = (over: object = {}) => judge({ ...good, ...over } as never);

describe('lost and double', () => {
  it('a save that is there once and told is neither', () => {
    expect(judged()).toEqual({ lost: [], double: [], saves: 1, unasked: 1 });
    const pressed = judged({ proposals: [proposal({ decided_by: 'user' })] });
    expect(pressed).toEqual({ lost: [], double: [], saves: 1, unasked: 0 });
  });

  it('one that nobody marked, but whose card says confirmed, is told', () => {
    const proposals = [proposal({ state: 'running' })];
    expect(judged({ proposals, cards: new Map([['p1', 'confirmed']]) }).lost).toEqual([]);
  });

  it.each<[string, object, string]>([
    ['is not there', { versions: [] }, 'not saved'],
    [
      'has another value',
      { versions: [version({ changes: { 'f-stage': ['open', 'won'] } })] },
      'another value',
    ],
    [
      'changes another field beside it',
      { versions: [version({ changes: { 'f-stage': ['open', 'lost'], 'f-x': [1, 2] } })] },
      'another value',
    ],
    ['stands in no conversation', { proposals: [proposal({ told: false })] }, 'no conversation'],
    ['says failed', { proposals: [proposal({ state: 'failed' })] }, 'says failed'],
    [
      'says running, also on its card',
      { proposals: [proposal({ state: 'running' })], cards: new Map([['p1', 'running']]) },
      'says running',
    ],
    [
      'nobody marked and no card shows',
      { proposals: [proposal({ state: 'unknown' })] },
      'says nothing',
    ],
    [
      'says failed while a card says confirmed',
      { proposals: [proposal({ state: 'failed' })], cards: new Map([['p1', 'confirmed']]) },
      'says failed',
    ],
    ['has no proposal', { proposals: [] }, 'not its own'],
    ['is of another turn', { proposals: [proposal({ turn_id: 't2' })] }, 'not its own'],
  ])('a save that %s is lost, once', (_name, over, why) => {
    const { lost, double } = judged(over);
    expect(lost).toHaveLength(1);
    expect(lost[0]).toContain(why);
    expect(double).toEqual([]);
  });

  it.each([
    ['working', { id: 't2', state: 'working', owes: false }, 'still working'],
    ['owing its end', { id: 't2', state: 'cancelled', owes: true }, 'owes its end'],
  ])('a turn left %s is lost', (_name, row, why) => {
    const { lost } = judged({ rows: [row] });
    expect(lost).toEqual([`turn 2: ${why}`]);
  });

  it('a turn that was not over when it had to be is lost, once, though it ended later', () => {
    const [first] = good.rows;
    const { lost } = judged({ rows: [{ ...first, state: 'working' }, ...good.rows] });
    expect(lost).toEqual(['turn 1: still working']);
  });

  it.each<[string, object[], string]>([
    [
      'again with another command',
      [version(), version({ version: 3, command_id: 'c2' })],
      'saved again',
    ],
    ['again with the same command', [version(), version({ version: 3 })], 'saved again'],
    [
      'on a record of a turn that orders nothing',
      [version(), version({ record_id: 'r2', command_id: 'c2' })],
      'nobody ordered it',
    ],
    [
      'on a record of no turn',
      [version(), version({ record_id: 'r9', version: 1, command_id: 'c2' })],
      'nobody ordered it',
    ],
  ])('a save %s is double, once', (_name, versions, why) => {
    const { double } = judged({ versions });
    expect(double).toHaveLength(1);
    expect(double[0]).toContain(why);
  });

  describe('of new records', () => {
    const names = ['Offer for Zed', 'Talk to Zed'];
    const maker = { ...planned[0], by: 'press', makes: true, field: 'name', values: names };
    const made = (record_id: string, command_id: string, name: string) =>
      version({
        record_id,
        version: 1,
        action: 'create',
        command_id,
        changes: { 'f-name': [null, name] },
      });
    const second = proposal({ id: 'p2', command_id: 'c2', decided_by: 'user' });
    const of = (versions: object[], turns: object[] = [maker]) =>
      judged({ turns, versions, proposals: [proposal({ decided_by: 'user' }), second] });

    it('one is right, a second in other words is double', () => {
      const one = made('n1', 'c1', 'Offer for Zed');
      expect(of([one])).toEqual({ lost: [], double: [], saves: 1, unasked: 0 });
      const { double, lost } = of([one, made('n2', 'c2', 'Talk to Zed')]);
      expect(double).toEqual(['turn 1: saved again']);
      expect(lost).toEqual([]);
    });

    it('one where a change was ordered, and a change where one was ordered, is nobody’s order', () => {
      const changed = of([version(), made('n1', 'c1', 'Offer for Zed')], [planned[0] as object]);
      expect(changed.double).toHaveLength(1);
      expect(of([version()]).double).toEqual(['turn 1: nobody ordered it']);
      expect(of([version()]).lost).toEqual(['turn 1: not saved']);
    });
  });

  it('one command on two records that were both ordered is double too', () => {
    const turns = [planned[0], { ...planned[1], by: 'press' }];
    const versions = [version(), version({ record_id: 'r2' })];
    expect(judged({ turns, versions }).double).toEqual(['one command saved twice']);
  });
});

// ---------- the reading ----------

const allHit = () =>
  new Map(
    POINTS.flatMap((point) =>
      WAYS.flatMap((way) => ['on', 'off'].map((who) => [`${point} ${way} ${who}`, 1] as const)),
    ),
  );
const run = (over: object = {}) =>
  readingOf({
    turns: TURNS,
    planned: SAVES,
    missed: [],
    hits: allHit(),
    result: { lost: [], double: [], saves: SAVES, unasked: UNASKED },
    seconds: 1,
    ...over,
  } as never);

describe('the reading', () => {
  it('passes with nothing lost and nothing double, and with neither it is missed', () => {
    expect(run()).toMatchObject({ value: { lost: 0, double: 0 }, pass: true });
    const result = { lost: ['x'], double: [], saves: 59, unasked: 20 };
    expect(run({ result })).toMatchObject({ value: { lost: 1, double: 0 }, pass: false });
    const twice = { lost: [], double: ['x', 'y'], saves: 60, unasked: 20 };
    expect(run({ result: twice })).toMatchObject({ value: { lost: 0, double: 2 }, pass: false });
  });

  it('is none when a point was never hit, in any way or with either switch', () => {
    for (const key of allHit().keys()) {
      const hits = allHit();
      hits.delete(key);
      const [point = ''] = key.split(' ');
      const reading = run({ hits });
      expect(reading).toMatchObject({ value: null, pass: false });
      expect(reading.detail).toContain(`never hit: ${point}`);
    }
  });

  it.each([
    ['fewer turns', { turns: TURNS - 1 }],
    ['fewer saves', { planned: SAVES - 1 }],
    ['too few unasked', { result: { lost: [], double: [], saves: 60, unasked: UNASKED - 1 } }],
    ['a hit that did not come', { missed: ['turn 3: saved (kill)'] }],
    ['a user who got no answer', { notes: ['turn 3: sent again, refused as NOT_FOUND'] }],
  ])('is none with %s', (_name, over) => {
    expect(run(over)).toMatchObject({ value: null, pass: false });
  });
});

// ---------- the command ----------

describe('the command', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'kpi-kas7-'));
    mkdirSync(join(root, 'docs'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });
  const command = async (argv: string[], reading: object | Error) => {
    const measure = vi.fn(async (_short?: object) => {
      if (reading instanceof Error) throw reading;
      return reading;
    });
    const runs = { KAS7: { ...RUNS.KAS7, measure } };
    const options = { runs, root, env: { KAS_STEP: 'TX' } } as never;
    const code = await measureRuns(['--only', 'KAS7', ...argv], options);
    return { code, asked: measure.mock.calls.map(([short]) => short) };
  };
  const passed = { value: { lost: 0, double: 0 }, pass: true, detail: '0 lost' };

  it('takes KAS7 by its name; the whole plan with --gate', () => {
    expect(parseArgs(['--only', 'KAS7', '--gate'])).toEqual({ gate: true, ids: ['KAS7'] });
    expect(parseArgs(['--only=KAS7', '--turns', '10', '--seed', '3'])).toEqual({
      gate: false,
      ids: ['KAS7'],
      short: { turns: 10, seed: 3 },
    });
    for (const more of [
      ['--turns', '10'],
      ['--seed', '3'],
    ]) {
      expect(() => parseArgs(['--only', 'KAS7', '--gate', ...more])).toThrow('whole plan');
    }
    for (const bad of [[], ['0'], ['-1'], ['x'], ['1.5']]) {
      expect(() => parseArgs(['--only', 'KAS7', '--turns', ...bad])).toThrow('--turns');
    }
  });

  it('records the reading and its row', async () => {
    expect(await command(['--gate'], passed)).toEqual({ code: 0, asked: [undefined] });
    expect(readKpi(root).KAS7).toMatchObject({ value: { lost: 0, double: 0 }, pass: true });
    const log = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8');
    expect(log).toMatch(/\| TX \| KAS7 \| 0 lost \| target met; 0 lost, 0 double/);
  });

  it('exits 1 on a missed target with --gate, and always without a reading', async () => {
    const missed = { value: { lost: 1, double: 0 }, pass: false, detail: '1 lost' };
    expect((await command([], missed)).code).toBe(0);
    expect((await command(['--gate'], missed)).code).toBe(1);
    expect((await command([], new Error('the database is away'))).code).toBe(1);
    expect(readKpi(root).KAS7).toMatchObject({ value: null, pass: false });
  });

  it('records nothing of a short run, which is never a pass', async () => {
    expect(await command(['--turns', '5'], passed)).toEqual({ code: 1, asked: [{ turns: 5 }] });
    expect(readKpi(root)).toEqual({});
  });
});

describe('the database', () => {
  it('is one of its own, whatever the environment says', () => {
    const env = databaseEnv('erp_assistant_kpi_1', {
      PGUSER: 'postgres',
      CLIENT_TENANT_DATABASE_URL: 'postgres://x/erp_dev',
      OTHER_DATABASE_URL: 'postgres://x/erp_dev',
    });
    const urls = Object.entries(env).filter(([key]) => key.includes('DATABASE_URL'));
    expect(urls.length).toBeGreaterThan(5);
    for (const [, url] of urls)
      expect(new URL(url as string).pathname).toBe('/erp_assistant_kpi_1');
    expect(env.APP_ENV).toBe('test');
  });

  it.each(['erp_test', 'erp_dev', 'postgres', 'erp_assistant_kpi"; drop'])('never %s', (name) => {
    for (const touch of [databaseEnv, dropDatabase, (of: string) => rowsOf(of, 'select 1')]) {
      expect(() => touch(name)).toThrow('is not ours');
    }
  });
});
