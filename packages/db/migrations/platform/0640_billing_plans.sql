-- Plans, stage rules and trial offers as data (docs/design/part-06.md 2.14, 2.15 and 3.3, track
-- T06B, requirement Q6.29). Additive: nothing is dropped or renamed and no tenant changes stage.
-- The stage functions (0003, 0090, 0126) read `grace_days` and `shut_days` with
-- `coalesce(..., 14)` and `coalesce(..., 30)`, so a tenant whose column becomes null here keeps
-- exactly the dates it had. New tables get no grant for `erp_client`; the default privileges of
-- 0001 give `erp_admin` its verbs. No function is added in this file.

-- The rules a plan or a tenant follows: day counts, reminder days, features that stay on in
-- read-only (`readonly_features` null = all of them).
create table platform.billing_policy (
  key text primary key,
  name text not null,
  grace_days int not null default 14,
  shut_days int not null default 30,
  trial_readonly_days int not null default 30,
  reminder_days int[] not null default '{0,3,7,12}',
  trial_reminder_days int[] not null default '{7,1}',
  readonly_features text[],
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint billing_policy_key_check check (key ~ '^[a-z][a-z0-9_-]{0,39}$'),
  constraint billing_policy_grace_days_check check (grace_days between 0 and 365),
  constraint billing_policy_shut_days_check check (shut_days >= grace_days and shut_days <= 730),
  constraint billing_policy_trial_readonly_days_check check (trial_readonly_days between 0 and 365)
);

insert into platform.billing_policy (key, name) values ('default', 'Default');

alter table platform.plans
  add column status text not null default 'active',
  add column public boolean not null default false,
  add column sort int not null default 0,
  add column description jsonb not null default '{}',
  add column seat_min int not null default 1,
  add column seat_max int,
  add column billing_policy text references platform.billing_policy (key),
  add constraint plans_status_check check (status in ('active', 'retired'));

update platform.plans set public = true where key = 'standard';

-- Trial offers: a campaign code, the plan's own offer, or an offer for one address.
create table platform.trial_offers (
  id uuid primary key,
  scope text not null,
  code text unique,
  plan_key text not null references platform.plans (key),
  email text,
  days int not null,
  card_required boolean not null,
  features_off text[] not null default '{domains.custom}',
  limits jsonb not null default '{"email.external":0,"ai.tokens_month":200000,"storage.bytes":1073741824,"rate.key":60}',
  max_uses int,
  uses int not null default 0,
  valid_until timestamptz,
  status text not null default 'active',
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint trial_offers_scope_check check (scope in ('campaign', 'plan', 'prospect')),
  constraint trial_offers_code_check check (code ~ '^[a-z0-9-]{4,40}$'),
  constraint trial_offers_days_check check (days between 1 and 90),
  constraint trial_offers_status_check check (status in ('active', 'ended')),
  constraint trial_offers_campaign_code_check check ((scope = 'campaign') = (code is not null)),
  constraint trial_offers_prospect_email_check check ((scope = 'prospect') = (email is not null))
);
create unique index trial_offers_plan_active_key
  on platform.trial_offers (plan_key) where scope = 'plan' and status = 'active';

-- One row per trial started, kept after the tenant is gone: it is the rule "one card-less trial
-- per address ever", so `tenant_id` has no foreign key.
create table platform.trial_uses (
  id uuid primary key,
  offer_id uuid not null references platform.trial_offers (id),
  email_hash text not null,
  ip_hash text,
  card_required boolean not null,
  tenant_id uuid,
  created_at timestamptz not null default now()
);
create index trial_uses_email_hash_idx on platform.trial_uses (email_hash);
create index trial_uses_ip_hash_idx on platform.trial_uses (ip_hash, created_at);

alter table platform.signups
  add column trial_offer_id uuid references platform.trial_offers (id);
alter table platform.signups drop constraint signups_status_check;
alter table platform.signups
  add constraint signups_status_check
  check (status in ('started', 'paid', 'provisioned', 'trial'));

-- The two day columns of the overrides now mean "use the policy" when null. A value equal to the
-- old default becomes null.
alter table platform.tenant_overrides
  add column billing_policy text references platform.billing_policy (key),
  add column override_reason text,
  add column override_by uuid,
  add column override_at timestamptz;
alter table platform.tenant_overrides
  alter column grace_days drop not null,
  alter column grace_days drop default,
  alter column shut_days drop not null,
  alter column shut_days drop default;
update platform.tenant_overrides set grace_days = null where grace_days = 14;
update platform.tenant_overrides set shut_days = null where shut_days = 30;
