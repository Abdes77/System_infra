-- Meeting scheduling (track TSCH, docs/DECISIONS.md "TSCH (plan, review round 1)"): the tenant's
-- Calendly link, one row. `connection_id` is the integration connection the calls go through;
-- `route_key` is the random key of the webhook URL (32 bytes, base64url, 43 characters) claimed
-- in `platform.schedule_hook_routes`; `subscription_uri` is Calendly's webhook subscription;
-- `signing_box` is the webhook signing key sealed with the secret box. A tenant restore keeps
-- this row (restore kind `keep`): it never rewinds the live route and key.
create table tenant.schedule_calendly (
  tenant_id uuid not null,
  connection_id uuid not null,
  route_key text not null,
  subscription_uri text,
  signing_box jsonb not null,
  synced_at timestamptz,
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id),
  constraint schedule_calendly_route_key_check check (route_key ~ '^[A-Za-z0-9_-]{43}$'),
  constraint schedule_calendly_subscription_uri_len check (char_length(subscription_uri) <= 500),
  constraint schedule_calendly_error_code_len check (char_length(error_code) <= 64)
);
select tenant_fn.protect('tenant.schedule_calendly');
