-- F11, every sign-in method (docs/design/part-05.md section 3.1, step T05S02): the data of the
-- sign-in methods, added; nothing reads it yet.
--
-- - `auth.session`: how the person proved who they are (`methods`), when (`authenticated_at`) and
--   the session's own limits (`remember`, `idle_seconds`, `absolute_expires_at`), and `pending`
--   (the only value is `second-factor`). All nullable; a null reads as: `methods` `{email-code}`,
--   `authenticated_at` the row's `created_at`, `remember` true, `idle_seconds` 2592000 (30 days),
--   `absolute_expires_at` set at the session's first touch (`signin_session_touch`, 0501),
--   `pending` none. So every session from before this migration keeps working as it did.
-- - `auth."user".two_factor_enabled`: the two-factor plugin's flag.
-- - `auth.two_factor`, `auth.passkey`: authenticator secrets and backup codes, and passkeys, of
--   the client instance's people; `staff.passkey`: the passkeys of staff (the staff instance has
--   its `two_factor` table since 0006).
-- - `platform.handoffs`: the sign-in a self hand-off carries (`methods`, `authenticated_at`,
--   `remember`), written by `signin_handoff_create` (0501); null on the rows of `handoff_create`.
--
-- Column names are the library's field names in snake case (tenancy §1.3). No grant to
-- erp_client on anything: it reaches `auth` only through the keyed functions of 0501.
-- erp_admin gets its table privileges through the default privileges of 0001.

alter table auth.session
  add column methods text[],
  add column authenticated_at timestamptz,
  add column remember boolean,
  add column idle_seconds integer,
  add column absolute_expires_at timestamptz,
  add column pending text;

alter table auth."user" add column two_factor_enabled boolean default false;

create table auth.two_factor (
  id uuid primary key,
  user_id uuid not null references auth."user" (id) on delete cascade,
  secret text not null,
  backup_codes text not null,
  verified boolean not null default true,
  failed_verification_count integer not null default 0,
  locked_until timestamptz,
  constraint two_factor_user_id_key unique (user_id)
);

create table auth.passkey (
  id uuid primary key,
  user_id uuid not null references auth."user" (id) on delete cascade,
  name text,
  public_key text not null,
  credential_id text not null,
  counter bigint not null,
  device_type text not null,
  backed_up boolean not null,
  transports text,
  aaguid text,
  created_at timestamptz not null default now(),
  constraint passkey_credential_id_key unique (credential_id)
);
create index passkey_user_id_idx on auth.passkey (user_id);

create table staff.passkey (
  id uuid primary key,
  user_id uuid not null references staff."user" (id) on delete cascade,
  name text,
  public_key text not null,
  credential_id text not null,
  counter bigint not null,
  device_type text not null,
  backed_up boolean not null,
  transports text,
  aaguid text,
  created_at timestamptz not null default now(),
  constraint passkey_credential_id_key unique (credential_id)
);
create index passkey_user_id_idx on staff.passkey (user_id);

alter table platform.handoffs
  add column methods text[],
  add column authenticated_at timestamptz,
  add column remember boolean;
