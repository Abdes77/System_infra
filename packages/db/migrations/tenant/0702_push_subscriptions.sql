-- Web push subscriptions of a tenant's users (part 7): one row per browser endpoint.
-- Only the endpoint is kept; the browser's encryption keys are not stored, because a push
-- without a body does not use them.
create table tenant.push_subscriptions (
  tenant_id uuid not null,
  id uuid not null,
  user_id uuid not null,
  endpoint text not null,
  endpoint_hash text not null,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  failures integer not null default 0,
  user_agent text,
  primary key (tenant_id, id),
  constraint push_subscriptions_endpoint_len check (char_length(endpoint) <= 2000),
  constraint push_subscriptions_user_agent_len check (char_length(user_agent) <= 300)
);
create unique index push_subscriptions_endpoint_key
  on tenant.push_subscriptions (tenant_id, endpoint_hash);
create index push_subscriptions_user_idx on tenant.push_subscriptions (tenant_id, user_id);
select tenant_fn.protect('tenant.push_subscriptions');
