-- Tenant mail (docs/design/part-09.md §3.3, track T09C): the tenant's mail settings, the sender
-- addresses on its verified domains, one row per message the app asked the provider to send,
-- and the addresses that no longer receive mail. Existing tenants get empty tables; nothing is
-- converted. `email_messages.recipient` is personal data: part 12 blanks it by `recipient_hash`
-- (design 10.3), so both columns stay. The default grants of 0001 apply (both roles, all verbs).

-- One row per tenant, created on the first write.
create table tenant.email_settings (
  tenant_id uuid not null,
  reply_to text,
  alert_email text,
  last_daily_on date,
  version int not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id),
  constraint email_settings_reply_to_len check (reply_to is null or char_length(reply_to) <= 254),
  constraint email_settings_alert_email_len
    check (alert_email is null or char_length(alert_email) <= 254)
);
select tenant_fn.protect('tenant.email_settings');

create table tenant.email_senders (
  tenant_id uuid not null,
  id uuid not null,
  local_part text not null,
  domain text not null,
  display_name text not null,
  reply_to text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (tenant_id, id),
  constraint email_senders_local_part_check
    check (local_part ~ '^[a-z0-9]([a-z0-9._+-]{0,62}[a-z0-9])?$'),
  constraint email_senders_display_name_len check (char_length(display_name) between 1 and 80)
);
create unique index email_senders_address_idx on tenant.email_senders
  (tenant_id, local_part, domain);
create unique index email_senders_default_idx on tenant.email_senders (tenant_id)
  where is_default;
select tenant_fn.protect('tenant.email_senders');

create table tenant.email_messages (
  tenant_id uuid not null,
  id uuid not null,
  idempotency_key text not null,
  kind text not null,
  audience text not null,
  ref_kind text,
  ref_id text,
  recipient text not null,
  recipient_hash text not null,
  sender text,
  via text,
  status text not null,
  status_at timestamptz not null default now(),
  provider_id text,
  error_code text,
  attachments smallint not null default 0,
  bytes int not null default 0,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint email_messages_idempotency_key_len check (char_length(idempotency_key) <= 200),
  constraint email_messages_kind_check check (kind ~ '^[a-z][a-z0-9_.]{0,39}$'),
  constraint email_messages_audience_check check (audience in ('member', 'external')),
  constraint email_messages_ref_kind_len check (char_length(ref_kind) <= 40),
  constraint email_messages_ref_id_len check (char_length(ref_id) <= 100),
  constraint email_messages_via_check check (via in ('own', 'fallback')),
  constraint email_messages_status_check check (status in
    ('sent', 'delayed', 'delivered', 'bounced', 'complained', 'failed', 'held', 'suppressed',
     'limited', 'paused', 'invalid'))
);
create unique index email_messages_key_idx on tenant.email_messages (tenant_id, idempotency_key);
create index email_messages_list_idx on tenant.email_messages (tenant_id, created_at desc, id);
create index email_messages_external_day_idx on tenant.email_messages (tenant_id, created_at)
  where audience = 'external'
    and status in ('sent', 'delayed', 'delivered', 'bounced', 'complained');
create index email_messages_recipient_idx on tenant.email_messages (tenant_id, recipient_hash);
select tenant_fn.protect('tenant.email_messages');

create table tenant.email_suppressions (
  tenant_id uuid not null,
  address_hash text not null,
  reason text not null,
  message_id uuid,
  created_at timestamptz not null default now(),
  primary key (tenant_id, address_hash),
  constraint email_suppressions_reason_check check (reason in ('bounce', 'complaint', 'manual'))
);
select tenant_fn.protect('tenant.email_suppressions');
