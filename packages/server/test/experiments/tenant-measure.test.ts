// What the stories FS01 to FS07 cannot show of a slice of a tenant's own test (TAB2S03b): what it leaves
// beside the figures and when it leaves nothing, slices at once, a kind that is slow or fails, a process that
// dies, a test of another tenant, and that no figure, unit or name leaves the tenant's rows.
// `pnpm test:split` runs it with the platform, the tenants `a` and `b`, and the tenant `far` in three databases.
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  OUTBOX_SOURCE,
  type SqlRunner,
  type TenantDb,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import {
  defineTestKind,
  dueTenantTests,
  measureTenantSlice,
  type TestKind,
  type TestRow,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  at,
  crowd,
  evenly,
  goal,
  iso,
  money,
  type PlannedUnit,
  planned,
} from '../../../server-admin/test/experiments/figure-stories/home.ts';
import { removeTestKindForTests } from '../../src/experiments/kinds.ts';
import { dying } from './faulty-db.ts';
import {
  asTenantOwner,
  indexOf,
  plantPlanned,
  plantTest,
  tenantTotals,
  tenantUnit,
} from './planted-tests.ts';
import { standIns } from './stand-in-kinds.ts';

type Measure = NonNullable<TestKind['measure']>;

const KEY = 'standin.tenant.slices';
const LATER = at(3);
const NONE = { settled: 0, postponed: 0, asked: 0, more: false };
const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'tenant-measure' };
const STAFF: Actor = { ...SYSTEM, staffId: newId() };
const PERSON: Actor = { ...SYSTEM, userId: newId() };

/** What the kind of this file does when it is asked; each test sets its own. */
let measure: Measure;
const all =
  (value: number | null): Measure =>
  async (_read, _goal, units) =>
    new Map(units.map(({ unit }) => [unit, value]));

const KIND: TestKind = {
  ...standIns().tenant,
  key: KEY,
  measure: (...args) => measure(...args),
};
const UNMEASURED: TestKind = { ...standIns().tenant, key: `${KEY}.handed` };

interface Tenant extends TestTenant {
  db: TenantDb;
}
const tenants: Tenant[] = [];
async function newTenant(database = 'main'): Promise<Tenant> {
  const t = await createTestTenant({ database });
  const tenant = { ...t, db: getTenantDb(t.tenantId) };
  tenants.push(tenant);
  return tenant;
}
let a: Tenant;
let b: Tenant;
let far: Tenant;
const reports: string[] = [];

beforeAll(async () => {
  defineTestKind(KIND);
  defineTestKind(UNMEASURED);
  a = await newTenant();
  b = await newTenant();
  far = await newTenant(tenantDatabases().at(-1)?.id);
});
beforeEach(() => {
  measure = all(1);
  reports.length = 0;
  resetReportThrottle();
  vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    reports.push(init.body);
    return new Response();
  });
});
afterEach(async () => {
  await settleReports();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  removeTestKindForTests(KIND.key);
  removeTestKindForTests(UNMEASURED.key);
  for (const { tenantId } of tenants) await purgeTenant(tenantId);
});

async function open(
  t: Tenant,
  units: readonly PlannedUnit[],
  over: Partial<TestRow> = {},
): Promise<string> {
  const id = await plantTest(t, { ...evenly, kind: KEY, goals: [goal('chosen_1d')], ...over });
  if (units.length > 0) await plantPlanned(t, id, units);
  return id;
}

const slice = (
  t: Tenant,
  id: string,
  commit: typeof commitChange = commitChange,
  opts: { limitMs?: number; size?: number } = {},
) => measureTenantSlice(t.db, commit, SYSTEM, id, LATER, opts);

/** `commitChange`, and how often it was called. */
function counting(): { commit: typeof commitChange; calls: () => number } {
  let calls = 0;
  return {
    commit: (db, change) => {
      calls += 1;
      return commitChange(db, change);
    },
    calls: () => calls,
  };
}

/** `commitChange` with `wrap` around the connection its `apply` gets. */
const commitWith =
  (wrap: (tx: SqlRunner) => SqlRunner): typeof commitChange =>
  (db, change) =>
    commitChange(db, { ...change, apply: (tx) => change.apply({ ...tx, query: wrap(tx).query }) });

