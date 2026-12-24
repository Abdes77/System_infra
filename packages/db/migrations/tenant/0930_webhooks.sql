-- Outgoing webhooks (docs/design/part-09.md §3.2): `webhook_endpoints` is one row per address a
-- workspace sends its events to, its signing secrets sealed in `secret_box`;
-- `webhook_deliveries` is one row per event and address, the evidence of the calls made. Both are
-- plain tables: the unique key per endpoint and event cannot be kept on a table cut by time.
create table tenant.webhook_endpoints (
  tenant_id uuid not null,
  id uuid not null,
  name text not null,
  url text not null,
  host text not null,
  events text[] not null,
  type_ids uuid[],
  role_id uuid not null,
  secret_box jsonb not null,
  previous_until timestamptz,
  status text not null default 'active',
  paused_reason text,
  consecutive_failures int not null default 0,
  version int not null default 1,
  url_since timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (tenant_id, id),
  constraint webhook_endpoints_name_length check (char_length(name) between 1 and 100),
  constraint webhook_endpoints_url_check
    check (url ~ '^https://' and char_length(url) <= 2000),
  constraint webhook_endpoints_events_count check (cardinality(events) between 1 and 20),
  constraint webhook_endpoints_status_check check (status in ('active', 'paused', 'disabled')),
  constraint webhook_endpoints_paused_reason_check
    check (paused_reason in ('failing', 'role_gone'))
);
create index webhook_endpoints_active_idx
  on tenant.webhook_endpoints (tenant_id) where status = 'active';
select tenant_fn.protect('tenant.webhook_endpoints');

create table tenant.webhook_deliveries (
  tenant_id uuid not null,
  id uuid not null,
  endpoint_id uuid not null,
  event_id uuid not null,
  topic text not null,
  type_id uuid,
  record_id uuid,
  status text not null default 'queued',
  attempts smallint not null default 0,
  next_at timestamptz,
  outbox_id uuid,
  last_status int,
  last_code text,
  last_ms int,
  payload_bytes int,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  delivered_at timestamptz,
  primary key (tenant_id, id),
  constraint webhook_deliveries_status_check
    check (status in ('queued', 'held', 'delivered', 'failed', 'skipped', 'expired')),
  constraint webhook_deliveries_attempts_check check (attempts <= 7)
);
create unique index webhook_deliveries_once_idx
  on tenant.webhook_deliveries (tenant_id, endpoint_id, event_id);
create index webhook_deliveries_list_idx
  on tenant.webhook_deliveries (tenant_id, endpoint_id, created_at desc, id);
create index webhook_deliveries_age_idx on tenant.webhook_deliveries (tenant_id, created_at);
create index webhook_deliveries_record_idx
  on tenant.webhook_deliveries (tenant_id, endpoint_id, record_id) where delivered_at is not null;
select tenant_fn.protect('tenant.webhook_deliveries');
