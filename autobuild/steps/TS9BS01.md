# TS9BS01 · Tables, exact arithmetic, feature key and result members

## Outcome

The three tables of stored totals exist in every tenant database, isolated like every tenant table, with
SQL functions that add and subtract sums exactly. The feature `totals.rollups` exists and is off, and a totals result
can say when it was computed. Nothing uses any of it yet: every later step builds on these exact names.

## Read

- autobuild/steps/TS9B-common.md (all of it)
- `sed -n '/^### 3.1/,/^### 3.2/p' docs/design/part-32.md` (the tables; corrected below)
- docs/HOWTO.md: "Add a migration", "Add a tenant table", "Add a feature key" (`grep -n '^## ' docs/HOWTO.md`, then `sed`)
- packages/db/migrations/tenant/1200_org_units.sql, 0740_computed_fields.sql (style, `protect`)
- packages/db/src/tenant-tables.ts, packages/db/test/tenant-tables.test.ts
- packages/db/test/tenant-rows.ts (`record_counts`, `change_log`), packages/db/test/client-role.extras.json
- packages/config/src/features.ts (end of the list); `grep -rn "ai.builder" packages/*/test packages/server/src/testing.ts`
  shows every list a new key must join
- packages/records/src/contract.ts lines 400 to 460 and `RecordStoreDeps`; `totalsResultSchema` in
  packages/api-contract/src/schemas/records.ts

## Owns

- packages/db/migrations/tenant/3200_totals_rollups.sql, packages/db/test/totals-tables.test.ts
- the entries in the files above

## Do not change

- frozen contract tests and documents, other migrations, the checks

## The migration

`tenant.totals_rollups` exactly as design 3.1, with two columns more, `check_bucket timestamptz` and `check_kh bytea` (the position of the daily comparison).
Unique index `totals_rollups_active_idx on (tenant_id, type_id, def_hash) where state in ('building','live')`.
**No `tenant.totals_sync`.** `tenant.totals_rollup_members` as design 3.1, with the generated column `kh` of the rows table and
`create index totals_rollup_members_key_idx on tenant.totals_rollup_members (tenant_id, rollup_id, bucket, kh)`: the daily comparison reads members by key range. The rows and the functions, tried on PostgreSQL 16
and with `check:migrations` while planning:

```sql
create function tenant_fn.totals_key(k1 jsonb, k2 jsonb, k3 jsonb, k4 jsonb) returns bytea
language sql immutable parallel safe strict set search_path = pg_catalog, pg_temp
as $fn$ select pg_catalog.sha256(pg_catalog.convert_to(
  pg_catalog.jsonb_build_array(k1, k2, k3, k4)::pg_catalog.text, 'UTF8')) $fn$;

create table tenant.totals_rollup_rows (
  tenant_id uuid not null, rollup_id uuid not null, bucket timestamptz not null,
  k1 jsonb not null default 'null', k2 jsonb not null default 'null',
  k3 jsonb not null default 'null', k4 jsonb not null default 'null',
  kh bytea not null generated always as (tenant_fn.totals_key(k1, k2, k3, k4)) stored,
  n bigint not null, v jsonb not null default '{}',
  primary key (tenant_id, rollup_id, bucket, kh)
);

create function tenant_fn.totals_add(a jsonb, b jsonb, sign int) returns jsonb
language sql immutable parallel safe strict set search_path = pg_catalog, pg_temp
as $fn$
  with e as (
    select f.key as field, c.key as currency,
           (c.value ->> 0)::pg_catalog.numeric as s, (c.value ->> 1)::pg_catalog.numeric as n
      from pg_catalog.jsonb_each(a) f, lateral pg_catalog.jsonb_each(f.value) c
    union all
    select f.key, c.key, sign * (c.value ->> 0)::pg_catalog.numeric, sign * (c.value ->> 1)::pg_catalog.numeric
      from pg_catalog.jsonb_each(b) f, lateral pg_catalog.jsonb_each(f.value) c
  ), g as (
    select field, currency, pg_catalog.sum(s) as s, pg_catalog.sum(n) as n
      from e group by field, currency having pg_catalog.sum(n) <> 0
  ), h as (
    select field, pg_catalog.jsonb_object_agg(currency, pg_catalog.jsonb_build_array(s, n)) as cs
      from g group by field
  )
  select coalesce(pg_catalog.jsonb_object_agg(field, cs), '{}'::pg_catalog.jsonb) from h
$fn$;
```

`tenant_fn.totals_add_1(a, b)` = `totals_add(a, b, 1)` and `create aggregate tenant_fn.totals_sum(jsonb) (sfunc =
tenant_fn.totals_add_1, stype = jsonb, initcond = '{}', combinefunc = tenant_fn.totals_add_1, parallel = safe)`.
`revoke all ... from public`, then `grant execute` on all four to `erp_client`, `erp_admin`. `tenant_fn.protect` on the three
tables; both app roles keep the default grants of schema `tenant` (the worker writes as `erp_client`, staff and the restore
as `erp_admin`). Say in the header what each table holds and that members and rows are derived copies of record data.

## The rest

- `TENANT_TABLES`: `totals_rollups` `keep`, `totals_rollup_rows` and `totals_rollup_members` `transient`, each with the reason
  of common section 2 item 9 in a comment; the counts and lists of `tenant-tables.test.ts` follow. Check who reads
  `TRANSIENT_TABLES` (`procedures/export.ts`, `restore/`): nothing may assume that the admin role cannot read a transient table.
- Row factories, the three table lines and the four `EXECUTE` lines of the extras, the Drizzle tables if
  `packages/db/src/schema/tenant.ts` has its neighbours.
- Feature `{ key: 'totals.rollups', description: 'Totals of large record types answered from stored totals kept up to date in the
  background' }`, in no plan and off in the test plans (as `ai.builder`).
- `contract.ts`: `TotalsResult.computedAt?: string` (ISO instant), `TotalsResult.advice?: { reason: Advice }` (type-only import of
  `Advice` from `./rollup/types.ts`; if that makes a cycle, move the type to `contract.ts` and re-export it there), `RecordStoreDeps.rollups?: boolean` and
  `explainTotals?: boolean` with one-line comments; accepted, unused. `totalsResultSchema` gains both members, optional, the reason as an enum of the seven values.

## Tests: `packages/db/test/totals-tables.test.ts`, names with these tags

- `totals-key:` four dimensions of 2,000 four-byte characters each are stored; two rows that differ only in the last character are two rows; `null` differs from the text `"null"`
- `totals-add:` negative deltas, a currency that reaches count 0 disappears, a field left empty disappears, 30 currencies, values beyond 2^53 and with decimals exact
- `totals-sum:` the aggregate equals adding one by one, also with forced parallel workers
- `no-table-read:` the four functions depend on no table (`pg_depend`, `pg_proc`) and are not `security definer` (K1 case 5 of design 5.3)
- `grants:` `erp_client` and `erp_admin` may execute, `public` may not; each table has forced row-level security with the one tenant policy

## Done when

- `pnpm db:migrate`, again (nothing to do), `pnpm db:migrate --target test` and `pnpm check:migrations` pass
- `node autobuild/steps/ts9b-checks.mjs cases s01` passes
- `pnpm test packages/db/test packages/api-contract/test packages/config/test` passes
- `pnpm test:contract packages/db/test/contract` passes, unchanged
- `pnpm test packages/server/test/isolation/tables.test.ts packages/server-admin/test/restore packages/server-admin/test/export-delete` passes
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- Any code that fills or reads the tables (TS9BS03 on); the swap of a restore (TS9BS12).