/** The audit rows, outbox entries and events a test left; of a planted one no event but `created`. */
async function traces(t: Tenant, id: string) {
  const ask = (text: string) =>
    asTenantOwner<Record<string, unknown>>(t, text, [t.tenantId, id.toLowerCase()]);
  return {
    audits: await ask(
      `select a.action, a.object_kind, a.actor_user_id, a.actor_staff_id, a.detail
         from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.object_id = $2 order by a.id`,
    ),
    outbox: await ask(
      `select o.topic, o.payload from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.payload->>'testId' = $2 order by o.id`,
    ),
    events: await ask(
      `select e.event, e.detail from tenant.experiment_events e
        where e.tenant_id = $1::uuid and e.test_id = $2::uuid and e.event <> 'created'`,
    ),
  };
}
const NO_TRACE = { audits: [], outbox: [], events: [] };

/** Goal, version, n, sum. */
const inShort = async (t: Tenant, id: string) =>
  (await tenantTotals(t, id)).map((r) => [r.goal, r.version, r.n, r.sum]);

describe('what a slice leaves', () => {
  it('that settled something is one audit row and one outbox entry, in codes and counts', async () => {
    // The first two have a value, the third is missing after 7 days, the fourth is asked again later.
    const [paid, zero, gone] = crowd('abb', 1, { from: at(0) }) as [
      PlannedUnit,
      PlannedUnit,
      PlannedUnit,
    ];
    const recent = planned('a', iso(6));
    const id = await open(a, [paid, zero, gone, recent], { goals: [money('paid_1d')] });
    const values = new Map([
      [paid.unit, 700],
      [zero.unit, 0],
    ]);
    measure = async (_read, _goal, units) =>
      new Map(units.map(({ unit }) => [unit, values.get(unit) ?? null]));
    expect(await measureTenantSlice(a.db, commitChange, STAFF, id.toUpperCase(), at(9))).toEqual({
      settled: 3,
      postponed: 1,
      asked: 4,
      more: false,
    });
    expect(await traces(a, id)).toEqual({
      audits: [
        {
          action: 'experiments.figures',
          object_kind: 'experiment',
          actor_user_id: null,
          actor_staff_id: STAFF.staffId,
          detail: { goal: 'paid_1d', settled: 3, missing: 1 },
        },
      ],
      outbox: [{ topic: 'experiments.figures', payload: { testId: id, settled: 3 } }],
      events: [],
    });
    expect(await inShort(a, id)).toEqual([
      ['paid_1d', 'a', 1, 700],
      ['paid_1d', 'b', 1, 0],
      ['paid_1d:missing', 'b', 1, 0],
      ['paid_1d:uncut', 'a', 1, 700],
      ['paid_1d:uncut', 'b', 1, 0],
    ]);
    expect(await tenantUnit(a, id, recent.unit)).toEqual({ goalsDone: 0, dueAt: iso(9, 6) });
  });

  it('that only postponed is a change too, with 0 settled: the units have a new time', async () => {
    const unit = planned('a', iso(2));
    const id = await open(a, [unit]);
    measure = all(null);
    expect(await slice(a, id)).toEqual({ ...NONE, postponed: 1, asked: 1 });
    expect(await tenantUnit(a, id, unit.unit)).toEqual({ goalsDone: 0, dueAt: iso(3, 6) });
    expect(await traces(a, id)).toMatchObject({
      audits: [{ detail: { goal: 'chosen_1d', settled: 0, missing: 0 } }],
      outbox: [{ payload: { testId: id, settled: 0 } }],
    });
    // Until then nothing is due, so nothing more is written.
    expect(await slice(a, id)).toEqual(NONE);
    expect((await traces(a, id)).audits).toHaveLength(1);
  });

  it('with nothing due, or of a test nobody measures, is no change at all', async () => {
    const asked = vi.fn(all(1));
    measure = asked;
    const { commit, calls } = counting();
    const due = [planned('a', iso(0))];
    const ids = [
      newId(),
      'no id',
      await open(a, []),
      await open(a, [planned('a', iso(2, 1)), planned('a', iso(0), { counted: false })]),
      await open(a, due, { state: 'ended', outcome: 'stopped', endedAt: iso(2) }),
      await open(a, due, { kind: UNMEASURED.key }),
      await open(a, due, { kind: `${KEY}.unknown` }),
      await open(a, due, { goals: [goal('chosen:1d')] }),
    ];
    for (const id of ids) expect(await slice(a, id, commit), id).toEqual(NONE);
    expect(asked).not.toHaveBeenCalled();
    expect(calls()).toBe(0);
  });

  it('that comes second is nothing: its change is rolled back', async () => {
    const units = crowd('ab', 2, { from: at(0) });
    const id = await open(a, units);
    // The slower slice asks first and writes last.
    measure = async (...args) => {
      measure = all(1);
      expect(await slice(a, id)).toMatchObject({ settled: 4 });
      return all(1)(...args);
    };
    const { commit, calls } = counting();
    expect(await slice(a, id, commit)).toEqual({ ...NONE, asked: 4 });
    expect(calls()).toBe(1);
    const { audits, outbox } = await traces(a, id);
    expect([audits.length, outbox.length]).toEqual([1, 1]);
    expect(await inShort(a, id)).toEqual([
      ['chosen_1d', 'a', 2, 2],
      ['chosen_1d', 'b', 2, 2],
    ]);
  });

  it('of a test that ends while its kind is asked is nothing', async () => {
    const unit = planned('a', iso(0));
    const id = await open(a, [unit]);
    measure = async (...args) => {
      await asTenantOwner(
        a,
        `update tenant.experiments set state = 'ended', outcome = 'stopped', ended_at = $3::timestamptz
          where tenant_id = $1::uuid and id = $2::uuid`,
        [a.tenantId, id, iso(3)],
      );
      return all(1)(...args);
    };
    expect(await slice(a, id)).toEqual({ ...NONE, asked: 1 });
    expect(await tenantTotals(a, id)).toEqual([]);
    expect(await tenantUnit(a, id, unit.unit)).toEqual({ goalsDone: 0, dueAt: iso(1) });
    expect(await traces(a, id)).toEqual(NO_TRACE);
  });

  it('is refused to a person of the tenant before the kind is asked, and not to the system', async () => {
    const asked = vi.fn(all(1));
    measure = asked;
    const id = await open(a, [planned('a', iso(0))]);
    await expect(measureTenantSlice(a.db, commitChange, PERSON, id, LATER)).rejects.toMatchObject({
      name: 'ForbiddenError',
    });
    expect(asked).not.toHaveBeenCalled();
    expect(await tenantTotals(a, id)).toEqual([]);
    expect(await traces(a, id)).toEqual(NO_TRACE);
    expect(await slice(a, id)).toMatchObject({ settled: 1 });
  });
});

