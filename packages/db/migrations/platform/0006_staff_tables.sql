-- The tables of the staff sign-in instance in schema `staff` (docs/ARCHITECTURE.md section 3,
-- docs/research/sign-in-library.md, staff instance: user, session, account, verification,
-- two_factor) and `staff.roles`. Columns are the library's field names in snake case; every id is a
-- uuid from newId(). `staff.user.role_key` names the staff role (`staff.roles`); `role` is the
-- library admin plugin's own column and stays unused. erp_admin holds its verbs through the default
-- privileges of 0001; erp_client has no usage on schema staff, so it holds nothing here.

-- A role and the permissions it holds; `pnpm seed:platform` writes `owner` and `support`.
create table staff.roles (
  key text primary key,
  permissions text[] not null default '{}'
);

create table staff."user" (
  id uuid primary key,
  name text not null,
  email text not null unique,
  email_verified boolean not null default false,
  image text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  two_factor_enabled boolean default false,
  role text,
  banned boolean default false,
  ban_reason text,
  ban_expires timestamptz,
  role_key text references staff.roles (key)
);
create index user_role_key_idx on staff."user" (role_key);

create table staff.session (
  id uuid primary key,
  expires_at timestamptz not null,
  token text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null,
  ip_address text,
  user_agent text,
  user_id uuid not null references staff."user" (id) on delete cascade,
  impersonated_by text
);
create index session_user_id_idx on staff.session (user_id);

create table staff.account (
  id uuid primary key,
  account_id text not null,
  provider_id text not null,
  user_id uuid not null references staff."user" (id) on delete cascade,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null
);
create index account_user_id_idx on staff.account (user_id);

-- Sign-in codes: `value` holds the hash of the code.
create table staff.verification (
  id uuid primary key,
  identifier text not null,
  value text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index verification_identifier_idx on staff.verification (identifier);

create table staff.two_factor (
  id uuid primary key,
  secret text not null,
  backup_codes text not null,
  user_id uuid not null references staff."user" (id),
  verified boolean default true,
  failed_verification_count integer default 0,
  locked_until timestamptz
);
create index two_factor_secret_idx on staff.two_factor (secret);
create index two_factor_user_id_idx on staff.two_factor (user_id);
