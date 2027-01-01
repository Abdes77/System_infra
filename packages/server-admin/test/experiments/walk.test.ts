// The walk over the tenants (TAB2S11b): who is passed by and who is visited, what a page costs, and that every
// tenant is reached when a tick has no time left, dies, or loses its lease. Most tenants here are only an index row:
// one that is gone has no feature and is visited.
import { authDb, getTenantDb, platformApi, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  grantTenantFeature,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { readTenantTest } from '@erp/server/experiments';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  daysAgo,
  deleteIndexRows,
  endedAt,
  plantIndexRow,
  plantTest,
  plantUnits,
  unitCounts,
} from '../../../server/test/experiments/planted-tests.ts';
import { closingStep } from '../../src/experiments/close.ts';
import { LATE_MS, TICK_MS } from '../../src/experiments/pace.ts';
import { mendIndexStep } from '../../src/experiments/steps/mend-index.ts';
import { upkeepStep } from '../../src/experiments/steps/upkeep.ts';
import { experimentsPart, type PlatformTickStep } from '../../src/experiments/tick.ts';
import {
  answerOf,
  notePosition,
  UNFLUSHED,
  type Walk,
  walkTenants,
} from '../../src/experiments/walk.ts';
import { readCursor } from '../../src/fleet/cursors.ts';
import { FLEET_STOP_MARGIN_MS } from '../../src/fleet/tick.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const seam = vi.hoisted(() => ({
  /** The tenants whose features were asked for one by one, in order. */
  asked: [] as string[],
  /** Runs before each such question is answered. */
  beforeAnswer: async (_id: string): Promise<void> => {},
  /** Every statement on the platform's connection of the staff. */
  statements: [] as string[],
  /** Runs before each of them. */
  beforeStatement: (_text: string): void => {},
  /** What the walk gets for the rows of a statement. */
  answer: (_text: string, rows: unknown[]): unknown[] => rows,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    authDb: (...args: Parameters<typeof real.authDb>) => {
      const db = real.authDb(...args);
      const query = async (text: string, params?: readonly unknown[]) => {
        seam.statements.push(text);
        seam.beforeStatement(text);
        return seam.answer(text, await db.query(text, params));
      };
      return { ...db, query };
    },
    platformApi: (...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      return {
        ...api,
        tenant_runtime: async (id: string) => {
          seam.asked.push(id);
          await seam.beforeAnswer(id);
          return api.tenant_runtime(id);
        },
      };
    },
  };
});

const FEATURE = 'experiments.core';
const ROOT = `tab2s11b_${newId().replaceAll('-', '').slice(-10)}`;
const PLENTY = 60_000;
const TICK_EVERY = 30_000;
const DAY = 86_400_000;
const NOW = new Date('2027-01-05T10:00:00.000Z');
const later = (ms: number, from = NOW) => new Date(from.getTime() + ms);

let prefix = '';
const tenants: TestTenant[] = [];
/** Ids that have an index row and no tenant. */
const strays: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
});
beforeEach(() => {
  prefix = `${ROOT}_${newId().slice(-8)}`;
  seam.asked.length = 0;
  seam.statements.length = 0;
  seam.beforeAnswer = async () => {};
  seam.beforeStatement = () => {};
  seam.answer = (_text, rows) => rows;
});
afterAll(async () => {
  seam.beforeAnswer = async () => {};
  seam.beforeStatement = () => {};
  seam.answer = (_text, rows) => rows;
  const ids = tenants.map(({ tenantId }) => tenantId);
  await deleteIndexRows([...ids, ...strays]);
  for (const id of ids) await purgeTenant(id);
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.job_cursors where name like $1', [`${ROOT}%`]);
    await c.query('delete from platform.tenant_overrides where tenant_id = any($1::uuid[])', [
      strays,
    ]);
    await c.query('delete from platform.tenants where id = any($1::uuid[])', [strays]);
    await c.query('delete from platform.plan_features where plan_key like $1', [`${ROOT}%`]);
  });
});

