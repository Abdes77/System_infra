-- What automatic posting did with each source (part 18, design 3.2): one row per source, posted,
-- failed or skipped. What happened to a document is never forgotten: the app roles hold no DELETE.
-- Entries, documents and legal entities are checked in code, not tied to other tables.
create table tenant.ledger_postings (
  tenant_id uuid not null,
  id uuid not null,
  source text not null,
  source_id uuid not null,
  document_id uuid,
  legal_entity_id uuid,
  source_date date,
  state text not null,
  entry_id uuid,
  receivable_base bigint not null default 0,
  issue text not null default '',
  detail jsonb not null default '{}',
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id, id),
  constraint ledger_postings_source_key unique (tenant_id, source, source_id),
  constraint ledger_postings_source_check check (source ~ '^[a-z][a-z_]{0,29}$'),
  constraint ledger_postings_state_check check (state in ('posted', 'failed', 'skipped')),
  constraint ledger_postings_detail_check check (jsonb_typeof(detail) = 'object'),
  constraint ledger_postings_entry_check check ((state = 'posted') = (entry_id is not null))
);
create index ledger_postings_document_idx on tenant.ledger_postings (tenant_id, document_id)
  where document_id is not null;
create index ledger_postings_state_idx on tenant.ledger_postings (tenant_id, state, updated_at, id)
  where state <> 'posted';
select tenant_fn.protect('tenant.ledger_postings');
revoke delete on tenant.ledger_postings from erp_client, erp_admin;