it('two slices at once over the same units count each once, with one audit row for each that settled', async () => {
  const goals = [money('paid_1d'), goal('stayed_1d', { role: 'guard' })];
  measure = async (_read, { key }, units) =>
    new Map(units.map(({ unit }) => [unit, key === 'paid_1d' ? 7 : 1]));
  for (let round = 0; round < 5; round += 1) {
    const id = await open(a, crowd('ab', 300, { from: at(0) }), { goals });
    const settled: number[] = [];
    // 600 units and two goals, each due at the same moment.
    for (let turn = 0; turn < 20 && settled.reduce((n, x) => n + x, 0) < 1200; turn += 1) {
      const two = await Promise.all([slice(a, id), slice(a, id)]);
      settled.push(...two.map((one) => one.settled).filter((n) => n > 0));
    }
    expect(settled.reduce((n, x) => n + x, 0)).toBe(1200);
    expect(await inShort(a, id)).toEqual([
      ['paid_1d', 'a', 300, 2100],
      ['paid_1d', 'b', 300, 2100],
      ['paid_1d:uncut', 'a', 300, 2100],
      ['paid_1d:uncut', 'b', 300, 2100],
      ['stayed_1d', 'a', 300, 300],
      ['stayed_1d', 'b', 300, 300],
    ]);
    const { audits, outbox } = await traces(a, id);
    const counted = (rows: unknown[]) => (rows as { settled: number }[]).map((r) => r.settled);
    const want = [...settled].sort();
    expect(counted(audits.map((row) => row.detail)).sort()).toEqual(want);
    expect(counted(outbox.map((row) => row.payload)).sort()).toEqual(want);
  }
}, 60_000);

describe('a kind', () => {
  it('that takes 7 seconds and reads through `db` is measured: no change waits for it', async () => {
    // The limit of an app process: a change that waited for the kind would be cut off.
    vi.stubEnv('TENANT_TX_LIMIT_MS', '5000');
    const id = await open(a, [planned('a', iso(0))]);
    measure = async (...args) => {
      const [read] = args;
      if (read.scope !== 'tenant') throw new Error('the reader of another home');
      expect(read.tenantId).toBe(a.tenantId);
      await new Promise((resolve) => setTimeout(resolve, 7_000));
      const [row] = await read.db.read((tx) =>
        tx.query<{ n: number }>(
          'select count(*)::int as n from tenant.experiments where tenant_id = $1::uuid and id = $2::uuid',
          [read.tenantId, id],
        ),
      );
      return all(row?.n ?? null)(...args);
    };
    expect(await slice(a, id)).toMatchObject({ settled: 1 });
    expect(await inShort(a, id)).toEqual([['chosen_1d', 'a', 1, 1]]);
  }, 30_000);

  it('that is slower than the limit writes nothing', async () => {
    const unit = planned('a', iso(0));
    const id = await open(a, [unit]);
    measure = () => new Promise(() => {});
    await expect(slice(a, id, commitChange, { limitMs: 50 })).rejects.toMatchObject({
      code: 'no_answer',
      detail: { kind: KEY },
    });
    expect(await tenantTotals(a, id)).toEqual([]);
    expect(await tenantUnit(a, id, unit.unit)).toEqual({ goalsDone: 0, dueAt: iso(1) });
    expect(await traces(a, id)).toEqual(NO_TRACE);
  });
});

