-- The ledger settings of a legal entity (part 18, design 3.1): the chart installed from its country
-- pack (`se-bas`; empty while none is), the account of each role (`accounts`: role key to account
-- id) and whether and from which day documents post by themselves. The entity and the accounts
-- are checked in code, not tied to their tables.
create table tenant.ledger_settings (
  tenant_id uuid not null,
  legal_entity_id uuid not null,
  chart text not null default '',
  accounts jsonb not null default '{}',
  auto_post boolean not null default true,
  autopost_from date,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id, legal_entity_id),
  constraint ledger_settings_chart_check check (chart ~ '^[a-z0-9_-]{0,20}$'),
  constraint ledger_settings_accounts_check check (jsonb_typeof(accounts) = 'object')
);
select tenant_fn.protect('tenant.ledger_settings');
