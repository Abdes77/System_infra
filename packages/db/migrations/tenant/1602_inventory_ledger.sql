-- The stock ledger and the balances kept from it (part 16, design 3.1): two typed record tables
-- that only the system writes. `move_id` and `line_id` are plain uuids, tied to no other table, so
-- this file applies whether or not the tables of the stock documents exist.

-- One row per product line and warehouse a posting touched. An entry is legally fixed: a mistake
-- is corrected by a new entry, so the app roles hold neither UPDATE nor DELETE.
create table tenant.rt_stock_entry (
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
  move_id uuid not null,
  line_id uuid,
  legal_entity_id uuid not null,
  warehouse_id uuid not null,
  product_id uuid not null,
  entry_date date not null,
  kind text not null,
  entry_type text not null default 'move',
  reason text,
  quantity numeric(15,6) not null,
  value bigint not null,
  value_currency text not null,
  quantity_after numeric(15,6) not null,
  value_after bigint not null,
  value_after_currency text not null,
  source_type_id text,
  source_id text,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_stock_entry_version_min check (version >= 1),
  constraint rt_stock_entry_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_stock_entry_kind_check
    check (kind in ('receipt', 'issue', 'transfer', 'adjustment', 'count')),
  constraint rt_stock_entry_type_check check (entry_type in ('move', 'revaluation')),
  constraint rt_stock_entry_reason_check
    check (reason in ('purchase', 'sale', 'return', 'production', 'scrap', 'internal_use',
                      'correction', 'count', 'other')),
  constraint rt_stock_entry_value_pair check ((value is null) = (value_currency is null)),
  constraint rt_stock_entry_value_after_pair
    check ((value_after is null) = (value_after_currency is null))
);
create index rt_stock_entry_type_idx on tenant.rt_stock_entry (tenant_id, type_id, id) where deleted_at is null;
create index rt_stock_entry_owner_idx on tenant.rt_stock_entry (tenant_id, type_id, owner_id) where deleted_at is null;
-- The stock card, newest first. The record store writes each sort as `<column> <dir> nulls last`,
-- and PostgreSQL walks an index for it only when the index says the same.
create index rt_stock_entry_card_idx on tenant.rt_stock_entry
  (tenant_id, product_id, warehouse_id, entry_date desc nulls last, id desc nulls last)
  where deleted_at is null;
create index rt_stock_entry_move_idx on tenant.rt_stock_entry (tenant_id, move_id);
create index rt_stock_entry_entity_idx on tenant.rt_stock_entry (tenant_id, legal_entity_id, entry_date) where deleted_at is null;
select tenant_fn.protect('tenant.rt_stock_entry');
revoke update, delete on tenant.rt_stock_entry from erp_client, erp_admin;

-- What is on hand per warehouse and product. `cost_rate` is the exact average (minor units per
-- unit, 12 decimals) as text; `average_cost` is the same, rounded for display. The posting locks
-- and updates this row, so the app roles hold no DELETE.
create table tenant.rt_stock_balance (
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
  warehouse_id uuid not null,
  legal_entity_id uuid not null,
  product_id uuid not null,
  on_hand numeric(15,6) not null default 0,
  value bigint not null default 0,
  value_currency text not null,
  average_cost bigint,
  average_cost_currency text,
  cost_rate text,
  min_quantity numeric(15,6),
  below_minimum boolean not null default false,
  last_entry_at timestamptz,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_stock_balance_version_min check (version >= 1),
  constraint rt_stock_balance_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_stock_balance_value_pair check ((value is null) = (value_currency is null)),
  constraint rt_stock_balance_average_cost_pair
    check ((average_cost is null) = (average_cost_currency is null)),
  constraint rt_stock_balance_cost_rate_check check (cost_rate ~ '^-?[0-9]{1,20}\.[0-9]{12}$')
);
create index rt_stock_balance_type_idx on tenant.rt_stock_balance (tenant_id, type_id, id) where deleted_at is null;
create index rt_stock_balance_owner_idx on tenant.rt_stock_balance (tenant_id, type_id, owner_id) where deleted_at is null;
create unique index rt_stock_balance_key on tenant.rt_stock_balance (tenant_id, warehouse_id, product_id) where deleted_at is null;
create index rt_stock_balance_low_idx on tenant.rt_stock_balance (tenant_id, warehouse_id) where below_minimum and deleted_at is null;
select tenant_fn.protect('tenant.rt_stock_balance');
revoke delete on tenant.rt_stock_balance from erp_client, erp_admin;
