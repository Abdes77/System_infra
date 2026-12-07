-- The tables of the client sign-in instance in schema `auth` (docs/contracts/tenancy.md §1.3,
-- docs/research/sign-in-library.md, client instance). Columns are the library's field names in
-- snake case; every id is a uuid from newId(). The billing step adds `subscription` and the
-- Stripe columns. erp_admin holds its verbs through the default privileges of 0001; erp_client
-- gets exactly the verbs of §1.3, table by table.

create table auth."user" (
  id uuid primary key,
  name text not null,
  email text not null unique,
  email_verified boolean not null default false,
  image text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- tenant_id: the tenant the session was issued for (§6.1), null on app.<domain>.
create table auth.session (
  id uuid primary key,
  expires_at timestamptz not null,
  token text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null,
  ip_address text,
  user_agent text,
  user_id uuid not null references auth."user" (id) on delete cascade,
  active_organization_id uuid,
  tenant_id uuid,
  support_staff_id uuid,
  handoff_id uuid
);
create index session_user_id_idx on auth.session (user_id);

create table auth.account (
  id uuid primary key,
  account_id text not null,
  provider_id text not null,
  user_id uuid not null references auth."user" (id) on delete cascade,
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
create index account_user_id_idx on auth.account (user_id);

-- Sign-in codes: `value` holds the hash of the code (storeOTP: 'hashed').
create table auth.verification (
  id uuid primary key,
  identifier text not null,
  value text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index verification_identifier_idx on auth.verification (identifier);

-- The id of an organization is the id of its tenant; only provisioning creates one.
create table auth.organization (
  id uuid primary key,
  name text not null,
  slug text not null unique,
  logo text,
  created_at timestamptz not null,
  metadata text
);

create table auth.member (
  id uuid primary key,
  organization_id uuid not null references auth.organization (id),
  user_id uuid not null references auth."user" (id),
  role text not null default 'member',
  created_at timestamptz not null,
  constraint member_organization_user_key unique (organization_id, user_id)
);
create index member_user_id_idx on auth.member (user_id);

create table auth.invitation (
  id uuid primary key,
  organization_id uuid not null references auth.organization (id),
  email text not null,
  role text,
  status text not null default 'pending',
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  inviter_id uuid not null references auth."user" (id)
);
create index invitation_organization_id_idx on auth.invitation (organization_id);
create index invitation_email_idx on auth.invitation (email);

grant select, insert, update on auth."user" to erp_client;
grant select, insert, update, delete on auth.session to erp_client;
grant select on auth.account to erp_client;
grant select, insert, update, delete on auth.verification to erp_client;
grant select, insert, update on auth.organization to erp_client;
grant select, insert, update, delete on auth.member to erp_client;
grant select, insert, update on auth.invitation to erp_client;
