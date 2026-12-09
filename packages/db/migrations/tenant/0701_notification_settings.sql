-- Notification settings of a tenant (part 7): what each user chose per kind, what the tenant
-- chose as the default per kind, and each user's digest hour, time zone and language.
-- A null channel column means "not set": the next level decides.
create table tenant.notification_prefs (
  tenant_id uuid not null,
  user_id uuid not null,
  kind text not null,
  inbox boolean,
  email text,
  push boolean,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id, kind),
  constraint notification_prefs_email check (email in ('off', 'instant', 'digest'))
);
select tenant_fn.protect('tenant.notification_prefs');

create table tenant.notification_defaults (
  tenant_id uuid not null,
  kind text not null,
  inbox boolean,
  email text,
  push boolean,
  locked boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id, kind),
  constraint notification_defaults_email check (email in ('off', 'instant', 'digest'))
);
select tenant_fn.protect('tenant.notification_defaults');

create table tenant.notification_users (
  tenant_id uuid not null,
  user_id uuid not null,
  digest_hour smallint not null default 7,
  time_zone text not null default 'UTC',
  locale text,
  last_digest_on date,
  primary key (tenant_id, user_id),
  constraint notification_users_digest_hour check (digest_hour between 0 and 23)
);
select tenant_fn.protect('tenant.notification_users');