describe('a kill between the two writes', () => {
  /** The connection is ended on the server once the totals are written. */
  const cutting = (tx: SqlRunner): SqlRunner => ({
    async query(text, params) {
      if (/^\s*update/.test(text)) {
        const [own] = await tx.query<{ n: number; pid: number }>(
          `select count(*)::int as n, pg_backend_pid() as pid
             from tenant.experiment_totals where tenant_id = $1::uuid and test_id = $2::uuid`,
          params?.slice(0, 2),
        );
        expect(own?.n).toBe(2);
        await withConn('client', a.target, (c) =>
          c.query('select pg_terminate_backend($1::int)', [own?.pid]),
        );
      }
      return tx.query(text, params);
    },
  });

  it.each([
    ['of the process', dying],
    ['of the connection', cutting],
  ])('%s leaves nothing, and the next slice counts each unit once', async (_what, wrap) => {
    const units = crowd('ab', 5, { from: at(0) });
    const id = await open(a, units);
    await expect(slice(a, id, commitWith(wrap))).rejects.toThrow();
    expect(await tenantTotals(a, id)).toEqual([]);
    for (const { unit, seenAt } of units) {
      const dueAt = new Date(Date.parse(seenAt) + 86_400_000).toISOString();
      expect(await tenantUnit(a, id, unit)).toEqual({ goalsDone: 0, dueAt });
    }
    expect(await traces(a, id)).toEqual(NO_TRACE);

    expect(await slice(a, id)).toMatchObject({ settled: 10 });
    expect(await inShort(a, id)).toEqual([
      ['chosen_1d', 'a', 5, 5],
      ['chosen_1d', 'b', 5, 5],
    ]);
    expect((await traces(a, id)).audits).toHaveLength(1);
  });
});

