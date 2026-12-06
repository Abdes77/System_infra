-- The record tables (docs/contracts/records.md §1): `records` for json storage and `rt_sample`,
-- the one typed table. Both follow tenancy.md §2 and get the default grants of schema tenant.
create table tenant.records (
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
  primary key (tenant_id, id),
  constraint records_version_min check (version >= 1),
  constraint records_data_object check (jsonb_typeof(data) = 'object')
);
create index records_type_idx on tenant.records (tenant_id, type_id, id) where deleted_at is null;
create index records_owner_idx on tenant.records (tenant_id, type_id, owner_id) where deleted_at is null;
select tenant_fn.protect('tenant.records');

create table tenant.rt_sample (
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
  c_text text,
  c_numeric numeric,
  c_money bigint,
  c_money_currency text,
  c_date date,
  c_timestamptz timestamptz,
  c_boolean boolean,
  c_jsonb jsonb,
  c_uuid uuid,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_sample_version_min check (version >= 1),
  constraint rt_sample_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_sample_money_pair check ((c_money is null) = (c_money_currency is null))
);
create index rt_sample_type_idx on tenant.rt_sample (tenant_id, type_id, id) where deleted_at is null;
create index rt_sample_owner_idx on tenant.rt_sample (tenant_id, type_id, owner_id) where deleted_at is null;
select tenant_fn.protect('tenant.rt_sample');
