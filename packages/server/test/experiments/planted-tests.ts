// Tests of a tenant written straight to the tables, for the software tests of the two ticks: a test
// that ended a month ago, thousands of units, an index row that is behind.
import { AUDIT_LOG_SOURCE, getTenantDb, OUTBOX_SOURCE, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, withConn } from '@erp/db/testing';
import type { Json, Stage, VersionKey } from '@erp/experiments';
import { columnsOf, readTenantTest, type TestRow } from '@erp/server/experiments';
import type {
  PlannedUnit,
  TotalRow,
} from '../../../server-admin/test/experiments/figure-stories/home.ts';
import { platformRow } from './platform-tests.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
type Where = Pick<TestTenant, 'tenantId' | 'target'>;

/** The time `days` before `now`. */
export const daysAgo = (days: number, now = new Date()): string =>
  new Date(now.getTime() - days * DAY).toISOString();

/** What a test that ended at `endedAt` has instead of a running one; it was not moved since. */
export const endedAt = (at: string): Partial<TestRow> => ({
  state: 'ended',
  outcome: 'stopped',
  outcomeCode: 'by_hand',
  endedAt: at,
  updatedAt: at,
  rev: 3,
});

/** Runs one statement as the owner of the tenant's tables, for this tenant. */
export const asTenantOwner = <R extends Record<string, unknown>>(
  { tenantId, target }: Where,
  text: string,
  params: unknown[] = [],
): Promise<R[]> =>
  withConn('migrator', target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query<R>(text, params);
    await c.query('commit');
    return rows;
  });

/** Stores a test, by default one that has run for an hour, without an index row; answers its id. */
export async function plantTest(t: Where, over: Partial<TestRow> = {}): Promise<string> {
  const row = platformRow({ kind: 'standin.tenant', ...over });
  const { names, marks, params } = columnsOf(row, 1);
  await asTenantOwner(
    t,
    `insert into tenant.experiments (tenant_id, ${names.join(', ')})
     values ($1::uuid, ${marks.join(', ')})`,
    [t.tenantId, ...params],
  );
  await asTenantOwner(
    t,
    `insert into tenant.experiment_events (tenant_id, id, test_id, event, origin)
     values ($1::uuid, $2::uuid, $3::uuid, 'created', 'kind')`,
    [t.tenantId, newId(), row.id],
  );
  return row.id;
}

/** Stores `n` more tests like the test `id`. */
export const copyTest = (t: Where, id: string, n: number) =>
  asTenantOwner(
    t,
    `insert into tenant.experiments
     select r.* from tenant.experiments e
      cross join generate_series(1, $3::int) i
      cross join lateral jsonb_populate_record(null::tenant.experiments,
        to_jsonb(e) || jsonb_build_object('id', gen_random_uuid(), 'subject', i::text)) r
      where e.tenant_id = $1::uuid and e.id = $2::uuid`,
    [t.tenantId, id, n],
  );

export const plantUnits = (t: Where, testId: string, n = 1) =>
  asTenantOwner(
    t,
    `insert into tenant.experiment_units (tenant_id, test_id, unit, version, stage, share, seen_at)
     select $1::uuid, $2::uuid, 'visitor:' || i, 'a', 1, 5000, now() from generate_series(1, $3::int) i`,
    [t.tenantId, testId, n],
  );

/** What the rows of these units hold in either home: each waits for the first goal of its test. */
export function plannedRows(
  { goals, stages }: Pick<TestRow, 'goals' | 'stages'>,
  units: readonly PlannedUnit[],
) {
  const first = Math.min(...goals.map((goal) => goal.afterHours)) * HOUR;
  return units.map(({ unit, seenAt, version, stage, counted = true }) => ({
    unit,
    version,
    stage,
    share: stages.find((s) => s.no === stage)?.shares[version] ?? 0,
    counted,
    seen_at: seenAt,
    due_at: new Date(Date.parse(seenAt) + first).toISOString(),
  }));
}

