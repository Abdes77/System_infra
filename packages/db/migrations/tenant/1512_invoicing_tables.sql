-- Invoices, their lines and their tax rows (part 15, design D6 and 3.2; track T15D): three typed
-- record tables, each like `rt_sample` of 0004 (the ten system columns, `extra`, the two indexes).
-- No template uses them yet. The guards of 1510 hold on them: a posted invoice, its lines and its
-- tax rows never change, but for the operational columns (payment, stored file, delivery).
--
-- `status`, `number` and `posted_at` are the fixed names of `document_guard`. The columns a user
-- must fill are nullable here: the record store judges `required`. No table has a foreign key: one
-- with `cascade` or `set null` would run as the owner, whom the guards let pass (1510).
--
-- Names: a check on the value of one column is `<table>_<column>_check` and no other check is named
-- so, because the record store finds the field by it; a money pair is `<table>_<column>_pair`.
create table tenant.rt_invoice (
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
  kind text not null default 'invoice',
  status text not null default 'draft',
  number text,
  legal_entity_id uuid,
  customer_id uuid,
  credits_id uuid,
  issue_date date,
  delivery_date date,
  due_date date,
  currency text,
  buyer_reference text,
  order_reference text,
  note text,
  buyer_name text,
  buyer_vat_number text,
  buyer_registration_number text,
  buyer_country text,
  buyer_peppol_id text,
  buyer_address text,
  buyer_email text,
  seller_name text,
  seller_vat_number text,
  seller_registration_number text,
  seller_country text,
  seller_peppol_id text,
  payment_account text,
  payment_reference text,
  seller_address text,
  exchange_rate numeric(24,12),
  net_total bigint,
  net_total_currency text,
  tax_total bigint,
  tax_total_currency text,
  total bigint,
  total_currency text,
  net_total_base bigint,
  net_total_base_currency text,
  tax_total_base bigint,
  tax_total_base_currency text,
  total_base bigint,
  total_base_currency text,
  paid_amount bigint,
  paid_amount_currency text,
  credited_amount bigint,
  credited_amount_currency text,
  open_amount bigint,
  open_amount_currency text,
  payment_state text,
  render_state text,
  delivery_state text,
  posted_at timestamptz,
  posted_by uuid,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_invoice_version_min check (version >= 1),
  constraint rt_invoice_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_invoice_kind_check check (kind in ('invoice', 'credit_note')),
  constraint rt_invoice_status_check check (status in ('draft', 'posted', 'reversed')),
  constraint rt_invoice_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint rt_invoice_payment_state_check check (payment_state in ('open', 'partial', 'paid')),
  constraint rt_invoice_render_state_check check (render_state in ('pending', 'done', 'failed')),
  constraint rt_invoice_delivery_state_check
    check (delivery_state in ('sending', 'sent', 'delivered', 'failed')),
  constraint rt_invoice_net_total_pair check ((net_total is null) = (net_total_currency is null)),
  constraint rt_invoice_tax_total_pair check ((tax_total is null) = (tax_total_currency is null)),
  constraint rt_invoice_total_pair check ((total is null) = (total_currency is null)),
  constraint rt_invoice_net_total_base_pair
    check ((net_total_base is null) = (net_total_base_currency is null)),
  constraint rt_invoice_tax_total_base_pair
    check ((tax_total_base is null) = (tax_total_base_currency is null)),
  constraint rt_invoice_total_base_pair check ((total_base is null) = (total_base_currency is null)),
  constraint rt_invoice_paid_amount_pair
    check ((paid_amount is null) = (paid_amount_currency is null)),
  constraint rt_invoice_credited_amount_pair
    check ((credited_amount is null) = (credited_amount_currency is null)),
  constraint rt_invoice_open_amount_pair
    check ((open_amount is null) = (open_amount_currency is null))
);
create index rt_invoice_type_idx on tenant.rt_invoice (tenant_id, type_id, id) where deleted_at is null;
create index rt_invoice_owner_idx on tenant.rt_invoice (tenant_id, type_id, owner_id) where deleted_at is null;
create unique index rt_invoice_number_key on tenant.rt_invoice (tenant_id, legal_entity_id, number)
  where number is not null;
create index rt_invoice_credits_idx on tenant.rt_invoice (tenant_id, credits_id)
  where credits_id is not null;
create index rt_invoice_open_idx on tenant.rt_invoice (tenant_id, legal_entity_id, due_date)
  where status = 'posted' and deleted_at is null;
