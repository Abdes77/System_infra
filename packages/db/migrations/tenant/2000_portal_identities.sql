-- Customer portal (track T20A, docs/design/part-20.md 3.1): the portal's settings (one row per
-- tenant, created on the first write), its users, their one-time sign-in codes and their sessions.
-- Codes and sessions belong to a portal user and go with it (`on delete cascade`). Existing
-- tenants get empty tables; nothing is converted. The default grants of 0001 apply (both roles,
-- all verbs); only the server reads these tables.
create table tenant.portal_settings (
  tenant_id uuid not null,
  enabled boolean not null default false,
  title jsonb,                                  -- LocalizedText, null: the tenant's name
  session_hours integer not null default 12 check (session_hours between 1 and 720),
  remember_days integer default 30 check (remember_days between 1 and 90), -- null: not offered
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id)
);
create table tenant.portal_users (
  tenant_id uuid not null,
  id uuid not null,
  email text not null check (email = lower(email) and length(email) between 3 and 254),
  name text not null check (length(name) between 1 and 100),
  status text not null default 'invited' check (status in ('invited', 'active', 'disabled')),
  record_type_id uuid,
  record_id uuid,
  role_ids uuid[] not null default '{}',
  invited_by uuid,
  invited_at timestamptz not null default now(),
  activated_at timestamptz,
  last_signin_at timestamptz,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  check ((record_type_id is null) = (record_id is null))
);
create unique index portal_users_email_key on tenant.portal_users (tenant_id, email);
create index portal_users_record_idx on tenant.portal_users (tenant_id, record_id)
  where record_id is not null;
create table tenant.portal_codes (
  tenant_id uuid not null,
  id uuid not null,
  portal_user_id uuid not null,
  code_hash text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts integer not null default 0,
  used_at timestamptz,
  primary key (tenant_id, id),
  foreign key (tenant_id, portal_user_id) references tenant.portal_users (tenant_id, id)
    on delete cascade
);
create index portal_codes_user_idx on tenant.portal_codes (tenant_id, portal_user_id, created_at);
create index portal_codes_created_idx on tenant.portal_codes (tenant_id, created_at);
create table tenant.portal_sessions (
  tenant_id uuid not null,
  id uuid not null,
  portal_user_id uuid not null,
  token_hash text not null,
  host text not null,
  remember boolean not null default false,
  user_agent text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (tenant_id, id),
  foreign key (tenant_id, portal_user_id) references tenant.portal_users (tenant_id, id)
    on delete cascade
);
create unique index portal_sessions_token_key on tenant.portal_sessions (tenant_id, token_hash);
create index portal_sessions_user_idx on tenant.portal_sessions (tenant_id, portal_user_id);
select tenant_fn.protect('tenant.portal_settings');
select tenant_fn.protect('tenant.portal_users');
select tenant_fn.protect('tenant.portal_codes');
select tenant_fn.protect('tenant.portal_sessions');