/** `count` tenants of which nothing is left but an index row, in the order of the walk. */
async function gone(count: number): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newId()).sort();
  strays.push(...ids);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.experiment_index (tenant_id, test_id, kind, state, rev)
       select id, gen_random_uuid(), 'standin.tenant', 'running', 1 from unnest($1::uuid[]) id`,
      [ids],
    ),
  );
  return ids;
}
async function newTenant(opts: Parameters<typeof createTestTenant>[0] = {}): Promise<TestTenant> {
  const t = await createTestTenant(opts);
  tenants.push(t);
  return t;
}
const override = (id: string, features: Record<string, boolean>) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set features = excluded.features`,
      [id, JSON.stringify(features)],
    ),
  );

/** A step that walks as `closing` does, or as `over` says, and what it visited. */
function walker(over: Partial<Walk> = {}) {
  const visited: string[] = [];
  const step: PlatformTickStep = {
    name: 'walker',
    run: (ctx) =>
      walkTenants(ctx, {
        name: 'walker',
        everySeconds: 300,
        openOnly: true,
        visit: async (tenantId) => {
          visited.push(tenantId);
          return { units: 1 };
        },
        ...over,
      }),
  };
  return { step, visited };
}
const DAILY = { everySeconds: DAY / 1000, openOnly: false } as const;

const run = (
  step: PlatformTickStep,
  tenantIds: readonly string[],
  { now = NOW, left = () => PLENTY }: { now?: Date; left?: () => number } = {},
) => step.run({ now, left, tenantIds, cursorPrefix: prefix });
/** The position among the tenants that are gone, or among those of `databaseId`. */
const cursorOf = (databaseId?: string) =>
  readCursor(`${prefix}.experiments.walker${databaseId ? `:${databaseId}` : ''}`);
const times = (visited: readonly string[]) => {
  const counts = new Map<string, number>();
  for (const id of visited) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
};
/** The pages the walk read. */
const pages = () => seam.statements.filter((text) => text.includes('platform.experiment_index'));

describe('who is visited', () => {
  it('the set read and tenant_runtime agree', async () => {
    const plan = `${ROOT}_plan`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        FEATURE,
      ]);
      await c.query(`insert into platform.plans (key, name) values ($1, 'With tests')`, [plan]);
      await c.query('insert into platform.plan_features (plan_key, feature_key) values ($1, $2)', [
        plan,
        FEATURE,
      ]);
    });
    const [stray] = await gone(1);
    const wanted = new Map<string, boolean>([[stray as string, false]]);
    const home = new Map<string, string>();
    for (const { id: database } of tenantDatabases()) {
      for (const planKey of [undefined, plan]) {
        for (const status of ['active', 'closed'] as const) {
          for (const on of [undefined, true, false]) {
            const { tenantId } = await newTenant({
              database,
              status,
              ...(planKey ? { planKey } : {}),
            });
            if (on !== undefined) await override(tenantId, { [FEATURE]: on });
            await plantIndexRow(tenantId, newId(), 'running');
            wanted.set(tenantId, status === 'active' && (on ?? planKey !== undefined));
            home.set(tenantId, database);
          }
        }
      }
    }
    // The order of the walk: who is gone, then database by database.
    const place = (id: string) => `${home.get(id) ?? ''} ${id}`;
    const ids = [...wanted.keys()].sort((x, y) => (place(x) < place(y) ? -1 : 1));
    const without = ids.filter((id) => !wanted.get(id));
    for (const id of ids) {
      const runtime = await platformApi('admin').tenant_runtime(id);
      const has = runtime?.status !== 'closed' && runtime?.features.includes(FEATURE);
      expect(has ?? false, id).toBe(wanted.get(id));
    }
    seam.asked.length = 0;
    const { step, visited } = walker();
    expect(await run(step, ids)).toEqual({ units: without.length });
    // Whom the set read passes by nobody asks for; the others are asked for, and visited all the same.
    expect(seam.asked).toEqual(without);
    expect(visited).toEqual(without);

    // The walk that visits all of them says so of nobody.
    const all = walker({ ...DAILY, name: 'all', withFeature: true });
    await run(all.step, ids);
    expect(all.visited).toEqual(ids);
  });

  it('tenant_runtime is asked again right before a visit', async () => {
    const [first, back] = (await Promise.all([newTenant(), newTenant()])).sort((x, y) =>
      x.tenantId < y.tenantId ? -1 : 1,
    ) as [TestTenant, TestTenant];
    const tests = new Map<TestTenant, string>();
    for (const t of [first, back]) {
      tests.set(t, await plantTest(t));
      await plantIndexRow(t.tenantId, tests.get(t) as string, 'running', 2);
    }
    // The page is read, and the first tenant is being worked on, when the second gets its feature back.
    seam.beforeAnswer = async (id) => {
      if (id === first.tenantId) await grantTenantFeature(back.tenantId, FEATURE);
    };
    expect(await run(closingStep, [first.tenantId, back.tenantId])).toEqual({ units: 1 });
    expect(seam.asked).toEqual([first.tenantId, back.tenantId]);
    const stateOf = async (t: TestTenant) =>
      (await readTenantTest(getTenantDb(t.tenantId, 'admin'), tests.get(t) as string))?.state;
    expect(await stateOf(first)).toBe('ended');
    expect(await stateOf(back)).toBe('running');
  });

  it('a feature that is lost after the page was read is seen by the next pass', async () => {
    const { tenantId: stray, databaseId } = await newTenant();
    const t = await newTenant({ database: databaseId });
    await grantTenantFeature(t.tenantId, FEATURE);
    for (const id of [stray, t.tenantId]) await plantIndexRow(id, newId(), 'running');
    const ids = [stray, t.tenantId];
    const { step, visited } = walker();
    // Both on one page. The id of the one without the feature is older, so it is asked for first.
    seam.beforeAnswer = (id) =>
      id === stray ? override(t.tenantId, {}).then(() => {}) : Promise.resolve();
    await run(step, ids);
    expect(visited).toEqual([stray]);
    await run(step, ids, { now: later(300_000) });
    expect(visited).toEqual([stray, stray, t.tenantId]);
  });
});

