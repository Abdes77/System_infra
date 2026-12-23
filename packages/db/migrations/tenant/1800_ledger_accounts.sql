-- The chart of accounts (part 18, design 3.1, "Country packs re-cut" L3): a typed record table
-- (docs/contracts/records.md §1), the ten system columns first and `extra` last. An account belongs
-- to one country pack (`pack_id`, a system column) and its number is used once per pack while it
-- is not deleted. An account is soft-deleted, never deleted: the app roles hold no DELETE.
-- Each rule is one named check, so the store can name the field a refusal is about; a kind or a
-- report line that is no known value breaks its own check only, never the pair rule as well.
create table tenant.rt_ledger_account (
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
  number text not null,
  name text not null,
  kind text not null,
  report_line text not null,
  sru_code text not null default '',
  tax_code text,
  active boolean not null default true,
  note text,
  pack_id text not null,
  extra jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint rt_ledger_account_version_min check (version >= 1),
  constraint rt_ledger_account_extra_object check (jsonb_typeof(extra) = 'object'),
  constraint rt_ledger_account_number_check check (number ~ '^[0-9A-Za-z][0-9A-Za-z.\-]{0,19}$'),
  constraint rt_ledger_account_kind_check
    check (kind in ('asset', 'liability', 'equity', 'income', 'expense')),
  constraint rt_ledger_account_report_line_check
    check (report_line ~ '^(bs|pl)\.[a-z_]+(\.[a-z_]+)?$'),
  constraint rt_ledger_account_kind_report_line check (
    not (report_line like 'bs.%' and kind in ('income', 'expense'))
    and not (report_line like 'pl.%' and kind in ('asset', 'liability', 'equity'))
  ),
  constraint rt_ledger_account_sru_code_check check (sru_code ~ '^[0-9]{0,4}$'),
  constraint rt_ledger_account_pack_id_check check (pack_id ~ '^[a-z]{2}(-[a-z0-9]{1,8})?$')
);
create index rt_ledger_account_type_idx on tenant.rt_ledger_account (tenant_id, type_id, id) where deleted_at is null;
create index rt_ledger_account_owner_idx on tenant.rt_ledger_account (tenant_id, type_id, owner_id) where deleted_at is null;
create unique index rt_ledger_account_number_key on tenant.rt_ledger_account (tenant_id, pack_id, number) where deleted_at is null;
select tenant_fn.protect('tenant.rt_ledger_account');
revoke delete on tenant.rt_ledger_account from erp_client, erp_admin;
