-- Stock moves and their lines (part 16, design 3.1 and D2): two typed record tables in the form of
-- the invoice tables (1512). One move is one document: a receipt, an issue, a transfer, an
-- adjustment or a count, first a draft, then posted, later perhaps reversed. The guards of 1510
-- (as repaired by 1515) hold on both: a posted move and its lines never change, but for the
-- operational column `status`, which a reversal sets.
--
-- `status`, `number` and `posted_at` are the fixed names of `document_guard`. The columns a user
-- must fill are nullable here: the record store judges `required`. No table has a foreign key: one
-- with `cascade` or `set null` would run as the owner, whom the guards let pass (1510).
--
-- Names: a check on the value of one column is `<table>_<column>_check` and no other check is named
-- so, because the record store finds the field by it; a money pair is `<table>_<column>_pair`.
create table tenant.rt_stock_move (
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
  kind text not null default 'receipt',
  status text not null default 'draft',
  number text,
  legal_entity_id uuid,
  warehouse_id uuid,
  to_warehouse_id uuid,
  move_date date,
  reason text,
  reference text,
  note text,
  currency text,
  exchange_rate numeric(24,12),
  total_value bigint,
  total_value_currency text,
  reverses_id uuid,
  source_type_id text,
  source_id text,
  posted_at timestamptz,
  posted_by uuid,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_stock_move_version_min check (version >= 1),
  constraint rt_stock_move_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_stock_move_kind_check
    check (kind in ('receipt', 'issue', 'transfer', 'adjustment', 'count')),
  constraint rt_stock_move_status_check check (status in ('draft', 'posted', 'reversed')),
  constraint rt_stock_move_reason_check
    check (reason in ('purchase', 'sale', 'return', 'production', 'scrap', 'internal_use',
                      'correction', 'count', 'other')),
  constraint rt_stock_move_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint rt_stock_move_total_value_pair
    check ((total_value is null) = (total_value_currency is null))
);
create index rt_stock_move_type_idx on tenant.rt_stock_move (tenant_id, type_id, id) where deleted_at is null;
create index rt_stock_move_owner_idx on tenant.rt_stock_move (tenant_id, type_id, owner_id) where deleted_at is null;
create unique index rt_stock_move_number_key on tenant.rt_stock_move (tenant_id, legal_entity_id, number)
  where number is not null;
create index rt_stock_move_warehouse_idx on tenant.rt_stock_move (tenant_id, warehouse_id, move_date)
  where deleted_at is null;
-- One move per record it was made from, its reversal apart; one reversal per move.
create unique index rt_stock_move_source_key on tenant.rt_stock_move (tenant_id, source_type_id, source_id)
  where source_id is not null and reverses_id is null and deleted_at is null;
create unique index rt_stock_move_reverses_key on tenant.rt_stock_move (tenant_id, reverses_id)
  where reverses_id is not null and deleted_at is null;
-- The posted moves in the order they were posted, page by page, before a closed account is deleted
-- (`packages/server-admin/src/lifecycle/documents.ts`; as 1518 for the invoices).
create index rt_stock_move_posted_idx on tenant.rt_stock_move (tenant_id, posted_at, id)
  where status <> 'draft';
select tenant_fn.protect('tenant.rt_stock_move');
revoke delete on tenant.rt_stock_move from erp_client, erp_admin;
-- Area, date column, entity column, system columns, operational columns (system columns that may
-- still change after posting). The entity is the warehouse's, so the system writes it.
create trigger rt_stock_move_guard before insert or update or delete on tenant.rt_stock_move
  for each row execute function tenant_fn.document_guard('inventory', 'move_date', 'legal_entity_id',
    'status,number,legal_entity_id,exchange_rate,total_value,total_value_currency,reverses_id,source_type_id,source_id,posted_at,posted_by',
    'status');

-- `given_value` is the value a receipt line was given in place of a unit cost.
create table tenant.rt_stock_move_line (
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
  move_id uuid,
  position numeric,
  product_id uuid,
  quantity numeric(15,6),
  counted_quantity numeric(15,6),
  unit_cost bigint,
  unit_cost_currency text,
  note text,
  unit text,
  expected_quantity numeric(15,6),
  quantity_delta numeric(15,6),
  value bigint,
  value_currency text,
  source_line_id text,
  given_value bigint,
  given_value_currency text,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_stock_move_line_version_min check (version >= 1),
  constraint rt_stock_move_line_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_stock_move_line_counted_quantity_check check (counted_quantity >= 0),
  constraint rt_stock_move_line_unit_cost_pair
    check ((unit_cost is null) = (unit_cost_currency is null)),
  constraint rt_stock_move_line_value_pair check ((value is null) = (value_currency is null)),
  constraint rt_stock_move_line_given_value_pair
    check ((given_value is null) = (given_value_currency is null))
);
create index rt_stock_move_line_type_idx on tenant.rt_stock_move_line (tenant_id, type_id, id) where deleted_at is null;
create index rt_stock_move_line_owner_idx on tenant.rt_stock_move_line (tenant_id, type_id, owner_id) where deleted_at is null;
create index rt_stock_move_line_parent_idx on tenant.rt_stock_move_line (tenant_id, move_id)
  where deleted_at is null;
create index rt_stock_move_line_product_idx on tenant.rt_stock_move_line (tenant_id, product_id)
  where deleted_at is null;
select tenant_fn.protect('tenant.rt_stock_move_line');
revoke delete on tenant.rt_stock_move_line from erp_client, erp_admin;
-- Parent table, parent column, system columns.
create trigger rt_stock_move_line_guard before insert or update or delete on tenant.rt_stock_move_line
  for each row execute function tenant_fn.document_line_guard('rt_stock_move', 'move_id',
    'unit,expected_quantity,quantity_delta,value,value_currency,source_line_id,given_value,given_value_currency');