describe('one tenant beside another', () => {
  it('a set read that is wrong of everybody, and a row that names the test of another tenant, touch nobody else', async () => {
    const [has, lost] = [await newTenant(), await newTenant()];
    await grantTenantFeature(has.tenantId, FEATURE);
    const ids = [has.tenantId, lost.tenantId];
    const [running, stolen, old] = [
      await plantTest(has),
      await plantTest(has),
      await plantTest(has, endedAt(daysAgo(40, NOW))),
    ];
    const own = await plantTest(lost);
    await plantUnits(has, old, 3);
    await plantIndexRow(has.tenantId, running, 'running', 2);
    await plantIndexRow(lost.tenantId, own, 'running', 2);
    // The index says that a test of `has` is one of `lost`.
    await plantIndexRow(lost.tenantId, stolen, 'running', 2);
    const stateOf = async (t: TestTenant, id: string) =>
      (await readTenantTest(getTenantDb(t.tenantId, 'admin'), id))?.state;
    const untouched = async () => {
      expect(await stateOf(has, running)).toBe('running');
      expect(await stateOf(has, stolen)).toBe('running');
      expect(await unitCounts(has)).toEqual({ [old]: 3 });
    };

    // The page says of each tenant the opposite of what is true.
    let lies = 0;
    seam.answer = (text, rows) =>
      text.includes('platform.experiment_index i') && text.includes('as has')
        ? (rows as { id: string; has: boolean }[]).map((row) => {
            lies += 1;
            return { ...row, has: !row.has };
          })
        : rows;
    for (const step of [closingStep, upkeepStep]) {
      expect(await run(step, ids), step.name).toEqual({ units: 0 });
    }
    expect(lies).toBe(4);
    // Whom it wrongly calls without the feature is asked for, and that answer decides.
    expect(seam.asked).toEqual([has.tenantId, has.tenantId]);
    await untouched();
    // Whom it wrongly calls with the feature waits for the next pass.
    expect(await stateOf(lost, own)).toBe('running');

    seam.answer = (_text, rows) => rows;
    expect(await run(closingStep, ids, { now: later(300_000) })).toEqual({ units: 1 });
    expect(await run(upkeepStep, ids, { now: later(DAY) })).toEqual({ units: 0 });
    expect(await stateOf(lost, own)).toBe('ended');
    await untouched();
    // The false row goes; the test it named is another tenant's and stays as it is.
    expect(await run(mendIndexStep, ids, { now: later(DAY) })).toEqual({ units: 1 });
    await untouched();
  });
});

