-- The ledger accounts each tax code of a country pack is booked on (part 18, design 3.2 and L4):
-- output and input tax, both sides of self-assessed tax, and the revenue account of sales under the
-- code (null: chosen by category). The accounts are checked in code, not tied to other tables.
create table tenant.ledger_tax_accounts (
  tenant_id uuid not null,
  pack_id text not null,
  tax_code text not null,
  output_account_id uuid,
  input_account_id uuid,
  reverse_output_account_id uuid,
  reverse_input_account_id uuid,
  sales_account_id uuid,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id, pack_id, tax_code),
  constraint ledger_tax_accounts_pack_id_check check (pack_id ~ '^[a-z]{2}$'),
  constraint ledger_tax_accounts_tax_code_check check (tax_code ~ '^[A-Z0-9_]{1,12}$')
);
select tenant_fn.protect('tenant.ledger_tax_accounts');