/** Stores units of a tenant's test that all wait for their first goal, also those that do not count. */
export async function plantPlanned(
  t: Where,
  testId: string,
  units: readonly PlannedUnit[],
): Promise<void> {
  const test = await readTenantTest(getTenantDb(t.tenantId), testId);
  await asTenantOwner(
    t,
    `insert into tenant.experiment_units
       (tenant_id, test_id, unit, version, stage, share, counted, seen_at, due_at)
     select $1::uuid, $2::uuid, r.unit, r.version, r.stage, r.share, r.counted, r.seen_at, r.due_at
       from jsonb_to_recordset($3::text::jsonb) as r(
         unit text, version text, stage int, share int, counted boolean,
         seen_at timestamptz, due_at timestamptz)`,
    [t.tenantId, testId, JSON.stringify(plannedRows(test as TestRow, units))],
  );
}

/** The totals of a tenant's test, in the order of their key. */
export const tenantTotals = (t: Where, testId: string): Promise<TotalRow[]> =>
  asTenantOwner<TotalRow & Record<string, unknown>>(
    t,
    `select goal, stage, version, source, n::float8 as n, sum::float8 as sum,
            squares::float8 as squares, hits::float8 as hits
       from tenant.experiment_totals where tenant_id = $1::uuid and test_id = $2::uuid
      order by goal, stage, version, source`,
    [t.tenantId, testId],
  );

/** Writes other values into the row of a tenant's test, past the moves. */
export async function changeTenantTest(
  t: Where,
  testId: string,
  over: Partial<TestRow>,
): Promise<void> {
  const { names, marks, params } = columnsOf(over, 2);
  await asTenantOwner(
    t,
    `update tenant.experiments set ${names.map((name, i) => `${name} = ${marks[i]}`).join(', ')}
      where tenant_id = $1::uuid and id = $2::uuid`,
    [t.tenantId, testId, ...params],
  );
}

/**
 * What a drop changes in the row of a test, as track TAB3 will write it (design part 43, 5.6): the version, and a
 * stage in which its share is at `a`.
 */
export function droppedRow(test: TestRow, key: VersionKey, now: Date): Partial<TestRow> {
  const at = now.toISOString();
  const last = test.stages.at(-1) as Stage;
  const { a = 0, [key]: share = 0 } = last.shares;
  return {
    versions: test.versions.map((version) =>
      version.key === key ? { ...version, droppedAt: at, dropCode: 'worse:0' } : version,
    ),
    stages: [
      ...test.stages,
      { no: last.no + 1, from: at, shares: { ...last.shares, a: a + share, [key]: 0 } },
    ],
    rev: test.rev + 1,
  };
}

/** An id above every one `newId` makes, as a process whose clock is far ahead would make it. */
export const idFromAhead = (): string => `ffffffff-ffff${newId().slice(13)}`;

/** An event of a test as the software tests read it. */
export type StoredEvent = { event: string; detail: Json; origin: string; at: string };

/** The events of a tenant's test but the planted `created`, the oldest first. */
export const tenantEvents = async (t: Where, testId: string): Promise<StoredEvent[]> =>
  (
    await asTenantOwner<Omit<StoredEvent, 'at'> & { at: Date }>(
      t,
      `select event, detail, origin, at from tenant.experiment_events
        where tenant_id = $1::uuid and test_id = $2::uuid and event <> 'created' order by at, id`,
      [t.tenantId, testId],
    )
  ).map((row) => ({ ...row, at: row.at.toISOString() }));

/** How far a unit of a tenant's test is; null: there is no such row. */
export async function tenantUnit(
  t: Where,
  testId: string,
  unit: string,
): Promise<{ goalsDone: number; dueAt: string | null } | null> {
  const [row] = await asTenantOwner<{ done: number; due: Date | null }>(
    t,
    `select goals_done as done, due_at as due from tenant.experiment_units
      where tenant_id = $1::uuid and test_id = $2::uuid and unit = $3`,
    [t.tenantId, testId, unit],
  );
  return row ? { goalsDone: row.done, dueAt: row.due?.toISOString() ?? null } : null;
}