describe('what a page costs', () => {
  it('500 tenants cost one statement', async () => {
    const model = await newTenant();
    const ids = Array.from({ length: 501 }, () => newId()).sort();
    strays.push(...ids);
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        `insert into platform.tenants
         select r.* from platform.tenants t cross join unnest($2::uuid[]) s(new_id)
          cross join lateral jsonb_populate_record(null::platform.tenants, to_jsonb(t)
            || jsonb_build_object('id', new_id, 'subdomain', 's' || right(replace(new_id::text, '-', ''), 20))) r
          where t.id = $1::uuid`,
        [model.tenantId, ids],
      );
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, features)
         select id, jsonb_build_object($2::text, true) from unnest($1::uuid[]) id`,
        [ids, FEATURE],
      );
      await c.query(
        `insert into platform.experiment_index (tenant_id, test_id, kind, state, rev)
         select id, gen_random_uuid(), 'standin.tenant', 'running', 1 from unnest($1::uuid[]) id`,
        [ids],
      );
    });
    const { step, visited } = walker();
    expect(await run(step, ids.slice(0, 500))).toEqual({ units: 0 });
    // The second page is the one that finds nobody after the last.
    expect(pages()).toHaveLength(2);
    expect(seam.asked).toEqual([]);
    expect(visited).toEqual([]);

    seam.statements.length = 0;
    await run(step, ids, { now: later(300_000) });
    expect(pages()).toHaveLength(3);
    // And none of them names a table of the tenants.
    expect(seam.statements.join()).not.toMatch(/\btenant\./);
  });

  it('a walk that visits everybody reads 100 at a time and asks for nobody in the page', async () => {
    const ids = await gone(101);
    const { step, visited } = walker({ ...DAILY, withFeature: true });
    await run(step, ids);
    expect(pages()).toHaveLength(3);
    expect(visited).toEqual(ids);
  });
});

/** The clock of a tick: `spend` lets time go by; `spent`: what earlier steps had of it after the first question. */
function tickClock(spent = 0) {
  let left = PLENTY;
  let first = true;
  return {
    spend: (ms: number) => {
      left -= ms;
    },
    left: () => {
      const answer = left;
      // The step that asked first took `spent`.
      if (first) left -= spent;
      first = false;
      return answer;
    },
  };
}

describe('the time of the tick', () => {
  it('closing does not stop for the time of the tick', async () => {
    const ids = await gone(12);
    const visitFor = (clock: { spend(ms: number): void }, into: string[]) => ({
      visit: async (id: string) => {
        into.push(id);
        clock.spend(1_000);
        return { units: 1 };
      },
    });
    const clock = tickClock(TICK_MS);
    const visited: string[] = [];
    const { step } = walker(visitFor(clock, visited));
    expect(await run(step, ids, { left: clock.left })).toEqual({ units: 12 });
    expect(visited).toEqual(ids);

    // Only the budget stops it: 60 seconds with a margin of two.
    const short = tickClock(PLENTY - FLEET_STOP_MARGIN_MS - 3_000);
    const some: string[] = [];
    const again = walker(visitFor(short, some));
    const now = later(300_000);
    expect(await run(again.step, ids, { now, left: short.left })).toEqual({
      units: 4,
      stopped: 'budget',
    });
    expect(some).toEqual(ids.slice(0, 4));

    // The same clock, and a walk that can wait.
    const full = tickClock(TICK_MS);
    const few: string[] = [];
    const daily = walker({ ...DAILY, name: 'daily', ...visitFor(full, few) });
    expect(await run(daily.step, ids, { left: full.left })).toEqual({
      units: 1,
      stopped: 'budget',
    });
    expect(few).toEqual(ids.slice(0, 1));
  });

  it('a daily walk goes on with the first tenant not done', async () => {
    const ids = await gone(7);
    let clock = tickClock();
    const visited: string[] = [];
    const { step } = walker({
      ...DAILY,
      visit: async (id) => {
        visited.push(id);
        clock.spend(20);
        return { units: 1 };
      },
    });
    const perTick: number[] = [];
    for (let tick = 0; tick < 5; tick += 1) {
      clock = tickClock(TICK_MS);
      const now = later(tick * TICK_EVERY);
      const { units, stopped } = await run(step, ids, { now, left: clock.left });
      perTick.push(units);
      const { start, after, done } = (await cursorOf()) ?? {};
      expect({ start, after }).toEqual({ start: NOW.toISOString(), after: visited.at(-1) });
      expect(done).toBe(stopped === undefined);
    }
    // 50 ms are three visits of 20 ms; the pass ends in its third tick and nothing is done after it.
    expect(perTick).toEqual([3, 3, 1, 0, 0]);
    expect(visited).toEqual(ids);
  });

  it('in a tick that something made late a daily walk has a short share, and still visits somebody', async () => {
    const ids = await gone(9);
    const visited: string[] = [];
    let clock = tickClock();
    let visitMs = 10;
    const { step } = walker({
      ...DAILY,
      visit: async (id) => {
        visited.push(id);
        clock.spend(visitMs);
        return { units: 1 };
      },
    });
    const tickAt = async (tick: number, spent: number) => {
      clock = tickClock(spent);
      return (await run(step, ids, { now: later(tick * TICK_EVERY), left: clock.left })).units;
    };
    expect(await tickAt(0, TICK_MS)).toBe(5);
    expect(await tickAt(1, LATE_MS)).toBe(2);
    visitMs = 500;
    expect(await tickAt(2, LATE_MS + 5_000)).toBe(1);
    expect(await tickAt(3, LATE_MS)).toBe(1);
    expect(visited).toEqual(ids);
  });

  it('a position is written without a wait for the disk, by whoever holds the lease last', async () => {
    const ids = await gone(130);
    const { step } = walker();
    await run(step, ids);
    const writes = seam.statements.filter((text) =>
      text.includes('insert into platform.job_cursors'),
    );
    expect(writes.length).toBeGreaterThan(1);
    for (const text of writes) expect(text).toContain(UNFLUSHED);
    expect(seam.statements.filter((text) => /^\s*(insert|update)\b/.test(text))).toEqual([]);

    // Only the transaction of the note itself goes without that wait.
    const setting = `select current_setting('synchronous_commit') as value`;
    await withConn('migrator', 'platform', async (c) => {
      // The servers of the tests never wait for the disk; this connection does, like a hosted one.
      await c.query('set synchronous_commit = on');
      await c.query('begin');
      await c.query(`with ${UNFLUSHED} select * from unflushed`);
      expect(await c.query(setting)).toEqual([{ value: 'off' }]);
      await c.query('commit');
      expect(await c.query(setting)).toEqual([{ value: 'on' }]);
    });

    const name = `${prefix}.experiments.note`;
    for (const after of ids.slice(0, 2)) await notePosition(name, { after });
    expect(await readCursor(name)).toEqual({ after: ids[1] });
  });

  it('a page that takes the whole share leaves time for a visit', async () => {
    const ids = await gone(3);
    let clock = tickClock();
    seam.beforeStatement = (text) => {
      if (text.includes('platform.experiment_index')) clock.spend(400);
    };
    const { step, visited } = walker(DAILY);
    for (let tick = 0; tick < 2; tick += 1) {
      clock = tickClock(TICK_MS);
      await run(step, ids, { now: later(tick * TICK_EVERY), left: clock.left });
    }
    expect(visited).toEqual(ids);
  });

  it('a database that does not answer is waited for once in a pass of several ticks', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const ids: string[] = [];
    const { databaseId } = await newTenant();
    for (let i = 0; i < 4; i += 1) {
      const { tenantId } = await newTenant({ database: databaseId });
      await plantIndexRow(tenantId, newId(), 'running');
      ids.push(tenantId);
    }
    ids.sort();
    let clock = tickClock();
    let answers = false;
    const visited: string[] = [];
    const { step } = walker({
      ...DAILY,
      visit: async (id) => {
        visited.push(id);
        if (!answers) clock.spend(5_000);
        await answerOf(answers ? Promise.resolve() : new Promise<void>(() => {}));
        return { units: 1 };
      },
    });
    for (let tick = 0; tick < 2; tick += 1) {
      clock = tickClock(TICK_MS);
      await run(step, ids, { now: later(tick * TICK_EVERY), left: clock.left });
    }
    expect(visited).toEqual(ids.slice(0, 1));
    expect(await cursorOf(databaseId)).toMatchObject({ done: true });
    // The next pass asks it again.
    answers = true;
    await run(step, ids, { now: later(DAY) });
    expect(visited.slice(1)).toEqual(ids);
  }, 30_000);

  it('a daily pass of 5,000 tenants ends within its day', async () => {
    const ids = await gone(5_000);
    let clock = tickClock();
    seam.beforeStatement = (text) => {
      if (text.includes('platform.experiment_index')) clock.spend(60);
    };
    const visited: string[] = [];
    // About four times what a visit of `mend-index` took when it was measured.
    const { step } = walker({
      ...DAILY,
      visit: async (id) => {
        visited.push(id);
        clock.spend(10);
        return { units: 1 };
      },
    });
    let ticks = 0;
    let stopped: string | undefined;
    do {
      clock = tickClock(TICK_MS);
      ({ stopped } = await run(step, ids, {
        now: later(ticks * TICK_EVERY),
        left: clock.left,
      }));
      ticks += 1;
    } while (stopped && ticks <= DAY / TICK_EVERY);
    expect(ticks).toBeLessThanOrEqual(DAY / TICK_EVERY);
    // Five visits a tick, and one more tick that finds nobody is left.
    expect(ticks).toBe(1_001);
    expect(visited).toEqual(ids);
  }, 120_000);
});

describe('a process that dies, and a lease that ran out', () => {
  it('a walk killed in the middle reaches every tenant', async () => {
    const ids = await gone(230);
    // In the question before the visit number 1, 2, 100, 101, 201 and 230 of what was left.
    for (const [round, nth] of [1, 2, 100, 101, 201, 230].entries()) {
      const { step, visited } = walker();
      const now = later(round * 600_000);
      let turns = 0;
      seam.beforeAnswer = async () => {
        turns += 1;
        if (turns === nth) throw new Error('killed');
      };
      await expect(run(step, ids, { now })).rejects.toThrow('killed');
      seam.beforeAnswer = async () => {};
      expect(await run(step, ids, { now: later(TICK_EVERY, now) })).not.toHaveProperty('stopped');
      expect([...times(visited).keys()]).toEqual(ids);
      // The position was written after 100 visits, so no more than those are made again.
      expect(visited.length - ids.length, `killed at ${nth}`).toBe((nth - 1) % 100);
    }
  });

  it('a walk killed in any of its statements reaches every tenant', async () => {
    const ids = await gone(130);
    // A walk writes a position for each database of the platform, and the rows of other test files come and
    // go: every walk of this case finds those the first one found, so that each has as many statements.
    let databases: unknown[] | undefined;
    seam.answer = (text, rows) => {
      if (!text.includes('from platform.databases')) return rows;
      databases ??= rows;
      return databases;
    };
    const counted = walker();
    await run(counted.step, ids);
    const all = seam.statements.length;
    expect(databases?.length).toBeGreaterThan(0);
    expect(all).toBeGreaterThan(5);
    for (let nth = 1; nth <= all; nth += 1) {
      const { step, visited } = walker();
      const now = later(nth * 600_000);
      let turns = 0;
      seam.beforeStatement = () => {
        turns += 1;
        if (turns === nth) throw new Error('killed');
      };
      await expect(run(step, ids, { now })).rejects.toThrow('killed');
      seam.beforeStatement = () => {};
      await run(step, ids, { now: later(TICK_EVERY, now) });
      expect([...times(visited).keys()], `killed at ${nth}`).toEqual(ids);
    }
  });

  it('a lease that changed hands leaves no tenant out', async () => {
    const ids = await gone(6);
    const visited: string[] = [];
    let hold: Promise<void> | null = null;
    let inside = () => {};
    const { step } = walker({
      ...DAILY,
      visit: async (id) => {
        const waits = id === ids[2] ? hold : null;
        if (waits) {
          hold = null;
          inside();
          await waits;
        }
        visited.push(id);
        return { units: 1 };
      },
    });
    const part = experimentsPart({ steps: [step] });
    const tick = (now: Date, left = () => PLENTY) =>
      part.run({ now, left, cursorPrefix: prefix, tenantIds: ids });
    const oneMore = (times: number) => () => (times-- > 0 ? PLENTY : 0);

    let go = () => {};
    hold = new Promise<void>((resolve) => {
      go = resolve;
    });
    const entered = new Promise<void>((resolve) => {
      inside = resolve;
    });
    // The first holder stands still in its third visit. Its budget, for the part, the step, the page and the
    // tenants, ends after the fourth.
    const first = tick(NOW, oneMore(6));
    await entered;
    expect(await tick(later(119_000))).toMatchObject({ ran: false });
    // The second one walks the whole pass, and the pass is done.
    expect(await tick(later(120_000))).toMatchObject({ ran: true, detail: { walker: 6 } });
    expect(await cursorOf()).toMatchObject({ after: ids[5], done: true });
    // The first one wakes up and writes its older position over that.
    go();
    expect(await first).toMatchObject({ ran: true, detail: { stopped: 'budget' } });
    expect(await cursorOf()).toMatchObject({
      start: NOW.toISOString(),
      after: ids[3],
      done: false,
    });
    // What comes after it is visited once more; nobody is left out, and the next pass is due when it was.
    expect(await tick(later(150_000))).toMatchObject({ detail: { walker: 2 } });
    expect(times(visited)).toEqual(new Map(ids.map((id) => [id, 2])));
    visited.length = 0;
    await tick(later(DAY - 1));
    expect(visited).toEqual([]);
    await tick(later(DAY));
    expect(visited).toEqual(ids);

    // Two at once, without a lease between them.
    visited.length = 0;
    const next = later(2 * DAY);
    await Promise.all([
      run(step, ids, { now: next }),
      run(step, ids, { now: next, left: oneMore(4) }),
    ]);
    await run(step, ids, { now: later(TICK_EVERY, next) });
    expect([...new Set(visited)].sort()).toEqual(ids);
    expect(await cursorOf()).toMatchObject({ start: next.toISOString(), done: true });
  });
});

describe('a position of an older pass', () => {
  it.each([
    ['at its end', PLENTY],
    ['in the middle', 0],
  ])('written %s over a newer one leaves no tenant out', async (_name, leftAfter) => {
    const ids = await gone(6);
    const visited: string[] = [];
    let release = () => {};
    let inside = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const entered = new Promise<void>((resolve) => {
      inside = resolve;
    });
    let left = PLENTY;
    const slow = walker({
      visit: async (id) => {
        if (id === ids[1]) {
          inside();
          await released;
          left = leftAfter;
        }
        return { units: 1 };
      },
    });
    const { step } = walker({
      visit: async (id) => {
        visited.push(id);
        return { units: 1 };
      },
    });
    const budgetFor = (times: number) => () => (times-- > 0 ? PLENTY : 0);
    await run(step, ids, { left: budgetFor(2) });
    expect(await cursorOf()).toMatchObject({ start: NOW.toISOString(), after: ids[0] });
    // It stands still in the first pass while others end that one and begin the next.
    const old = run(slow.step, ids, { now: later(TICK_EVERY), left: () => left });
    await entered;
    await run(step, ids, { now: later(150_000) });
    const next = later(300_000);
    visited.length = 0;
    await run(step, ids, { now: next, left: budgetFor(4) });
    expect(visited).toEqual(ids.slice(0, 3));
    expect(await cursorOf()).toMatchObject({ start: next.toISOString(), after: ids[2] });
    release();
    await old;
    expect(await cursorOf()).toMatchObject({ start: NOW.toISOString() });

    // The rest of the newer pass is forgotten, so whoever waited for it is reached within two ticks.
    visited.length = 0;
    await run(step, ids, { now: later(330_000) });
    await run(step, ids, { now: later(360_000) });
    expect([...new Set(visited)].sort()).toEqual(ids);
  });
});

// The seam stands for the platform's connection only: without it the cases above say nothing.
it('sees the statements of the walk', async () => {
  await authDb('admin').query('select 1');
  expect(seam.statements).toEqual(['select 1']);
});
