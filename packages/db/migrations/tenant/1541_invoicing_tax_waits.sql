-- Drafts whose posting waits for the tax provider (part 15, design R5): one row per wait, with the
-- principal that asked, the command and rate given again at the retry, and the hash of the draft as
-- it was then. A wait is ended (`done`, `failed`), never removed: the app roles hold no DELETE.
create table tenant.invoicing_tax_waits (
  tenant_id uuid not null,
  id uuid not null,
  document_id uuid not null,
  legal_entity_id uuid not null,
  command_id uuid not null,
  principal_kind text not null,
  principal_user_id uuid,
  principal_role_id uuid,
  exchange_rate text,
  content_hash text not null,
  state text not null,
  attempts integer not null default 0,
  requested_at timestamptz not null,
  next_attempt_at timestamptz not null,
  last_issue text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint invoicing_tax_waits_principal_kind_check check (principal_kind in ('user', 'role')),
  constraint invoicing_tax_waits_principal_check check (
    (principal_kind = 'user' and principal_user_id is not null and principal_role_id is null)
    or (principal_kind = 'role' and principal_role_id is not null and principal_user_id is null)
  ),
  constraint invoicing_tax_waits_exchange_rate_check
    check (exchange_rate is null or exchange_rate ~ '^[0-9]{1,12}(\.[0-9]{1,12})?$'),
  constraint invoicing_tax_waits_content_hash_check check (content_hash ~ '^[0-9a-f]{64}$'),
  constraint invoicing_tax_waits_state_check check (state in ('waiting', 'done', 'failed')),
  constraint invoicing_tax_waits_attempts_check check (attempts >= 0),
  constraint invoicing_tax_waits_last_issue_length check (char_length(last_issue) <= 100)
);
create unique index invoicing_tax_waits_open_key on tenant.invoicing_tax_waits (tenant_id, document_id)
  where state = 'waiting';
create index invoicing_tax_waits_due_idx on tenant.invoicing_tax_waits (tenant_id, state, next_attempt_at);
select tenant_fn.protect('tenant.invoicing_tax_waits');
revoke delete on tenant.invoicing_tax_waits from erp_client, erp_admin;