describe('a test of another tenant', () => {
  it.each<[string, () => Tenant]>([
    ['in the same database', () => b],
    ['in the furthest database of the run', () => far],
  ])('%s is not found: nobody is asked and nothing is written', async (_where, of) => {
    const other = of();
    const unit = planned('b', iso(0));
    const id = await open(other, [unit]);
    const asked = vi.fn(all(1));
    measure = asked;
    const { commit, calls } = counting();
    expect(await slice(a, id, commit)).toEqual(NONE);
    expect(await dueTenantTests(a.db, LATER, 1_000)).not.toContain(id);
    expect(await dueTenantTests(other.db, LATER, 1_000)).toContain(id);
    expect(asked).not.toHaveBeenCalled();
    expect(calls()).toBe(0);
    expect(await tenantUnit(other, id, unit.unit)).toEqual({ goalsDone: 0, dueAt: iso(1) });
    for (const t of [a, other]) {
      expect(await tenantTotals(t, id)).toEqual([]);
      expect(await traces(t, id)).toEqual(NO_TRACE);
    }
  });

  it('with the same ids as a test of this tenant stays as it is; every statement names the tenant', async () => {
    const unit = planned('b', iso(0));
    const id = await open(a, [unit]);
    await open(b, [unit], { id });
    const asked: [text: string, params: readonly unknown[] | undefined][] = [];
    const recording = <T extends SqlRunner>(tx: T): T => ({
      ...tx,
      query: (text: string, params?: readonly unknown[]) => {
        asked.push([text, params]);
        return tx.query(text, params);
      },
    });
    const db: TenantDb = {
      tenantId: a.tenantId,
      read: (fn) => a.db.read((tx) => fn(recording(tx))),
    };
    // The change needs the handle `getTenantDb` made.
    const commit: typeof commitChange = (_db, change) => commitWith(recording)(a.db, change);
    expect(await dueTenantTests(db, LATER, 1_000)).toContain(id);
    expect(await measureTenantSlice(db, commit, SYSTEM, id, LATER)).toMatchObject({ settled: 1 });

    // The due tests, the test, its units, then in the change the test, the units, the totals, the units.
    expect(asked).toHaveLength(7);
    for (const [text, params] of asked) {
      expect(text).toMatch(/tenant_id = \$1::uuid|\(tenant_id, .*\n\s*select \$1::uuid/);
      expect(params?.[0]).toBe(a.tenantId);
    }
    expect(await inShort(a, id)).toEqual([['chosen_1d', 'b', 1, 1]]);
    expect(await tenantTotals(b, id)).toEqual([]);
    expect(await tenantUnit(b, id, unit.unit)).toEqual({ goalsDone: 0, dueAt: iso(1) });
    expect(await traces(b, id)).toEqual(NO_TRACE);
  });
});

it('the tests that are measured first wait longest, and their kind has `measure`', async () => {
  const t = await newTenant();
  const first = await open(t, [planned('a', iso(1)), planned('a', iso(0, 5))]);
  const second = await open(t, [planned('a', iso(0, 6))], { state: 'waits' });
  const third = await open(t, [planned('a', iso(0, 7))], { state: 'watching' });
  // Nobody measures these two, and they wait longer than all others.
  await open(t, [planned('a', iso(0))], { kind: UNMEASURED.key });
  await open(t, [planned('a', iso(0))], { kind: `${KEY}.unknown` });
  // Not due, not counted, over, without a unit.
  await open(t, [planned('a', iso(2, 1))]);
  await open(t, [planned('a', iso(0), { counted: false })]);
  await open(t, [planned('a', iso(0))], { state: 'ended', outcome: 'stopped', endedAt: iso(2) });
  await open(t, []);
  expect(await dueTenantTests(t.db, LATER, 10)).toEqual([first, second, third]);
  expect(await dueTenantTests(t.db, LATER, 2)).toEqual([first, second]);
  expect(await dueTenantTests(t.db, LATER, 2, { except: [first] })).toEqual([second, third]);
  // Due on day 1 at 05:00.
  expect(await dueTenantTests(t.db, at(1, 5), 10)).toEqual([first]);
  expect(await dueTenantTests(t.db, at(1, 4, 59), 10)).toEqual([]);
});

it('no figure, unit or name is in an audit row, event, outbox entry, report or log line', async () => {
  const t = await newTenant();
  const mark = `mark${newId()}`;
  const value = 7_654_321;
  const lines: unknown[] = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...line) => void lines.push(line.map(String)));
  }
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, 'write').mockImplementation((line) => {
      lines.push(String(line));
      return true;
    });
  }
  const units = ['paid', 'bad', 'gone'].map((name) =>
    planned('a', iso(0), { unit: `visitor:${mark}.${name}` }),
  );
  const id = await open(t, units, {
    name: `${mark} name`,
    subject: `${mark} subject`,
    goals: [money('paid_1d', { capMinor: value * 2, uncutCapMinor: value * 3 })],
  });
  measure = async () => {
    throw Object.assign(new Error(`${mark} owes ${value}`), { code: mark, detail: mark });
  };
  const error = await slice(t, id).then(
    () => null,
    (thrown: unknown) => thrown as Error,
  );
  expect(error).toMatchObject({ code: 'measure_failed' });
  measure = async () =>
    new Map<string, number | null>([
      [`visitor:${mark}.paid`, value],
      [`visitor:${mark}.bad`, mark as unknown as number],
      [`visitor:${mark}.stranger`, value],
    ]);
  expect(await slice(t, id)).toMatchObject({ settled: 1, postponed: 2 });
  await settleReports();
  vi.restoreAllMocks();

  // The tenant's own rows hold them.
  expect(await inShort(t, id)).toContainEqual(['paid_1d', 'a', 1, value]);
  expect(await tenantUnit(t, id, `visitor:${mark}.paid`)).toMatchObject({ goalsDone: 1 });
  // Everything of the tenant, not only what names the test.
  const told = await asTenantOwner(
    t,
    `select to_jsonb(a) as row from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid
     union all select to_jsonb(o) from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid
     union all select to_jsonb(e) from tenant.experiment_events e where e.tenant_id = $1::uuid
     union all select to_jsonb(c) from tenant.change_log c where c.tenant_id = $1::uuid`,
    [t.tenantId],
  );
  // The planted event `created`, one audit row, one outbox entry.
  expect(told).toHaveLength(3);
  expect(reports).toHaveLength(1);
  expect(reports[0]).toContain('(bad_value)');
  const outside = JSON.stringify([told, reports, lines, String(error), error?.stack]);
  expect(outside).not.toContain(mark);
  expect(outside).not.toContain(String(value));
  // Nothing of it went to the platform side.
  expect(await indexOf(t.tenantId)).toEqual({});
});
