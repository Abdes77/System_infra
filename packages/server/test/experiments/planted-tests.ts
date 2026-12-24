// Tests of a tenant written straight to the tables, for the software tests of the two ticks: a test
// that ended a month ago, thousands of units, an index row that is behind.
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, withConn } from '@erp/db/testing';
import { columnsOf, type TestRow } from '@erp/server/experiments';
import { platformRow } from './platform-tests.ts';

const DAY = 86_400_000;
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