select tenant_fn.protect('tenant.rt_invoice');
revoke delete on tenant.rt_invoice from erp_client, erp_admin;
-- Area, date column, entity column, system columns, operational columns (system columns that may
-- still change after posting).
create trigger rt_invoice_guard before insert or update or delete on tenant.rt_invoice
  for each row execute function tenant_fn.document_guard('sales', 'issue_date', 'legal_entity_id',
    'kind,status,number,credits_id,seller_name,seller_vat_number,seller_registration_number,seller_country,seller_peppol_id,payment_account,payment_reference,seller_address,exchange_rate,net_total,net_total_currency,tax_total,tax_total_currency,total,total_currency,net_total_base,net_total_base_currency,tax_total_base,tax_total_base_currency,total_base,total_base_currency,paid_amount,paid_amount_currency,credited_amount,credited_amount_currency,open_amount,open_amount_currency,payment_state,render_state,delivery_state,posted_at,posted_by',
    'status,paid_amount,paid_amount_currency,credited_amount,credited_amount_currency,open_amount,open_amount_currency,payment_state,render_state,delivery_state');

create table tenant.rt_invoice_line (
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
  invoice_id uuid,
  position numeric,
  product_id uuid,
  description text,
  quantity numeric,
  unit text,
  unit_price bigint,
  unit_price_currency text,
  discount_percent numeric,
  tax_code text,
  supply text default 'services',
  net_amount bigint,
  net_amount_currency text,
  net_base bigint,
  net_base_currency text,
  tax_category text,
  tax_rate numeric(7,4),
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_invoice_line_version_min check (version >= 1),
  constraint rt_invoice_line_extra_object check (jsonb_typeof(extra) = 'object'),
  -- UN/ECE codes: piece, hour, day, month, kilogram, metre, litre, kilowatt hour.
  constraint rt_invoice_line_unit_check
    check (unit in ('C62', 'HUR', 'DAY', 'MON', 'KGM', 'MTR', 'LTR', 'KWH')),
  constraint rt_invoice_line_supply_check check (supply in ('goods', 'services')),
  constraint rt_invoice_line_unit_price_pair
    check ((unit_price is null) = (unit_price_currency is null)),
  constraint rt_invoice_line_net_amount_pair
    check ((net_amount is null) = (net_amount_currency is null)),
  constraint rt_invoice_line_net_base_pair check ((net_base is null) = (net_base_currency is null))
);
create index rt_invoice_line_type_idx on tenant.rt_invoice_line (tenant_id, type_id, id) where deleted_at is null;
create index rt_invoice_line_owner_idx on tenant.rt_invoice_line (tenant_id, type_id, owner_id) where deleted_at is null;
create index rt_invoice_line_parent_idx on tenant.rt_invoice_line (tenant_id, invoice_id)
  where deleted_at is null;
select tenant_fn.protect('tenant.rt_invoice_line');
revoke delete on tenant.rt_invoice_line from erp_client, erp_admin;
-- Parent table, parent column, system columns.
create trigger rt_invoice_line_guard before insert or update or delete on tenant.rt_invoice_line
  for each row execute function tenant_fn.document_line_guard('rt_invoice', 'invoice_id',
    'net_amount,net_amount_currency,net_base,net_base_currency,tax_category,tax_rate');

-- One row per tax category and rate of an invoice, written by the system alone: every column of its
-- own is a system column, `invoice_id` too.
create table tenant.rt_invoice_tax (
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
  invoice_id uuid,
  tax_code text,
  category text,
  rate numeric(7,4),
  taxable bigint,
  taxable_currency text,
  tax bigint,
  tax_currency text,
  taxable_base bigint,
  taxable_base_currency text,
  tax_base bigint,
  tax_base_currency text,
  exemption_code text,
  exemption_text text,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_invoice_tax_version_min check (version >= 1),
  constraint rt_invoice_tax_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_invoice_tax_taxable_pair check ((taxable is null) = (taxable_currency is null)),
  constraint rt_invoice_tax_tax_pair check ((tax is null) = (tax_currency is null)),
  constraint rt_invoice_tax_taxable_base_pair
    check ((taxable_base is null) = (taxable_base_currency is null)),
  constraint rt_invoice_tax_tax_base_pair check ((tax_base is null) = (tax_base_currency is null))
);
create index rt_invoice_tax_type_idx on tenant.rt_invoice_tax (tenant_id, type_id, id) where deleted_at is null;
create index rt_invoice_tax_owner_idx on tenant.rt_invoice_tax (tenant_id, type_id, owner_id) where deleted_at is null;
create index rt_invoice_tax_parent_idx on tenant.rt_invoice_tax (tenant_id, invoice_id)
  where deleted_at is null;
select tenant_fn.protect('tenant.rt_invoice_tax');
revoke delete on tenant.rt_invoice_tax from erp_client, erp_admin;
create trigger rt_invoice_tax_guard before insert or update or delete on tenant.rt_invoice_tax
  for each row execute function tenant_fn.document_line_guard('rt_invoice', 'invoice_id',
    'invoice_id,tax_code,category,rate,taxable,taxable_currency,tax,tax_currency,taxable_base,taxable_base_currency,tax_base,tax_base_currency,exemption_code,exemption_text');
