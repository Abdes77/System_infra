-- Billing (docs/ARCHITECTURE.md section 12): the tables of the Stripe plugin of the sign-in
-- library in schema `auth` (docs/research/sign-in-library.md: `subscription` and the
-- `stripeCustomerId` columns of `user` and `organization`), and the once-only record of the
-- payment events the product has processed, with its narrow function.

-- A subscription belongs to an organization (reference_id = organization id = tenant id);
-- `seats` is the quantity of the per-seat price.
create table auth.subscription (
  id uuid primary key,
  plan text not null,
  reference_id uuid not null references auth.organization (id),
  stripe_customer_id text,
  stripe_subscription_id text,
  status text not null default 'incomplete',
  period_start timestamptz,
  period_end timestamptz,
  trial_start timestamptz,
  trial_end timestamptz,
  cancel_at_period_end boolean default false,
  cancel_at timestamptz,
  canceled_at timestamptz,
  ended_at timestamptz,
  seats integer,
  billing_interval text,
  stripe_schedule_id text,
  -- One row per Stripe subscription: webhooks write it with `on conflict`.
  constraint subscription_stripe_subscription_id_key unique (stripe_subscription_id)
);
create index subscription_reference_id_idx on auth.subscription (reference_id);

alter table auth."user" add column stripe_customer_id text;
alter table auth.organization add column stripe_customer_id text;

-- docs/contracts/tenancy.md §1.3: no deletion of a subscription.
grant select, insert, update on auth.subscription to erp_client;

-- One row per Stripe event id the product has processed.
create table platform.billing_events (
  event_id text primary key,
  received_at timestamptz not null default now()
);

-- Inserts the event id; false when it was there already, so a repeated delivery changes nothing.
create function platform_api.billing_event_once(p_event_id text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
begin
  insert into platform.billing_events as b (event_id, received_at)
  values (p_event_id, now())
  on conflict (event_id) do nothing;
  return found;
end
$fn$;

-- erp_admin holds EXECUTE through the default privileges of 0001; erp_client is granted by name.
grant execute on function platform_api.billing_event_once(text) to erp_client, erp_admin;
