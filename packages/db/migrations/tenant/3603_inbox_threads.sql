-- Unified inbox (track TINB, docs/design/part-36.md 4.1): the operational state of each
-- conversation record (`conversation_id` is the record's id, `type_id` its record type). One
-- open conversation per identity and channel when the channel has no thread ids of its own (plan
-- review of 10 December 2026), so two parallel ingests cannot open two; an email thread is keyed
-- by its own external thread id instead.
create table tenant.inbox_threads (
  tenant_id uuid not null,
  conversation_id uuid not null,
  type_id uuid not null,
  channel_id uuid not null,
  identity_id uuid not null,
  external_thread_id text,
  state text not null default 'open',
  message_seq int not null default 0,
  last_inbound_at timestamptz,
  last_outbound_at timestamptz,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, conversation_id),
  constraint inbox_threads_state_check check (state in ('open', 'closed'))
);
create unique index inbox_threads_external_idx on tenant.inbox_threads
  (tenant_id, channel_id, external_thread_id) where external_thread_id is not null;
create unique index inbox_threads_open_idx on tenant.inbox_threads
  (tenant_id, channel_id, identity_id) where state = 'open' and external_thread_id is null;
create index inbox_threads_identity_idx on tenant.inbox_threads
  (tenant_id, identity_id, state, last_message_at desc);
select tenant_fn.protect('tenant.inbox_threads');
