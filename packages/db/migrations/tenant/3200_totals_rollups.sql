-- Stored totals (docs/design/part-32.md 3.1, track TS9B): small rows kept up to date in the
-- background, from which a `totals` question may be answered instead of over every record.
--
-- - `totals_rollups`: one row per definition of stored totals of a record type (its date field and
--   grain, at most four dimensions, at most ten measured fields) with its state, how far into the
--   change log it has been kept up to date, and how far its filling and its daily comparison are.
--   Definitions and positions only, no record value.
-- - `totals_rollup_rows`: the totals: one row per bucket of time and combination of the values of
--   the dimensions, with the number of records and per measured field and currency [sum, count].
-- - `totals_rollup_members`: one row per record a rollup counts: the version, the bucket and the
--   values it was last counted with, so that a change takes away exactly what was added.
--
-- The rows and the members are DERIVED COPIES OF RECORD DATA: they are built from the records, may
-- be thrown away and built again at any time, are never exported nor restored, and are erased with
-- the records. Read them only through the record store (CLAUDE.md, "Data").
--
-- A dimension without a value is JSON `null`; a record without a date lies in the bucket
-- `-infinity`; `v` is {"<field id>": {"<currency, '' for a number>": [sum, count]}}, without an
-- entry for a field without a value.
--
-- The four functions live in schema `tenant`, not in `tenant_fn`: `erp_client` needs them (the
-- background worker writes as `erp_client`, and a generated column runs its function as the
-- writer), and docs/contracts/tenancy.md §1.5 gives it nothing in `tenant_fn`, ever. They are pure
-- arithmetic on their arguments: they read no table and run with the rights of their caller.

-- The key of a stored row: the values of the four dimensions as one SHA-256. The values themselves
-- (texts up to 500, addresses up to 2,000 characters) do not fit an index entry.
create function tenant.totals_key(
  k1 pg_catalog.jsonb, k2 pg_catalog.jsonb, k3 pg_catalog.jsonb, k4 pg_catalog.jsonb
) returns pg_catalog.bytea
language sql
immutable
strict
parallel safe
set search_path = pg_catalog, pg_temp
as $fn$
  select pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_array(k1, k2, k3, k4)::pg_catalog.text, 'UTF8'))
$fn$;

-- a + sign * b for two values of the column `v`, exactly (numeric): per field and currency both the
-- sum and the count. A currency whose count is 0 is left out, and so is a field left empty.
create function tenant.totals_add(
  a pg_catalog.jsonb, b pg_catalog.jsonb, sign pg_catalog.int4
) returns pg_catalog.jsonb
language sql
immutable
strict
parallel safe
set search_path = pg_catalog, pg_temp
as $fn$
  with e as (
    select f.key as field, c.key as currency,
           (c.value ->> 0)::pg_catalog.numeric as s, (c.value ->> 1)::pg_catalog.numeric as n
      from pg_catalog.jsonb_each(a) f, lateral pg_catalog.jsonb_each(f.value) c
    union all
    select f.key, c.key,
           sign * (c.value ->> 0)::pg_catalog.numeric, sign * (c.value ->> 1)::pg_catalog.numeric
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

-- The step of the aggregate below. In PL/pgSQL because it runs once per row: PL/pgSQL keeps the plan
-- of `totals_add` for the whole statement, a function in SQL would plan it anew for every row.
create function tenant.totals_add_1(a pg_catalog.jsonb, b pg_catalog.jsonb)
returns pg_catalog.jsonb
language plpgsql
immutable
strict
parallel safe
set search_path = pg_catalog, pg_temp
as $fn$
begin
  return tenant.totals_add(a, b, 1);
end
$fn$;

-- The sum of many values of the column `v`; `{}` for none.
create aggregate tenant.totals_sum(pg_catalog.jsonb) (
  sfunc = tenant.totals_add_1,
  stype = pg_catalog.jsonb,
  initcond = '{}',
  combinefunc = tenant.totals_add_1,
  parallel = safe
);

revoke all on function
  tenant.totals_key(pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.jsonb),
  tenant.totals_add(pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.int4),
  tenant.totals_add_1(pg_catalog.jsonb, pg_catalog.jsonb),
  tenant.totals_sum(pg_catalog.jsonb)
  from public;
grant execute on function
  tenant.totals_key(pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.jsonb),
  tenant.totals_add(pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.int4),
  tenant.totals_add_1(pg_catalog.jsonb, pg_catalog.jsonb),
  tenant.totals_sum(pg_catalog.jsonb)
  to erp_client, erp_admin;

-- `check_bucket` and `check_kh` are the key of the last stored row the daily comparison has done,
-- `check_after` the last record it has done, `backfill_after` the last record filled in.
create table tenant.totals_rollups (
  tenant_id uuid not null,
  id uuid not null,
  type_id uuid not null,
  date_field text,
  grain text not null,
  dims text[] not null default '{}',
  measures text[] not null default '{}',
  def_hash text not null,
  source text not null,
  state text not null default 'building',
  reason text,
  epoch int not null default 1,
  cursor_txid bigint not null,
  synced_at timestamptz,
  backfill_after uuid,
  row_count bigint not null default 0,
  member_count bigint not null default 0,
  unneeded_since timestamptz,
  checked_at timestamptz,
  check_after uuid,
  check_bucket timestamptz,
  check_kh bytea,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint totals_rollups_grain_check check (grain in ('day', 'hour', 'none')),
  constraint totals_rollups_date_check check ((grain = 'none') = (date_field is null)),
  constraint totals_rollups_dims_check check (cardinality(dims) <= 4),
  constraint totals_rollups_measures_check check (cardinality(measures) <= 10),
  constraint totals_rollups_source_check check (source in ('plan', 'staff')),
  constraint totals_rollups_state_check
    check (state in ('building', 'live', 'disabled', 'failed'))
);
create unique index totals_rollups_active_idx on tenant.totals_rollups
  (tenant_id, type_id, def_hash) where state in ('building', 'live');
select tenant_fn.protect('tenant.totals_rollups');

create table tenant.totals_rollup_rows (
  tenant_id uuid not null,
  rollup_id uuid not null,
  bucket timestamptz not null,
  k1 jsonb not null default 'null',
  k2 jsonb not null default 'null',
  k3 jsonb not null default 'null',
  k4 jsonb not null default 'null',
  kh bytea not null generated always as (tenant.totals_key(k1, k2, k3, k4)) stored,
  n bigint not null,
  v jsonb not null default '{}',
  primary key (tenant_id, rollup_id, bucket, kh)
);
select tenant_fn.protect('tenant.totals_rollup_rows');

create table tenant.totals_rollup_members (
  tenant_id uuid not null,
  rollup_id uuid not null,
  record_id uuid not null,
  version int not null,
  bucket timestamptz not null,
  k1 jsonb not null default 'null',
  k2 jsonb not null default 'null',
  k3 jsonb not null default 'null',
  k4 jsonb not null default 'null',
  kh bytea not null generated always as (tenant.totals_key(k1, k2, k3, k4)) stored,
  v jsonb not null default '{}',
  primary key (tenant_id, rollup_id, record_id)
);
-- The daily comparison reads the members by ranges of the key of the stored rows.
create index totals_rollup_members_key_idx on tenant.totals_rollup_members
  (tenant_id, rollup_id, bucket, kh);
select tenant_fn.protect('tenant.totals_rollup_members');
