-- Purchase orders and their lines (part 17, docs/design/part-17.md 3.1; track T17O): two typed
-- record tables in the form of 1512, whose head holds here too (the names of the checks, no foreign
-- key, `required` judged by the record store). No template uses them yet.
--
-- A placed order is `posted`, a cancelled one `reversed`. Its lines have operational columns, the
-- quantities and values that receipts and invoices move, so they carry the guard of 1700.
--
-- The area `purchase_orders` is closed by a lock of the area `all` alone: an order is no posting of
-- the ledger, so `periodAreas()` does not offer it. A currency is three capital letters; that of an
-- amount is checked in the check of its pair.
create table tenant.rt_purchase_order (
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
  status text not null default 'draft',
  number text,
  legal_entity_id uuid,
  supplier_id uuid,
  order_date date,
  expected_date date,
  warehouse_id uuid,
  currency text,
  supplier_reference text,
  note text,
  net_total bigint,
  net_total_currency text,
  receipt_state text,
  invoice_state text,
  closed_at timestamptz,
  sent_at timestamptz,
  posted_at timestamptz,
  posted_by uuid,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_purchase_order_version_min check (version >= 1),
  constraint rt_purchase_order_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_purchase_order_status_check check (status in ('draft', 'posted', 'reversed')),
  constraint rt_purchase_order_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint rt_purchase_order_receipt_state_check
    check (receipt_state in ('none', 'partial', 'full')),
  constraint rt_purchase_order_invoice_state_check
    check (invoice_state in ('none', 'partial', 'full')),
  constraint rt_purchase_order_net_total_pair
    check ((net_total is null) = (net_total_currency is null)
      and net_total_currency ~ '^[A-Z]{3}$')
);
create index rt_purchase_order_type_idx
  on tenant.rt_purchase_order (tenant_id, type_id, id) where deleted_at is null;
create index rt_purchase_order_owner_idx
  on tenant.rt_purchase_order (tenant_id, type_id, owner_id) where deleted_at is null;
create unique index rt_purchase_order_number_key
  on tenant.rt_purchase_order (tenant_id, legal_entity_id, number) where number is not null;
create index rt_purchase_order_supplier_idx
  on tenant.rt_purchase_order (tenant_id, supplier_id, order_date) where deleted_at is null;
create index rt_purchase_order_open_idx
  on tenant.rt_purchase_order (tenant_id, legal_entity_id, expected_date)
  where status = 'posted' and closed_at is null and deleted_at is null;
-- For the reads of the posted documents before a closed account is deleted, as 1518.
create index rt_purchase_order_posted_idx on tenant.rt_purchase_order (tenant_id, posted_at, id)
  where status <> 'draft';
select tenant_fn.protect('tenant.rt_purchase_order');
revoke delete on tenant.rt_purchase_order from erp_client, erp_admin;
-- Area, date column, entity column, system columns, operational columns (system columns that may
-- still change after placing).
create trigger rt_purchase_order_guard before insert or update or delete on tenant.rt_purchase_order
  for each row execute function tenant_fn.document_guard('purchase_orders', 'order_date', 'legal_entity_id',
    'status,number,net_total,net_total_currency,receipt_state,invoice_state,closed_at,sent_at,posted_at,posted_by',
    'status,receipt_state,invoice_state,closed_at,sent_at');

create table tenant.rt_purchase_order_line (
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
  order_id uuid,
  position numeric,
  product_id uuid,
  description text,
  quantity numeric(15,6),
  unit text,
  unit_price bigint,
  unit_price_currency text,
  discount_percent numeric(7,4),
  supply text not null default 'goods',
  expected_date date,
  net_amount bigint,
  net_amount_currency text,
  warehouse_id uuid,
  received_quantity numeric(15,6) not null default 0,
  invoiced_quantity numeric(15,6) not null default 0,
  cancelled_quantity numeric(15,6) not null default 0,
  open_quantity numeric(15,6),
  received_value_base bigint,
  received_value_base_currency text,
  grni_cleared_base bigint,
  grni_cleared_base_currency text,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_purchase_order_line_version_min check (version >= 1),
  constraint rt_purchase_order_line_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_purchase_order_line_quantity_check check (quantity > 0 and quantity <> 'NaN'),
  -- UN/ECE codes, as on rt_invoice_line.
  constraint rt_purchase_order_line_unit_check
    check (unit in ('C62', 'HUR', 'DAY', 'MON', 'KGM', 'MTR', 'LTR', 'KWH')),
  constraint rt_purchase_order_line_discount_percent_check
    check (discount_percent between 0 and 100),
  constraint rt_purchase_order_line_supply_check check (supply in ('goods', 'services')),
  constraint rt_purchase_order_line_unit_price_pair
    check ((unit_price is null) = (unit_price_currency is null)
      and unit_price_currency ~ '^[A-Z]{3}$'),
  constraint rt_purchase_order_line_net_amount_pair
    check ((net_amount is null) = (net_amount_currency is null)
      and net_amount_currency ~ '^[A-Z]{3}$'),
  constraint rt_purchase_order_line_received_value_base_pair
    check ((received_value_base is null) = (received_value_base_currency is null)
      and received_value_base_currency ~ '^[A-Z]{3}$'),
  constraint rt_purchase_order_line_grni_cleared_base_pair
    check ((grni_cleared_base is null) = (grni_cleared_base_currency is null)
      and grni_cleared_base_currency ~ '^[A-Z]{3}$')
);
create index rt_purchase_order_line_type_idx
  on tenant.rt_purchase_order_line (tenant_id, type_id, id) where deleted_at is null;
create index rt_purchase_order_line_owner_idx
  on tenant.rt_purchase_order_line (tenant_id, type_id, owner_id) where deleted_at is null;
create index rt_purchase_order_line_parent_idx on tenant.rt_purchase_order_line (tenant_id, order_id)
  where deleted_at is null;
create index rt_purchase_order_line_open_idx
  on tenant.rt_purchase_order_line (tenant_id, product_id, warehouse_id)
  where open_quantity > 0 and deleted_at is null;
select tenant_fn.protect('tenant.rt_purchase_order_line');
revoke delete on tenant.rt_purchase_order_line from erp_client, erp_admin;
-- Parent table, parent column, system columns, operational columns (what receipts, invoices and a
-- cancellation move on a line of a placed order).
create trigger rt_purchase_order_line_guard
  before insert or update or delete on tenant.rt_purchase_order_line
  for each row execute function tenant_fn.document_line_guard_op('rt_purchase_order', 'order_id',
    'net_amount,net_amount_currency,warehouse_id,received_quantity,invoiced_quantity,cancelled_quantity,open_quantity,received_value_base,received_value_base_currency,grni_cleared_base,grni_cleared_base_currency',
    'received_quantity,invoiced_quantity,cancelled_quantity,open_quantity,received_value_base,received_value_base_currency,grni_cleared_base,grni_cleared_base_currency');
