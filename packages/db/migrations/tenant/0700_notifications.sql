-- Notifications of a tenant (part 7): one row per recipient and event, with the state of its
-- email and push delivery. The subject holds identifiers and counts only, never record data;
-- the reader's text is built from the kind and the subject when the row is read.
create table tenant.notifications (
  tenant_id uuid not null,
  id uuid not null,
  user_id uuid not null,
  kind text not null,
  created_at timestamptz not null default now(),
  actor_user_id uuid,
  type_id uuid,
  record_id uuid,
  subject jsonb not null default '{}',
  text jsonb,
  dedupe_key text,
  read_at timestamptz,
  archived_at timestamptz,
  inbox boolean not null default true,
  email_state text not null default 'none',
  push_state text not null default 'none',
  email_at timestamptz,
  primary key (tenant_id, id),
  constraint notifications_kind_len check (char_length(kind) <= 60),
  constraint notifications_dedupe_len check (char_length(dedupe_key) <= 200),
  constraint notifications_subject_size check (octet_length(subject::text) <= 2000),
  constraint notifications_email_state check (
    email_state in ('none', 'queued', 'sending', 'sent', 'digest', 'skipped', 'failed')
  ),
  constraint notifications_push_state check (
    push_state in ('none', 'queued', 'sent', 'skipped', 'failed')
  )
);
create index notifications_inbox_idx
  on tenant.notifications (tenant_id, user_id, created_at desc, id)
  where archived_at is null and inbox;
create index notifications_unread_idx
  on tenant.notifications (tenant_id, user_id)
  where read_at is null and archived_at is null and inbox;
create unique index notifications_dedupe_idx
  on tenant.notifications (tenant_id, user_id, dedupe_key)
  where dedupe_key is not null;
create index notifications_digest_idx
  on tenant.notifications (tenant_id, user_id)
  where email_state = 'digest';
create index notifications_age_idx on tenant.notifications (tenant_id, created_at);
select tenant_fn.protect('tenant.notifications');
