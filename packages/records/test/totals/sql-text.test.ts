// T14ES09: without `moneyCounts` the totals statements are byte for byte those of main's code
// (design part-14 D9, K3; docs/contracts/records.md §6.7). A fixed set of queries runs through
// `totals` with a `StoreContext` whose handle records every statement text (and runs it on the
// test database, an empty tenant, so no guard applies); the texts must equal `SNAPSHOT`, which was
// written from main's `packages/records/src/store/totals.ts` as last merged into this branch
// (e12dcc395) before the option existed. With `TOTALS_AT_PLAN=1` the test also loads that file of
// main, which the gate places beside `totals.ts` as `totals.at-plan.ts` (and deletes after), and
// compares the texts of both modules for every query.
//
// The texts depend on the record layout only in the table of the `json` storage
// (`tenant.records_v2` in `split`, `tenant.records` in `legacy`, `pnpm test:legacy`): `SNAPSHOT` is
// that of `split`, and in `legacy` exactly that table name differs.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { totals } from '../../src/store/totals.ts';
import {
  idOf,
  LAYOUT,
  STORAGES,
  sampleType,
  type TotalsFn,
  textQueries,
  textsOf,
} from './support.ts';

/** The table of the `json` storage in each layout; the only part of the texts that differs. */
const JSON_TABLE = { split: 'tenant.records_v2', legacy: 'tenant.records' } as const;

/** The texts of this layout: `SNAPSHOT` with the table of the `json` storage of `LAYOUT`. */
const expected = (storage: (typeof STORAGES)[number]): Record<string, string[]> =>
  Object.fromEntries(
    Object.entries(SNAPSHOT[storage]).map(([name, texts]) => [
      name,
      texts.map((t) =>
        t.replaceAll(`from ${JSON_TABLE.split} r `, `from ${JSON_TABLE[LAYOUT]} r `),
      ),
    ]),
  );

/** Main's `totals`, from the copy the gate places beside `totals.ts` (only with TOTALS_AT_PLAN=1). */
async function atPlan(): Promise<TotalsFn> {
  const mod = (await import('../../src/store/totals.at-plan.ts')) as { totals: TotalsFn };
  return mod.totals;
}

const current: TotalsFn = totals;

