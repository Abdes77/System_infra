-- The split home of record data (docs/design/part-02.md 2.13, 2.14, track T02B):
-- `tenant.records_v2` has the columns of `tenant.records` plus `data_long`, and is split into 32
-- parts by a hash of `tenant_id`. The parts are tables of the schema `tenant_part`, on which the
-- app roles hold nothing: a query reaches them through the parent, whose policy and grants apply
-- (PostgreSQL checks privileges on the table a statement names). Each part is protected too, so
-- a connection that somehow reaches a part directly still sees only its tenant's rows.
-- Nothing reads or writes this table until the record store routes to it (T02BS03).
create schema tenant_part;
revoke all on schema tenant_part from public;

create table tenant.records_v2 (
  tenant_id uuid not null,
  id uuid not null,
  type_id uuid not null,
  owner_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1,
  deleted_at timestamptz,
  data jsonb not null default '{}',
  data_long jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint records_v2_version_min check (version >= 1),
  constraint records_v2_data_object check (jsonb_typeof(data) = 'object'),
  constraint records_v2_data_long_object check (jsonb_typeof(data_long) = 'object')
) partition by hash (tenant_id);

do $parts$
begin
  for n in 0..31 loop
    execute format(
      'create table tenant_part.%I partition of tenant.records_v2 '
      || 'for values with (modulus 32, remainder %s)',
      'records_v2_p' || lpad(n::text, 2, '0'), n);
  end loop;
end
$parts$;

-- The twins of the two indexes of `tenant.records` (0004); the owner index gains `id`, so a
-- list of one owner pages by id without a sort. The third serves lists by creation time.
create index records_v2_type_idx on tenant.records_v2 (tenant_id, type_id, id)
  where deleted_at is null;
create index records_v2_owner_idx on tenant.records_v2 (tenant_id, type_id, owner_id, id)
  where deleted_at is null;
create index records_v2_created_idx on tenant.records_v2 (tenant_id, type_id, created_at, id)
  where deleted_at is null;

-- The parent gets the default grants of schema `tenant` (0001); the parts, in another schema,
-- get none.
select tenant_fn.protect('tenant.records_v2');
select tenant_fn.protect(format('tenant_part.%I', 'records_v2_p' || lpad(n::text, 2, '0'))::regclass)
  from generate_series(0, 31) as n;