/** The audit rows, outbox entries and events a test left; of a planted one no event but `created`. */
export async function traces(t: Where, id: string) {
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
export const NO_TRACE = { audits: [], outbox: [], events: [] };

/** How many units each test of the tenant has, for those that have one. */
export async function unitCounts(t: Where): Promise<Record<string, number>> {
  const rows = await asTenantOwner<{ id: string; n: number }>(
    t,
    `select test_id::text as id, count(*)::int as n from tenant.experiment_units
      where tenant_id = $1::uuid group by test_id`,
    [t.tenantId],
  );
  return Object.fromEntries(rows.map(({ id, n }) => [id, n]));
}

/** What the index on the platform side says of a tenant's tests, by test id. */
export async function indexOf(
  tenantId: string,
): Promise<Record<string, { state: string; outcome: string | null; rev: number }>> {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query<{ id: string; state: string; outcome: string | null; rev: number }>(
      `select test_id::text as id, state, outcome, rev from platform.experiment_index
        where tenant_id = $1::uuid`,
      [tenantId],
    ),
  );
  return Object.fromEntries(rows.map(({ id, ...row }) => [id, row]));
}

/** Writes an index row as it is given here, true or not. */
export const plantIndexRow = (tenantId: string, testId: string, state: string, rev = 1) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.experiment_index (tenant_id, test_id, kind, state, outcome, rev)
       values ($1::uuid, $2::uuid, 'standin.tenant', $3,
               case when $3 = 'ended' then 'stopped' end, $4)
       on conflict (tenant_id, test_id) do update
         set state = excluded.state, outcome = excluded.outcome, rev = excluded.rev`,
      [tenantId, testId, state, rev],
    ),
  );

export const deleteIndexRows = (tenantIds: readonly string[]) =>
  withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.experiment_index where tenant_id = any($1::uuid[])', [tenantIds]),
  );

/** Waits until a transaction waits for the one of the process `pid`. */
export const waitsFor = (target: TestTenant['target'], pid: number) =>
  withConn('migrator', target, (c) =>
    pollUntil(async () => {
      const [row] = await c.query<{ n: number }>(
        `select count(*)::int as n from pg_stat_activity
          where $1::int = any(pg_blocking_pids(pid))`,
        [pid],
      );
      return (row?.n ?? 0) > 0;
    }),
  );

/** Waits until a transaction waits for one that waits for the process `pid`: the second in the row. */
export const waitsBehind = (target: TestTenant['target'], pid: number) =>
  withConn('migrator', target, (c) =>
    pollUntil(async () => {
      const [row] = await c.query<{ n: number }>(
        `select count(*)::int as n from pg_stat_activity
          where pg_blocking_pids(pid) && array(
                  select pid from pg_stat_activity where $1::int = any(pg_blocking_pids(pid)))`,
        [pid],
      );
      return (row?.n ?? 0) > 0;
    }),
  );

/** All that a move may write in the database of the tenant, by table, in the order it was made. */
export async function writtenFor(t: Where) {
  const rowsOf = async (...tables: string[]) => {
    const parts = tables.map((table) => `select to_jsonb(x) as r from ${table} x`);
    const rows = await asTenantOwner<{ r: Record<string, unknown> }>(
      t,
      `select r from (${parts.join(' union all ')}) a where r ->> 'tenant_id' = ($1::uuid)::text
        order by r ->> 'id'`,
      [t.tenantId],
    );
    return rows.map(({ r }) => r);
  };
  return {
    tests: await rowsOf('tenant.experiments'),
    events: await rowsOf('tenant.experiment_events'),
    applies: await rowsOf('tenant.experiment_applies'),
    audits: await rowsOf('tenant.audit_log', 'tenant.audit_log_v2'),
    outbox: await rowsOf('tenant.outbox', 'tenant.outbox_v2'),
  };
}
