-- The delivery journal of track TINT (docs/design/part-37.md section 3, autobuild/SPEC.md Q37.75):
-- one row per push a sync rule plans for a record (`integrations.plan`), worked by
-- `integrations.deliver`. The idempotency key (`<event id>:<rule id>`) makes a repeated plan
-- write nothing; `external_id` is the vendor's id of the pushed object, kept for later updates of
-- the same record. No record value is stored here, only the hash of the last payload sent.
create table tenant.integration_events (
  tenant_id uuid not null,
  id uuid not null,
  rule_id uuid not null,
  record_id uuid not null,
  type_id uuid not null,
  event text not null,
  idempotency_key text not null,
  state text not null default 'pending',
  attempts int not null default 0,
  external_id text,
  created boolean,
  payload_hash text,
  error_code text,
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  first_attempt_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint integration_events_event_check check (event in ('created', 'updated', 'test')),
  constraint integration_events_state_check
    check (state in ('pending', 'sent', 'skipped', 'failed')),
  constraint integration_events_attempts_min check (attempts >= 0),
  constraint integration_events_key_length check (char_length(idempotency_key) <= 200),
  constraint integration_events_external_id_length check (char_length(external_id) <= 200),
  constraint integration_events_error_code_length check (char_length(error_code) <= 100),
  constraint integration_events_payload_hash_length check (char_length(payload_hash) <= 64)
);
create unique index integration_events_key_idx on tenant.integration_events
  (tenant_id, rule_id, idempotency_key);
create index integration_events_record_idx on tenant.integration_events
  (tenant_id, rule_id, record_id, created_at desc);
create index integration_events_due_idx on tenant.integration_events (tenant_id, next_attempt_at)
  where state = 'pending';
create index integration_events_recent_idx on tenant.integration_events (tenant_id, created_at desc);
select tenant_fn.protect('tenant.integration_events');