describe.each(STORAGES)('totals statement texts on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  const type = sampleType(storage);

  beforeAll(async () => {
    // The texts were recorded on the shared record table.
    tenant = await createTestTenant({ placement: 'shared' });
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('covers at least eight queries', () => {
    expect(textQueries(type).length).toBeGreaterThanOrEqual(8);
    expect(Object.keys(SNAPSHOT[storage])).toEqual(textQueries(type).map(([name]) => name));
  });

  it('sends without moneyCounts exactly the texts of the snapshot', async () => {
    expect(await textsOf(current, db, type)).toEqual(expected(storage));
    // `moneyCounts: false` is the same as no option.
    expect(await textsOf(current, db, type, { moneyCounts: false })).toEqual(expected(storage));
  });

  it('changes with moneyCounts only the texts of queries with a money measure', async () => {
    const counted = await textsOf(current, db, type, { moneyCounts: true });
    const money = idOf(type, 'money');
    for (const [name, q] of textQueries(type)) {
      const hasMoney = q.measures.some((m) => 'field' in m && m.field === money);
      const texts = counted[name] ?? [];
      if (hasMoney) expect(texts, name).not.toEqual(expected(storage)[name]);
      else expect(texts, name).toEqual(expected(storage)[name]);
    }
  });

  it.runIf(process.env.TOTALS_AT_PLAN === '1')(
    "sends without moneyCounts the texts of main's totals (TOTALS_AT_PLAN=1)",
    async () => {
      const main = await atPlan();
      expect(main).not.toBe(current);
      const before = await textsOf(main, db, type);
      expect(Object.keys(before)).toEqual(textQueries(type).map(([name]) => name));
      for (const texts of Object.values(before)) expect(texts.length).toBeGreaterThan(1);
      expect(await textsOf(current, db, type)).toEqual(before);
      expect(before).toEqual(expected(storage));
    },
  );
});

/**
 * Written from main's `totals` (e12dcc395) in the `split` layout, one array of statement texts
 * per query of `textQueries`, in the order they were sent.
 */
const SNAPSHOT: Record<(typeof STORAGES)[number], Record<string, string[]>> = {
  json: {
    count: [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select count(*) as n from (select 1 from tenant.records_v2 r where r.type_id = $1::uuid and r.deleted_at is null limit 10001) c',
    ],
    'count and money sum': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select count(*) as n from (select 1 from tenant.records_v2 r where r.type_id = $1::uuid and r.deleted_at is null limit 10001) c',
      "with p as (select k, c1, count(*) as n, sum(b.v1) as s1 from (select null::text as k, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'amount')::bigint as v1, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'currency') as c1 from tenant.records_v2 r where r.type_id = $1::uuid and r.deleted_at is null) b group by k, c1), g as (select null::text as k, coalesce(sum(n), 0) as n, sum(s1) as s1, 1 as rn from p) select to_jsonb(g.k) as key, to_jsonb(g.n) as a0, coalesce(m1.list, '[]'::jsonb) as a1 from g left join (select kj, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, c1 as c, sum(s1) as t from p where c1 is not null group by k, c1 having sum(s1) is not null) y group by kj) m1 on m1.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) order by g.rn",
    ],
    'money avg': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      "with p as (select k, c0, count(*) as n, sum(b.v0) as s0, count(b.v0) as n0 from (select null::text as k, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'amount')::bigint as v0, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'currency') as c0 from tenant.records_v2 r where r.type_id = $1::uuid and r.deleted_at is null) b group by k, c0), g as (select null::text as k, coalesce(sum(n), 0) as n, sum(s0) as s0, sum(n0) as n0, 1 as rn from p) select to_jsonb(g.k) as key, coalesce(m0.list, '[]'::jsonb) as a0 from g left join (select kj, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, c0 as c, round(sum(s0) / sum(n0)) as t from p where c0 is not null group by k, c0 having sum(n0) > 0) y group by kj) m0 on m0.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) order by g.rn",
    ],
    'count by choice': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      "with p as (select k, count(*) as n from (select (r.data->>'0190a5e0-0000-7000-8000-000000000108') as k from tenant.records_v2 r where r.type_id = $1::uuid and r.deleted_at is null) b group by k), g as (select x.*, row_number() over (order by ord nulls last, k nulls last) as rn from (select k, ($2::jsonb ->> k)::int as ord, coalesce(sum(n), 0) as n from p group by k) x order by ord nulls last, k nulls last limit 1001) select to_jsonb(g.k) as key, to_jsonb(g.n) as a0 from g  order by g.rn",
    ],
    'money sum and avg by choice': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      "with p as (select k, c0, c1, count(*) as n, sum(b.v0) as s0, sum(b.v1) as s1, count(b.v1) as n1 from (select (r.data->>'0190a5e0-0000-7000-8000-000000000108') as k, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'amount')::bigint as v0, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'currency') as c0, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'amount')::bigint as v1, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'currency') as c1 from tenant.records_v2 r where r.type_id = $1::uuid and r.deleted_at is null) b group by k, c0, c1), g as (select x.*, row_number() over (order by ord nulls last, k nulls last) as rn from (select k, ($2::jsonb ->> k)::int as ord, coalesce(sum(n), 0) as n, sum(s0) as s0, sum(s1) as s1, sum(n1) as n1 from p group by k) x order by ord nulls last, k nulls last limit 1001) select to_jsonb(g.k) as key, coalesce(m0.list, '[]'::jsonb) as a0, coalesce(m1.list, '[]'::jsonb) as a1 from g left join (select kj, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, c0 as c, sum(s0) as t from p where c0 is not null group by k, c0 having sum(s0) is not null) y group by kj) m0 on m0.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) left join (select kj, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, c1 as c, round(sum(s1) / sum(n1)) as t from p where c1 is not null group by k, c1 having sum(n1) > 0) y group by kj) m1 on m1.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) order by g.rn",
    ],
    'number sum and avg by month': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      "with p as (select k, sum(n) as n, sum(s0) as s0, sum(s1) as s1, sum(n1) as n1 from (select date_trunc('month', ((k)::date)::timestamp)::date as k, n, s0, s1, n1 from (select k, count(*) as n, sum(b.v0) as s0, sum(b.v1) as s1, count(b.v1) as n1 from (select (r.data->>'0190a5e0-0000-7000-8000-000000000105') as k, (r.data->>'0190a5e0-0000-7000-8000-000000000103')::numeric as v0, (r.data->>'0190a5e0-0000-7000-8000-000000000103')::numeric as v1 from tenant.records_v2 r where r.type_id = $1::uuid and r.deleted_at is null) b group by k) f) q group by k), g as (select x.*, row_number() over (order by k nulls last) as rn from (select k, null::int as ord, coalesce(sum(n), 0) as n, sum(s0) as s0, sum(s1) as s1, sum(n1) as n1 from p group by k) x order by k nulls last limit 1001) select to_jsonb(g.k) as key, to_jsonb(coalesce(g.s0, 0)) as a0, to_jsonb(g.s1 / nullif(g.n1, 0)) as a1 from g  order by g.rn",
    ],
    'money avg by month with a filter': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      "with p as (select k, c0, sum(n) as n, sum(s0) as s0, sum(n0) as n0 from (select date_trunc('month', ((k)::date)::timestamp)::date as k, c0, n, s0, n0 from (select k, c0, count(*) as n, sum(b.v0) as s0, count(b.v0) as n0 from (select (r.data->>'0190a5e0-0000-7000-8000-000000000105') as k, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'amount')::bigint as v0, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'currency') as c0 from tenant.records_v2 r where r.type_id = $1::uuid and r.deleted_at is null and (not (((r.data->>'0190a5e0-0000-7000-8000-000000000108') = $2::text) is true))) b group by k, c0) f) q group by k, c0), g as (select x.*, row_number() over (order by k nulls last) as rn from (select k, null::int as ord, coalesce(sum(n), 0) as n, sum(s0) as s0, sum(n0) as n0 from p group by k) x order by k nulls last limit 1001) select to_jsonb(g.k) as key, coalesce(m0.list, '[]'::jsonb) as a0 from g left join (select kj, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, c0 as c, round(sum(s0) / sum(n0)) as t from p where c0 is not null group by k, c0 having sum(n0) > 0) y group by kj) m0 on m0.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) order by g.rn",
    ],
    'number sum by choice with a filter': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      "with p as (select k, count(*) as n, sum(b.v0) as s0 from (select (r.data->>'0190a5e0-0000-7000-8000-000000000108') as k, (r.data->>'0190a5e0-0000-7000-8000-000000000103')::numeric as v0 from tenant.records_v2 r where r.type_id = $1::uuid and r.deleted_at is null and (not (((r.data->>'0190a5e0-0000-7000-8000-000000000108') = $3::text) is true))) b group by k), g as (select x.*, row_number() over (order by ord nulls last, k nulls last) as rn from (select k, ($2::jsonb ->> k)::int as ord, coalesce(sum(n), 0) as n, sum(s0) as s0 from p group by k) x order by ord nulls last, k nulls last limit 1001) select to_jsonb(g.k) as key, to_jsonb(coalesce(g.s0, 0)) as a0, to_jsonb(g.n) as a1 from g  order by g.rn",
    ],
    'money sum by week of the date-time': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      "with p as (select k, c0, count(*) as n, sum(b.v0) as s0 from (select date_trunc('week', ((r.data->>'0190a5e0-0000-7000-8000-000000000106')::timestamptz at time zone 'UTC'))::date as k, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'amount')::bigint as v0, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'currency') as c0 from tenant.records_v2 r where r.type_id = $1::uuid and r.deleted_at is null) b group by k, c0), g as (select x.*, row_number() over (order by k nulls last) as rn from (select k, null::int as ord, coalesce(sum(n), 0) as n, sum(s0) as s0 from p group by k) x order by k nulls last limit 1001) select to_jsonb(g.k) as key, coalesce(m0.list, '[]'::jsonb) as a0 from g left join (select kj, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, c0 as c, sum(s0) as t from p where c0 is not null group by k, c0 having sum(s0) is not null) y group by kj) m0 on m0.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) order by g.rn",
    ],
    'money avg by choice then by month': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      "with p as (select k, k2, c1, sum(n) as n, sum(s1) as s1, sum(n1) as n1 from (select k as k, date_trunc('month', ((k2)::date)::timestamp)::date as k2, c1, n, s1, n1 from (select k, k2, c1, count(*) as n, sum(b.v1) as s1, count(b.v1) as n1 from (select (r.data->>'0190a5e0-0000-7000-8000-000000000108') as k, (r.data->>'0190a5e0-0000-7000-8000-000000000105') as k2, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'amount')::bigint as v1, (r.data->'0190a5e0-0000-7000-8000-000000000104'->>'currency') as c1 from tenant.records_v2 r where r.type_id = $1::uuid and r.deleted_at is null) b group by k, k2, c1) f) q group by k, k2, c1), g as (select x.*, row_number() over (order by ord nulls last, k nulls last, k2 nulls last) as rn from (select k, k2, ($2::jsonb ->> k)::int as ord, null::int as ord2, coalesce(sum(n), 0) as n, sum(s1) as s1, sum(n1) as n1 from p group by k, k2) x order by ord nulls last, k nulls last, k2 nulls last limit 1001) select to_jsonb(g.k) as key, to_jsonb(g.k2) as key2, to_jsonb(g.n) as a0, coalesce(m1.list, '[]'::jsonb) as a1 from g left join (select kj, k2j, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, coalesce(to_jsonb(k2), 'null'::jsonb) as k2j, c1 as c, round(sum(s1) / sum(n1)) as t from p where c1 is not null group by k, k2, c1 having sum(n1) > 0) y group by kj, k2j) m1 on m1.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) and m1.k2j = coalesce(to_jsonb(g.k2), 'null'::jsonb) order by g.rn",
    ],
  },
  table: {
    count: [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select count(*) as n from (select 1 from tenant."rt_sample" r where r.type_id = $1::uuid and r.deleted_at is null limit 10001) c',
    ],
    'count and money sum': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select count(*) as n from (select 1 from tenant."rt_sample" r where r.type_id = $1::uuid and r.deleted_at is null limit 10001) c',
      "with p as (select k, c1, count(*) as n, sum(b.v1) as s1 from (select null::text as k, r.\"c_money\" as v1, r.\"c_money_currency\" as c1 from tenant.\"rt_sample\" r where r.type_id = $1::uuid and r.deleted_at is null) b group by k, c1), g as (select null::text as k, coalesce(sum(n), 0) as n, sum(s1) as s1, 1 as rn from p) select to_jsonb(g.k) as key, to_jsonb(g.n) as a0, coalesce(m1.list, '[]'::jsonb) as a1 from g left join (select kj, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, c1 as c, sum(s1) as t from p where c1 is not null group by k, c1 having sum(s1) is not null) y group by kj) m1 on m1.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) order by g.rn",
    ],
    'money avg': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      "with p as (select k, c0, count(*) as n, sum(b.v0) as s0, count(b.v0) as n0 from (select null::text as k, r.\"c_money\" as v0, r.\"c_money_currency\" as c0 from tenant.\"rt_sample\" r where r.type_id = $1::uuid and r.deleted_at is null) b group by k, c0), g as (select null::text as k, coalesce(sum(n), 0) as n, sum(s0) as s0, sum(n0) as n0, 1 as rn from p) select to_jsonb(g.k) as key, coalesce(m0.list, '[]'::jsonb) as a0 from g left join (select kj, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, c0 as c, round(sum(s0) / sum(n0)) as t from p where c0 is not null group by k, c0 having sum(n0) > 0) y group by kj) m0 on m0.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) order by g.rn",
    ],
    'count by choice': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      'with p as (select k, count(*) as n from (select (r.extra->>\'0190a5e0-0000-7000-8000-000000000208\') as k from tenant."rt_sample" r where r.type_id = $1::uuid and r.deleted_at is null) b group by k), g as (select x.*, row_number() over (order by ord nulls last, k nulls last) as rn from (select k, ($2::jsonb ->> k)::int as ord, coalesce(sum(n), 0) as n from p group by k) x order by ord nulls last, k nulls last limit 1001) select to_jsonb(g.k) as key, to_jsonb(g.n) as a0 from g  order by g.rn',
    ],
    'money sum and avg by choice': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      "with p as (select k, c0, c1, count(*) as n, sum(b.v0) as s0, sum(b.v1) as s1, count(b.v1) as n1 from (select (r.extra->>'0190a5e0-0000-7000-8000-000000000208') as k, r.\"c_money\" as v0, r.\"c_money_currency\" as c0, r.\"c_money\" as v1, r.\"c_money_currency\" as c1 from tenant.\"rt_sample\" r where r.type_id = $1::uuid and r.deleted_at is null) b group by k, c0, c1), g as (select x.*, row_number() over (order by ord nulls last, k nulls last) as rn from (select k, ($2::jsonb ->> k)::int as ord, coalesce(sum(n), 0) as n, sum(s0) as s0, sum(s1) as s1, sum(n1) as n1 from p group by k) x order by ord nulls last, k nulls last limit 1001) select to_jsonb(g.k) as key, coalesce(m0.list, '[]'::jsonb) as a0, coalesce(m1.list, '[]'::jsonb) as a1 from g left join (select kj, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, c0 as c, sum(s0) as t from p where c0 is not null group by k, c0 having sum(s0) is not null) y group by kj) m0 on m0.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) left join (select kj, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, c1 as c, round(sum(s1) / sum(n1)) as t from p where c1 is not null group by k, c1 having sum(n1) > 0) y group by kj) m1 on m1.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) order by g.rn",
    ],
    'number sum and avg by month': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      'with p as (select k, sum(n) as n, sum(s0) as s0, sum(s1) as s1, sum(n1) as n1 from (select date_trunc(\'month\', ((k)::date)::timestamp)::date as k, n, s0, s1, n1 from (select k, count(*) as n, sum(b.v0) as s0, sum(b.v1) as s1, count(b.v1) as n1 from (select r."c_date" as k, r."c_numeric" as v0, r."c_numeric" as v1 from tenant."rt_sample" r where r.type_id = $1::uuid and r.deleted_at is null) b group by k) f) q group by k), g as (select x.*, row_number() over (order by k nulls last) as rn from (select k, null::int as ord, coalesce(sum(n), 0) as n, sum(s0) as s0, sum(s1) as s1, sum(n1) as n1 from p group by k) x order by k nulls last limit 1001) select to_jsonb(g.k) as key, to_jsonb(coalesce(g.s0, 0)) as a0, to_jsonb(g.s1 / nullif(g.n1, 0)) as a1 from g  order by g.rn',
    ],
    'money avg by month with a filter': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      "with p as (select k, c0, sum(n) as n, sum(s0) as s0, sum(n0) as n0 from (select date_trunc('month', ((k)::date)::timestamp)::date as k, c0, n, s0, n0 from (select k, c0, count(*) as n, sum(b.v0) as s0, count(b.v0) as n0 from (select r.\"c_date\" as k, r.\"c_money\" as v0, r.\"c_money_currency\" as c0 from tenant.\"rt_sample\" r where r.type_id = $1::uuid and r.deleted_at is null and (not (((r.extra->>'0190a5e0-0000-7000-8000-000000000208') = $2::text) is true))) b group by k, c0) f) q group by k, c0), g as (select x.*, row_number() over (order by k nulls last) as rn from (select k, null::int as ord, coalesce(sum(n), 0) as n, sum(s0) as s0, sum(n0) as n0 from p group by k) x order by k nulls last limit 1001) select to_jsonb(g.k) as key, coalesce(m0.list, '[]'::jsonb) as a0 from g left join (select kj, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, c0 as c, round(sum(s0) / sum(n0)) as t from p where c0 is not null group by k, c0 having sum(n0) > 0) y group by kj) m0 on m0.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) order by g.rn",
    ],
    'number sum by choice with a filter': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      'with p as (select k, count(*) as n, sum(b.v0) as s0 from (select (r.extra->>\'0190a5e0-0000-7000-8000-000000000208\') as k, r."c_numeric" as v0 from tenant."rt_sample" r where r.type_id = $1::uuid and r.deleted_at is null and (not (((r.extra->>\'0190a5e0-0000-7000-8000-000000000208\') = $3::text) is true))) b group by k), g as (select x.*, row_number() over (order by ord nulls last, k nulls last) as rn from (select k, ($2::jsonb ->> k)::int as ord, coalesce(sum(n), 0) as n, sum(s0) as s0 from p group by k) x order by ord nulls last, k nulls last limit 1001) select to_jsonb(g.k) as key, to_jsonb(coalesce(g.s0, 0)) as a0, to_jsonb(g.n) as a1 from g  order by g.rn',
    ],
    'money sum by week of the date-time': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      "with p as (select k, c0, count(*) as n, sum(b.v0) as s0 from (select date_trunc('week', (r.\"c_timestamptz\" at time zone 'UTC'))::date as k, r.\"c_money\" as v0, r.\"c_money_currency\" as c0 from tenant.\"rt_sample\" r where r.type_id = $1::uuid and r.deleted_at is null) b group by k, c0), g as (select x.*, row_number() over (order by k nulls last) as rn from (select k, null::int as ord, coalesce(sum(n), 0) as n, sum(s0) as s0 from p group by k) x order by k nulls last limit 1001) select to_jsonb(g.k) as key, coalesce(m0.list, '[]'::jsonb) as a0 from g left join (select kj, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, c0 as c, sum(s0) as t from p where c0 is not null group by k, c0 having sum(s0) is not null) y group by kj) m0 on m0.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) order by g.rn",
    ],
    'money avg by choice then by month': [
      "select set_config('jit', 'off', true), set_config('enable_sort', 'off', true), set_config('max_parallel_workers_per_gather', greatest(current_setting('max_parallel_workers_per_gather')::int, 3)::text, true), set_config('parallel_tuple_cost', '0.01', true)",
      'select c.live_count::text as n from tenant.record_counts c\n      where c.tenant_id = $1::uuid and c.type_id = $2::uuid',
      "with p as (select k, k2, c1, sum(n) as n, sum(s1) as s1, sum(n1) as n1 from (select k as k, date_trunc('month', ((k2)::date)::timestamp)::date as k2, c1, n, s1, n1 from (select k, k2, c1, count(*) as n, sum(b.v1) as s1, count(b.v1) as n1 from (select (r.extra->>'0190a5e0-0000-7000-8000-000000000208') as k, r.\"c_date\" as k2, r.\"c_money\" as v1, r.\"c_money_currency\" as c1 from tenant.\"rt_sample\" r where r.type_id = $1::uuid and r.deleted_at is null) b group by k, k2, c1) f) q group by k, k2, c1), g as (select x.*, row_number() over (order by ord nulls last, k nulls last, k2 nulls last) as rn from (select k, k2, ($2::jsonb ->> k)::int as ord, null::int as ord2, coalesce(sum(n), 0) as n, sum(s1) as s1, sum(n1) as n1 from p group by k, k2) x order by ord nulls last, k nulls last, k2 nulls last limit 1001) select to_jsonb(g.k) as key, to_jsonb(g.k2) as key2, to_jsonb(g.n) as a0, coalesce(m1.list, '[]'::jsonb) as a1 from g left join (select kj, k2j, jsonb_agg(jsonb_build_object('currency', c, 'amount', t) order by c collate \"C\") as list from (select coalesce(to_jsonb(k), 'null'::jsonb) as kj, coalesce(to_jsonb(k2), 'null'::jsonb) as k2j, c1 as c, round(sum(s1) / sum(n1)) as t from p where c1 is not null group by k, k2, c1 having sum(n1) > 0) y group by kj, k2j) m1 on m1.kj = coalesce(to_jsonb(g.k), 'null'::jsonb) and m1.k2j = coalesce(to_jsonb(g.k2), 'null'::jsonb) order by g.rn",
    ],
  },
};
