-- The events of the provider worked off for a payment (track TWS9, Q45.903): one row per event
-- id, so an event delivered again is not worked off again. No payload. Insert only.
create table tenant.payment_events (
  tenant_id uuid not null,
  event_id text not null,
  payment_id uuid not null,
  type text not null,
  outcome text not null,
  at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (tenant_id, event_id),
  constraint payment_events_event_id_len check (char_length(event_id) between 1 and 255),
  constraint payment_events_type_len check (char_length(type) between 1 and 255),
  constraint payment_events_outcome_check check (outcome in ('changed', 'no_change', 'mismatch')),
  foreign key (tenant_id, payment_id) references tenant.payments (tenant_id, id)
);
create index payment_events_payment_idx on tenant.payment_events (tenant_id, payment_id, at);
select tenant_fn.protect('tenant.payment_events');
revoke update, delete on tenant.payment_events from erp_client, erp_admin;
