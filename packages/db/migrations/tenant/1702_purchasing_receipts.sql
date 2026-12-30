-- Goods receipts and their lines (part 17, docs/design/part-17.md 3.1; track T17O): two typed record
-- tables in the form of 1512 and 1701. A posted receipt never changes, but for its reversal; nothing
-- of its lines does, so they carry the line guard of 1510 (repaired by 1515).
create table tenant.rt_purchase_receipt (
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
  order_id uuid,
  supplier_id uuid,
  receipt_date date,
  warehouse_id uuid,
  delivery_note text,
  note text,
  stock_move_id text,
  reversed_at timestamptz,
  reversed_by uuid,
  posted_at timestamptz,
  posted_by uuid,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_purchase_receipt_version_min check (version >= 1),
  constraint rt_purchase_receipt_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_purchase_receipt_status_check check (status in ('draft', 'posted', 'reversed'))
);
create index rt_purchase_receipt_type_idx
  on tenant.rt_purchase_receipt (tenant_id, type_id, id) where deleted_at is null;
create index rt_purchase_receipt_owner_idx
  on tenant.rt_purchase_receipt (tenant_id, type_id, owner_id) where deleted_at is null;
create unique index rt_purchase_receipt_number_key
  on tenant.rt_purchase_receipt (tenant_id, legal_entity_id, number) where number is not null;
create index rt_purchase_receipt_order_idx on tenant.rt_purchase_receipt (tenant_id, order_id)
  where deleted_at is null;
create index rt_purchase_receipt_posted_idx on tenant.rt_purchase_receipt (tenant_id, posted_at, id)
  where status <> 'draft';
select tenant_fn.protect('tenant.rt_purchase_receipt');
revoke delete on tenant.rt_purchase_receipt from erp_client, erp_admin;
-- The company and the supplier are the order's, written at posting: system columns.
create trigger rt_purchase_receipt_guard
  before insert or update or delete on tenant.rt_purchase_receipt
  for each row execute function tenant_fn.document_guard('purchases', 'receipt_date', 'legal_entity_id',
    'status,number,legal_entity_id,supplier_id,stock_move_id,reversed_at,reversed_by,posted_at,posted_by',
    'status,reversed_at,reversed_by');

create table tenant.rt_purchase_receipt_line (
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
  receipt_id uuid,
  position numeric,
  order_line_id uuid,
  quantity numeric(15,6),
  note text,
  product_id uuid,
  description text,
  unit text,
  stock_value bigint,
  stock_value_currency text,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_purchase_receipt_line_version_min check (version >= 1),
  constraint rt_purchase_receipt_line_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_purchase_receipt_line_quantity_check check (quantity > 0 and quantity <> 'NaN'),
  -- UN/ECE codes, as on rt_invoice_line.
  constraint rt_purchase_receipt_line_unit_check
    check (unit in ('C62', 'HUR', 'DAY', 'MON', 'KGM', 'MTR', 'LTR', 'KWH')),
  constraint rt_purchase_receipt_line_stock_value_pair
    check ((stock_value is null) = (stock_value_currency is null)
      and stock_value_currency ~ '^[A-Z]{3}$')
);
create index rt_purchase_receipt_line_type_idx
  on tenant.rt_purchase_receipt_line (tenant_id, type_id, id) where deleted_at is null;
create index rt_purchase_receipt_line_owner_idx
  on tenant.rt_purchase_receipt_line (tenant_id, type_id, owner_id) where deleted_at is null;
create index rt_purchase_receipt_line_parent_idx
  on tenant.rt_purchase_receipt_line (tenant_id, receipt_id) where deleted_at is null;
select tenant_fn.protect('tenant.rt_purchase_receipt_line');
revoke delete on tenant.rt_purchase_receipt_line from erp_client, erp_admin;
create trigger rt_purchase_receipt_line_guard
  before insert or update or delete on tenant.rt_purchase_receipt_line
  for each row execute function tenant_fn.document_line_guard('rt_purchase_receipt', 'receipt_id',
    'product_id,description,unit,stock_value,stock_value_currency');
