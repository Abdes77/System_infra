-- The tables of schema `platform` (docs/ARCHITECTURE.md section 3). erp_admin gets the table
-- privileges from the default privileges of 0001; erp_client gets nothing here and reaches
-- these tables only through the functions of schema platform_api (next migration).

create table platform.databases (
  id text primary key,
  region text not null,
  note text
);
insert into platform.databases (id, region, note)
  values ('main', 'eu', 'The default tenant database');

create table platform.features (
  key text primary key,
  description text,
  created_at timestamptz not null default now()
);

create table platform.plans (
  key text primary key,
  name text not null,
  stripe_price_id text unique,
  limits jsonb not null default '{}',
  constraint plans_limits_object check (jsonb_typeof(limits) = 'object')
);

create table platform.plan_features (
  plan_key text not null references platform.plans (key),
  feature_key text not null references platform.features (key),
  primary key (plan_key, feature_key)
);

create table platform.tenants (
  id uuid primary key,
  name text not null,
  subdomain text not null,
  status text not null default 'active',
  region text not null,
  database_id text not null references platform.databases (id),
  plan_key text not null references platform.plans (key),
  branding jsonb not null default '{}',
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  constraint tenants_subdomain_key unique (subdomain),
  constraint tenants_status_check check (status in ('active', 'closed')),
  constraint tenants_subdomain_check check (
    subdomain ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'
    and subdomain not in ('admin', 'app', 'api', 'www', 'staging')
  ),
  constraint tenants_branding_check check (jsonb_typeof(branding) = 'object')
);
create index tenants_status_id_idx on platform.tenants (status, id);

create table platform.tenant_domains (
  hostname text primary key,
  tenant_id uuid not null references platform.tenants (id),
  kind text not null,
  status text not null,
  verified_at timestamptz,
  constraint tenant_domains_hostname_lower check (hostname = lower(hostname)),
  constraint tenant_domains_kind_check check (kind in ('subdomain', 'custom')),
  constraint tenant_domains_status_check check (status in ('active', 'pending'))
);
create index tenant_domains_tenant_idx on platform.tenant_domains (tenant_id);

create table platform.tenant_overrides (
  tenant_id uuid primary key references platform.tenants (id),
  features jsonb not null default '{}',
  limits jsonb not null default '{}',
  grace_days int not null default 14,
  grace_until timestamptz
);

create table platform.tenant_billing (
  tenant_id uuid primary key references platform.tenants (id),
  billing_user_id uuid,
  past_due_since timestamptz,
  updated_at timestamptz not null default now()
);

create table platform.signups (
  id uuid primary key,
  email text not null,
  user_id uuid,
  company_name text not null,
  subdomain text not null,
  plan_key text not null references platform.plans (key),
  seats int not null,
  status text not null default 'started',
  tenant_id uuid references platform.tenants (id),
  created_at timestamptz not null default now(),
  constraint signups_status_check check (status in ('started', 'paid', 'provisioned')),
  constraint signups_seats_check check (seats >= 1)
);
create index signups_subdomain_idx on platform.signups (subdomain);
create index signups_tenant_idx on platform.signups (tenant_id);

create table platform.funnel_events (
  id uuid primary key,
  signup_id uuid not null references platform.signups (id),
  tenant_id uuid,
  event text not null,
  at timestamptz not null default now(),
  constraint funnel_events_event_check
    check (event in ('signup_started', 'payment_completed', 'workspace_first_opened')),
  constraint funnel_events_signup_event_key unique (signup_id, event)
);
create index funnel_events_tenant_idx on platform.funnel_events (tenant_id);

create table platform.handoffs (
  id uuid primary key,
  token_hash text not null unique,
  kind text not null,
  user_id uuid not null,
  tenant_id uuid not null references platform.tenants (id),
  staff_id uuid,
  expires_at timestamptz not null,
  used_at timestamptz,
  constraint handoffs_kind_check check (kind in ('self', 'support'))
);
create index handoffs_tenant_idx on platform.handoffs (tenant_id);

create table platform.usage_daily (
  tenant_id uuid not null references platform.tenants (id),
  day date not null,
  metric text not null,
  value bigint not null default 0,
  primary key (tenant_id, day, metric)
);

create table platform.templates (
  id uuid primary key,
  key text not null unique,
  name text not null
);

create table platform.template_versions (
  template_id uuid not null references platform.templates (id),
  version int not null,
  status text not null default 'draft',
  doc jsonb not null,
  published_at timestamptz,
  published_by uuid,
  primary key (template_id, version),
  constraint template_versions_status_check check (status in ('draft', 'published'))
);

-- A published version never changes and is never deleted; a draft becomes published once.
create function platform.template_versions_guard() returns trigger
language plpgsql
set search_path = pg_catalog, platform
as $fn$
begin
  if old.status = 'published' then
    raise exception 'template version % of % is published and cannot be changed',
      old.version, old.template_id using errcode = 'restrict_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$fn$;
create trigger template_versions_published_guard
  before update or delete on platform.template_versions
  for each row execute function platform.template_versions_guard();

-- Append-only: erp_admin inserts and reads, never updates or deletes (§1.7).
create table platform.staff_audit (
  id uuid primary key,
  at timestamptz not null default now(),
  staff_id uuid,
  action text not null,
  target text,
  detail jsonb
);
revoke all on platform.staff_audit from erp_admin;
grant select, insert on platform.staff_audit to erp_admin;

create table platform.job_cursors (
  name text primary key,
  cursor text,
  updated_at timestamptz not null default now()
);
