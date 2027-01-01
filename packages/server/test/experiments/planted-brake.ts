// The rows of the brake beside many open tests, written straight to the tables: for the measurement of the
// app's pages (tools/kpi/experiments-child.ts, KTB 3), whose database is its own. Product code saves a list
// and a mode through packages/server-admin/src/experiments/policy.ts alone.
import type { SqlRunner } from '@erp/db';

/**
 * What track TAB3 keeps on the platform beside the open tests: of each kind a saved list with its history
 * and a mode, and of each test the refusals of today by two limits. Nothing of it while no test is open.
 */
export async function setBrake(
  c: SqlRunner,
  o: { kinds: string[]; tests: { id: string; kind: string; tenant: string | null }[] },
  open: boolean,
): Promise<void> {
  for (const table of ['touches', 'limit_history', 'kinds']) {
    await c.query(`delete from platform.experiment_${table} where kind = any($1::text[])`, [
      o.kinds,
    ]);
  }
  if (!open) return;
  const list = JSON.stringify({ test_share_most: 2_000, tests_at_once_most: 100 });
  await c.query(
    `insert into platform.experiment_kinds
       (kind, mode, limits, limits_rev, rev, confirmed_at, confirmed_by)
     select k, 'ai_applies', $2::text::jsonb, 1, 2, now(), gen_random_uuid()
       from unnest($1::text[]) k`,
    [o.kinds, list],
  );
  await c.query(
    `insert into platform.experiment_limit_history (kind, limits_rev, limits, by, reason)
     select k, 1, $2::text::jsonb, gen_random_uuid(), 'the first list' from unnest($1::text[]) k`,
    [o.kinds, list],
  );
  await c.query(
    `insert into platform.experiment_touches
       (kind, test_id, version, code, day, tenant_id, count, last_at)
     select t.kind, t.id, 'b', l.code, timezone('UTC', now())::date, t.tenant, 3, now()
       from unnest($1::text[], $2::uuid[], $3::uuid[]) t(kind, id, tenant)
      cross join (values ('show_act'), ('use_act')) l(code)`,
    [o.tests.map((t) => t.kind), o.tests.map((t) => t.id), o.tests.map((t) => t.tenant)],
  );
}
