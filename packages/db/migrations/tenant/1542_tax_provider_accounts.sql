-- The tax provider's account of each legal entity (part 15, design R5): one row per entity, with
-- the account's public id, never a key. The entity is checked in code, not tied to its table.
create table tenant.tax_provider_accounts (
  tenant_id uuid not null,
  legal_entity_id uuid not null,
  provider text not null,
  account_ref text not null,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id, legal_entity_id),
  constraint tax_provider_accounts_provider_check check (provider in ('stripe_tax')),
  constraint tax_provider_accounts_account_ref_check check (account_ref ~ '^acct_[A-Za-z0-9]{8,64}$'),
  constraint tax_provider_accounts_version_check check (version >= 1)
);
select tenant_fn.protect('tenant.tax_provider_accounts');
