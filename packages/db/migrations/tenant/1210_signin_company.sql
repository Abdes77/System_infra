-- Sign-in by company (track T12E, docs/design/part-12.md 3.2, step T12ES03): the storage of the
-- tenant's own single sign-on (OpenID Connect and SAML) and of its directory feed (SCIM). Only
-- tables here; the code that reads and writes them comes in T12ES05 onward. Every key starts with
-- `tenant_id`, every table is protected, there are no foreign keys between tenant tables (ids are
-- checked in code), times are `timestamptz`. The default grants of 0001 apply (both app roles, all
-- four verbs). Existing tenants get empty tables; nothing is converted.

-- A domain the company claims for its people, proven by a token in its DNS (`verified_at` set).
create table tenant.sso_domains (
  tenant_id uuid not null,
  domain text not null,
  token text not null,
  verified_at timestamptz,
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (tenant_id, domain)
);
select tenant_fn.protect('tenant.sso_domains');

-- One identity provider connection. `oidc_client_secret` is a sealed box (jsonb) of the secret
-- box of the connectors (`packages/server/src/connectors/secret-box.ts`), as
-- `integration_connections.secret_box` is, not the raw bytes of design 3.2: part 8's helper
-- exists and its output is a JSON box. SAML certificates are public; no private key is stored.
create table tenant.sso_connections (
  tenant_id uuid not null,
  id uuid not null,
  protocol text not null,
  name text not null,
  status text not null default 'draft',
  oidc_issuer text,
  oidc_client_id text,
  oidc_client_secret jsonb,
  saml_entity_id text,
  saml_sso_url text,
  saml_certificates text[],
  claim_map jsonb not null default '{}',
  jit boolean not null default true,
  default_role_ids uuid[] not null default '{}',
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint sso_connections_protocol_check check (protocol in ('oidc', 'saml')),
  constraint sso_connections_status_check check (status in ('draft', 'active', 'disabled'))
);
select tenant_fn.protect('tenant.sso_connections');

-- The link between a person of the tenant and a subject of a connection.
create table tenant.sso_identities (
  tenant_id uuid not null,
  connection_id uuid not null,
  subject text not null,
  user_id uuid not null,
  email text not null,
  linked_at timestamptz not null default now(),
  last_sign_in_at timestamptz,
  primary key (tenant_id, connection_id, subject)
);
create index sso_identities_user_idx on tenant.sso_identities (tenant_id, user_id);
select tenant_fn.protect('tenant.sso_identities');

-- A one-time code that proves the owner of an existing account before a subject is linked to it.
create table tenant.sso_link_codes (
  tenant_id uuid not null,
  id uuid not null,
  connection_id uuid not null,
  subject text not null,
  user_id uuid not null,
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  primary key (tenant_id, id)
);
select tenant_fn.protect('tenant.sso_link_codes');

-- Assertion ids already seen (replay protection), kept until `expires_at`.
create table tenant.sso_replay (
  tenant_id uuid not null,
  assertion_id text not null,
  expires_at timestamptz not null,
  primary key (tenant_id, assertion_id)
);
select tenant_fn.protect('tenant.sso_replay');

-- A bearer token of the directory feed: only its hash is stored.
create table tenant.scim_tokens (
  tenant_id uuid not null,
  id uuid not null,
  name text not null,
  token_hash text not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  last_used_at timestamptz,
  revoked_at timestamptz,
  primary key (tenant_id, id)
);
create unique index scim_tokens_hash_key on tenant.scim_tokens (tenant_id, token_hash);
select tenant_fn.protect('tenant.scim_tokens');

-- The tenant's own copy of a person the directory feeds. `deleted_at` is not in design 3.2: a
-- SCIM delete leaves a tombstone row (T12ES12a), so that a restore or a replayed call cannot
-- silently bring a deleted person back.
create table tenant.directory_users (
  tenant_id uuid not null,
  id uuid not null,
  user_id uuid not null,
  external_id text,
  user_name text not null,
  active boolean not null default true,
  given_name text,
  family_name text,
  display_name text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (tenant_id, id)
);
create unique index directory_users_user_key on tenant.directory_users (tenant_id, user_id);
create index directory_users_user_name_idx on tenant.directory_users (tenant_id, user_name);
select tenant_fn.protect('tenant.directory_users');

create table tenant.directory_groups (
  tenant_id uuid not null,
  id uuid not null,
  external_id text,
  display_name text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id)
);
select tenant_fn.protect('tenant.directory_groups');

create table tenant.directory_group_members (
  tenant_id uuid not null,
  group_id uuid not null,
  directory_user_id uuid not null,
  primary key (tenant_id, group_id, directory_user_id)
);
select tenant_fn.protect('tenant.directory_group_members');

-- What a directory group gives its members: a role, an org unit or a user group of the tenant.
create table tenant.directory_group_map (
  tenant_id uuid not null,
  group_id uuid not null,
  target_kind text not null,
  target_id uuid not null,
  primary key (tenant_id, group_id, target_kind, target_id),
  constraint directory_group_map_target_kind_check
    check (target_kind in ('role', 'org_unit', 'user_group'))
);
select tenant_fn.protect('tenant.directory_group_map');

-- The sign-in policy gains the company requirement: when set, the members of a verified domain
-- sign in through the company (`sso_required`), except the break-glass person.
alter table tenant.signin_policy
  add column sso_required boolean not null default false,
  add column break_glass_user_id uuid;
