-- F11, every sign-in method (docs/design/part-05.md section 3.2, step T05S02): the keyed functions
-- the sign-in library reaches the new tables through, the replaced session and user functions, and
-- this part's own functions. Nothing calls them yet.
--
-- Every function keeps the rules of 0100, 0107, 0108 and 0126 (tenancy §1.3, docs/HOWTO.md "How to
-- add a definer function"): `security definer`, `set search_path = pg_catalog, <schema>, pg_temp`
-- (`auth` for the functions on `auth`, `platform` for the two hand-off functions), owned by
-- erp_migrator (the role that runs this file), every type written with its schema, execute
-- revoked from public and granted by name to erp_client and erp_admin, never overloaded, no
-- dynamic SQL. Each reads or changes only the rows of one key value; a null, empty or wildcard key
-- matches no row; a list returns at most 200 rows, ordered by `(created_at, id)`. An insert takes
-- the row as `jsonb` and refuses a key outside the table's columns, an update a key outside its
-- writable list (`AUTH_COLUMN_NOT_WRITABLE`, the column as the detail).
--
-- The library-access functions are those the routes of docs/research/sign-in-methods.md
-- ("Adapter calls") use. One is not in design 3.2's table: `auth_two_factor_increment`, the
-- library's `incrementOne` on `twoFactor` (an atomic conditional write on one row by `id`: count
-- a failure, lock after n failures, unlock after the lock ran out, replace the backup codes only
-- while they still equal the value read). `auth_two_factor_update` also writes `secret` (the
-- library's "enable again before the first code"). `auth_session_delete_by_user` exists (0108)
-- and serves "end every session of a user".
--
-- What SQL run as erp_client can newly do with these functions (they trust their caller, as
-- every platform_api function does): end the sessions of a user id or tenant id it knows, read
-- the device descriptions (never a token) of a known user id, and insert a passkey, an
-- authenticator or a password hash for a known user id. The last is no new class of risk: the
-- same role can already create a session for a known user id (tenancy §1.3, residual risk;
-- docs/THREAT_MODEL.md row CF-10).

-- passkey --------------------------------------------------------------------------------------
-- Writable: `counter`, `name`. `created_at` is always the time of the insert: the freshness rule
-- of `signin_session_add_passkey` relies on it.

create function platform_api.auth_passkey_get(p_id pg_catalog.uuid)
returns setof pg_catalog.jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(p) from auth.passkey p where p.id = p_id
$fn$;

create function platform_api.auth_passkey_by_user(p_user_id pg_catalog.uuid)
returns setof pg_catalog.jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(p) from auth.passkey p
   where p.user_id = p_user_id
   order by p.created_at, p.id
   limit 200
$fn$;

create function platform_api.auth_passkey_by_credential(p_credential_id pg_catalog.text)
returns setof pg_catalog.jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(p) from auth.passkey p
   where p.credential_id = p_credential_id and p_credential_id not in ('', '%')
$fn$;

create function platform_api.auth_passkey_insert(p_row pg_catalog.jsonb)
returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column pg_catalog.text;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'user_id', 'name', 'public_key', 'credential_id', 'counter',
                         'device_type', 'backed_up', 'transports', 'aaguid', 'created_at'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    insert into auth.passkey as p
      (id, user_id, name, public_key, credential_id, counter, device_type, backed_up,
       transports, aaguid, created_at)
    select r.id, r.user_id, r.name, r.public_key, r.credential_id, r.counter, r.device_type,
           r.backed_up, r.transports, r.aaguid, now()
      from jsonb_populate_record(null::auth.passkey, p_row) r
    returning to_jsonb(p);
end
$fn$;

create function platform_api.auth_passkey_update(p_id pg_catalog.uuid, p_patch pg_catalog.jsonb)
returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column pg_catalog.text;
begin
  select k into v_column from jsonb_object_keys(p_patch) k
   where k <> all (array['counter', 'name'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    update auth.passkey as p set
      counter = case when p_patch ? 'counter' then r.counter else p.counter end,
      name = case when p_patch ? 'name' then r.name else p.name end
      from jsonb_populate_record(null::auth.passkey, p_patch) r
     where p.id = p_id
    returning to_jsonb(p);
end
$fn$;

create function platform_api.auth_passkey_delete(p_id pg_catalog.uuid)
returns setof pg_catalog.jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  delete from auth.passkey p where p.id = p_id
  returning to_jsonb(p)
$fn$;

-- two_factor -----------------------------------------------------------------------------------
-- Writable: `secret`, `backup_codes`, `verified`, `failed_verification_count`, `locked_until`.

create function platform_api.auth_two_factor_by_user(p_user_id pg_catalog.uuid)
returns setof pg_catalog.jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(t) from auth.two_factor t where t.user_id = p_user_id
$fn$;

create function platform_api.auth_two_factor_insert(p_row pg_catalog.jsonb)
returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column pg_catalog.text;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'user_id', 'secret', 'backup_codes', 'verified',
                         'failed_verification_count', 'locked_until'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    insert into auth.two_factor as t
      (id, user_id, secret, backup_codes, verified, failed_verification_count, locked_until)
    select r.id, r.user_id, r.secret, r.backup_codes, coalesce(r.verified, true),
           coalesce(r.failed_verification_count, 0), r.locked_until
      from jsonb_populate_record(null::auth.two_factor, p_row) r
    returning to_jsonb(t);
end
$fn$;

create function platform_api.auth_two_factor_update(p_id pg_catalog.uuid, p_patch pg_catalog.jsonb)
returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column pg_catalog.text;
begin
  select k into v_column from jsonb_object_keys(p_patch) k
   where k <> all (array['secret', 'backup_codes', 'verified', 'failed_verification_count',
                         'locked_until'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    update auth.two_factor as t set
      secret = case when p_patch ? 'secret' then r.secret else t.secret end,
      backup_codes = case when p_patch ? 'backup_codes' then r.backup_codes
                          else t.backup_codes end,
      verified = case when p_patch ? 'verified' then r.verified else t.verified end,
      failed_verification_count = case when p_patch ? 'failed_verification_count'
                                       then r.failed_verification_count
                                       else t.failed_verification_count end,
      locked_until = case when p_patch ? 'locked_until' then r.locked_until
                          else t.locked_until end
      from jsonb_populate_record(null::auth.two_factor, p_patch) r
     where t.id = p_id
    returning to_jsonb(t);
end
$fn$;

-- The library's `incrementOne` on `twoFactor`, in one statement: `p_increment` adds to
-- `failed_verification_count` (its only key), `p_set` sets columns of the writable list, and
-- `p_when` names the further condition the row must meet, from a fixed list:
-- `failed_verification_count_gte` (an integer), `locked_until_lte` (a time) and `backup_codes`
-- (equal to the text given). A key outside these lists raises `AUTH_COLUMN_NOT_WRITABLE`
-- (`p_increment`, `p_set`) or `AUTH_CONDITION_NOT_ALLOWED` (`p_when`). Returns the row after the
-- write, or nothing when no row met the conditions.
create function platform_api.auth_two_factor_increment(
  p_id pg_catalog.uuid,
  p_increment pg_catalog.jsonb,
  p_set pg_catalog.jsonb,
  p_when pg_catalog.jsonb
) returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column pg_catalog.text;
  v_increment pg_catalog.jsonb := coalesce(p_increment, '{}');
  v_set pg_catalog.jsonb := coalesce(p_set, '{}');
  v_when pg_catalog.jsonb := coalesce(p_when, '{}');
  v_by pg_catalog.int4;
begin
  select k into v_column from jsonb_object_keys(v_increment) k
   where k <> all (array['failed_verification_count'])
   limit 1;
  if v_column is null then
    select k into v_column from jsonb_object_keys(v_set) k
     where k <> all (array['secret', 'backup_codes', 'verified', 'failed_verification_count',
                           'locked_until'])
     limit 1;
  end if;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  select k into v_column from jsonb_object_keys(v_when) k
   where k <> all (array['failed_verification_count_gte', 'locked_until_lte', 'backup_codes'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_CONDITION_NOT_ALLOWED' using detail = v_column;
  end if;
  v_by := coalesce((v_increment ->> 'failed_verification_count')::pg_catalog.int4, 0);
  return query
    update auth.two_factor as t set
      secret = case when v_set ? 'secret' then r.secret else t.secret end,
      backup_codes = case when v_set ? 'backup_codes' then r.backup_codes
                          else t.backup_codes end,
      verified = case when v_set ? 'verified' then r.verified else t.verified end,
      failed_verification_count = case when v_set ? 'failed_verification_count'
                                       then r.failed_verification_count
                                       else t.failed_verification_count end + v_by,
      locked_until = case when v_set ? 'locked_until' then r.locked_until
                          else t.locked_until end
      from jsonb_populate_record(null::auth.two_factor, v_set) r
     where t.id = p_id
       and (not v_when ? 'failed_verification_count_gte'
            or t.failed_verification_count
               >= (v_when ->> 'failed_verification_count_gte')::pg_catalog.int4)
       and (not v_when ? 'locked_until_lte'
            or t.locked_until <= (v_when ->> 'locked_until_lte')::pg_catalog.timestamptz)
       and (not v_when ? 'backup_codes' or t.backup_codes = v_when ->> 'backup_codes')
    returning to_jsonb(t);
end
$fn$;

create function platform_api.auth_two_factor_delete_by_user(p_user_id pg_catalog.uuid)
returns setof pg_catalog.jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  delete from auth.two_factor t where t.user_id = p_user_id
  returning to_jsonb(t)
$fn$;

-- account --------------------------------------------------------------------------------------
-- One row per password (`provider_id` `credential`) and per linked Google or Microsoft account.
-- No provider token is ever stored. Writable: `password` (on a `credential` row only),
-- `updated_at`.

create function platform_api.auth_account_by_account_id(p_account_id pg_catalog.text)
returns setof pg_catalog.jsonb
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select to_jsonb(a) from auth.account a
   where a.account_id = p_account_id and p_account_id not in ('', '%')
   order by a.created_at, a.id
   limit 200
$fn$;

-- Accepts only `provider_id` `credential`, `google` or `microsoft` (else
-- `AUTH_PROVIDER_NOT_ALLOWED`); stores null in `access_token`, `refresh_token`, `id_token`,
-- `access_token_expires_at`, `refresh_token_expires_at` and `scope` whatever the row says, and a
-- password only on a `credential` row.
create function platform_api.auth_account_insert(p_row pg_catalog.jsonb)
returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column pg_catalog.text;
  v_row auth.account;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'account_id', 'provider_id', 'user_id', 'access_token',
                         'refresh_token', 'id_token', 'access_token_expires_at',
                         'refresh_token_expires_at', 'scope', 'password', 'created_at',
                         'updated_at'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  v_row := jsonb_populate_record(null::auth.account, p_row);
  if coalesce(v_row.provider_id, '') <> all (array['credential', 'google', 'microsoft']) then
    raise exception 'AUTH_PROVIDER_NOT_ALLOWED' using detail = coalesce(v_row.provider_id, '');
  end if;
  return query
    insert into auth.account as a
      (id, account_id, provider_id, user_id, access_token, refresh_token, id_token,
       access_token_expires_at, refresh_token_expires_at, scope, password, created_at,
       updated_at)
    values
      (v_row.id, v_row.account_id, v_row.provider_id, v_row.user_id, null, null, null, null,
       null, null,
       case when v_row.provider_id = 'credential' then v_row.password end,
       coalesce(v_row.created_at, now()), coalesce(v_row.updated_at, now()))
    returning to_jsonb(a);
end
$fn$;

create function platform_api.auth_account_update(p_id pg_catalog.uuid, p_patch pg_catalog.jsonb)
returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column pg_catalog.text;
begin
  select k into v_column from jsonb_object_keys(p_patch) k
   where k <> all (array['password', 'updated_at'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  if p_patch ? 'password'
     and exists (select 1 from auth.account a where a.id = p_id and a.provider_id <> 'credential')
  then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = 'password';
  end if;
  return query
    update auth.account as a set
      password = case when p_patch ? 'password' then r.password else a.password end,
      updated_at = case when p_patch ? 'updated_at' then r.updated_at else a.updated_at end
      from jsonb_populate_record(null::auth.account, p_patch) r
     where a.id = p_id
    returning to_jsonb(a);
end
$fn$;

-- user, replaced (same signature): the writable list gains `two_factor_enabled` ---------------

create or replace function platform_api.auth_user_update(p_id pg_catalog.uuid, p_patch pg_catalog.jsonb)
returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column pg_catalog.text;
begin
  select k into v_column from jsonb_object_keys(p_patch) k
   where k <> all (array['name', 'image', 'email_verified', 'updated_at', 'two_factor_enabled'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    update auth."user" as u set
      name = case when p_patch ? 'name' then r.name else u.name end,
      image = case when p_patch ? 'image' then r.image else u.image end,
      email_verified = case when p_patch ? 'email_verified' then r.email_verified
                            else u.email_verified end,
      updated_at = case when p_patch ? 'updated_at' then r.updated_at else u.updated_at end,
      two_factor_enabled = case when p_patch ? 'two_factor_enabled' then r.two_factor_enabled
                                else u.two_factor_enabled end
      from jsonb_populate_record(null::auth."user", p_patch) r
     where u.id = p_id
    returning to_jsonb(u);
end
$fn$;

-- session, replaced (same signatures) ----------------------------------------------------------

-- The insert accepts the six new columns. The hand-off rules of 0122 and 0123 are kept word for
-- word: `support_staff_id` needs `handoff_id` (AUTH_HANDOFF_REQUIRED); a `handoff_id` is taken
-- only for a hand-off redeemed less than two minutes ago, of the row's user and tenant, naming the
-- same staff member (none for `self`), that has opened no session yet, and the hand-off records
-- the session it opens (AUTH_HANDOFF_MISMATCH).
create or replace function platform_api.auth_session_insert(p_row pg_catalog.jsonb)
returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column pg_catalog.text;
  v_row auth.session;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'expires_at', 'token', 'created_at', 'updated_at', 'ip_address',
                         'user_agent', 'user_id', 'active_organization_id', 'tenant_id',
                         'support_staff_id', 'handoff_id', 'host', 'methods',
                         'authenticated_at', 'remember', 'idle_seconds', 'absolute_expires_at',
                         'pending'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  v_row := jsonb_populate_record(null::auth.session, p_row);
  if v_row.support_staff_id is not null and v_row.handoff_id is null then
    raise exception 'AUTH_HANDOFF_REQUIRED';
  end if;
  if v_row.handoff_id is not null then
    -- A session without an id is never stored; it must not pass as "no session yet" either.
    if v_row.id is null then
      raise exception 'AUTH_HANDOFF_MISMATCH';
    end if;
    update platform.handoffs h set session_id = v_row.id
     where h.id = v_row.handoff_id
       and h.session_id is null
       and h.used_at is not null
       and h.used_at > now() - '2 minutes'::pg_catalog.interval
       and h.user_id = v_row.user_id
       and h.tenant_id = v_row.tenant_id
       and h.staff_id is not distinct from v_row.support_staff_id;
    if not found then
      raise exception 'AUTH_HANDOFF_MISMATCH';
    end if;
    if exists (select 1 from auth.session s where s.handoff_id = v_row.handoff_id) then
      raise exception 'AUTH_HANDOFF_MISMATCH';
    end if;
  end if;
  return query
    insert into auth.session as s
      (id, expires_at, token, created_at, updated_at, ip_address, user_agent, user_id,
       active_organization_id, tenant_id, support_staff_id, handoff_id, host, methods,
       authenticated_at, remember, idle_seconds, absolute_expires_at, pending)
    values
      (v_row.id, v_row.expires_at, v_row.token, coalesce(v_row.created_at, now()),
       v_row.updated_at, v_row.ip_address, v_row.user_agent, v_row.user_id,
       v_row.active_organization_id, v_row.tenant_id, v_row.support_staff_id, v_row.handoff_id,
       v_row.host, v_row.methods, v_row.authenticated_at, v_row.remember, v_row.idle_seconds,
       v_row.absolute_expires_at, v_row.pending)
    returning to_jsonb(s);
end
$fn$;

-- The update keeps its writable list (`expires_at`, `updated_at`, `active_organization_id`): the
-- six new columns are not writable. A support session keeps the expiry it was created with, or
-- an earlier one. Any other session may lower `expires_at` freely, but a raise is capped at
-- `least(now() + idle_seconds, absolute_expires_at)` (a null read as 30 days and no total limit),
-- and never lowers the expiry the row has. So a row whose new columns are null behaves as before
-- for the library's refresh of 30 days from now.
create or replace function platform_api.auth_session_update(
  p_token pg_catalog.text,
  p_patch pg_catalog.jsonb
) returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column pg_catalog.text;
begin
  select k into v_column from jsonb_object_keys(p_patch) k
   where k <> all (array['expires_at', 'updated_at', 'active_organization_id'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    update auth.session as s set
      expires_at = case when not p_patch ? 'expires_at' then s.expires_at
                        when s.support_staff_id is not null then least(s.expires_at, r.expires_at)
                        when r.expires_at is null or r.expires_at <= s.expires_at
                          then r.expires_at
                        else greatest(s.expires_at,
                                      least(r.expires_at,
                                            now() + make_interval(
                                              secs => coalesce(s.idle_seconds, 2592000)),
                                            coalesce(s.absolute_expires_at,
                                                     'infinity'::pg_catalog.timestamptz)))
                   end,
      updated_at = case when p_patch ? 'updated_at' then r.updated_at else s.updated_at end,
      active_organization_id = case when p_patch ? 'active_organization_id'
                                    then r.active_organization_id
                                    else s.active_organization_id end
      from jsonb_populate_record(null::auth.session, p_patch) r
     where s.token = p_token and p_token not in ('', '%')
    returning to_jsonb(s);
end
$fn$;

-- This part's own functions --------------------------------------------------------------------

-- Design 2.8: the only thing that extends a session. For a session that exists, is not expired
-- and is not a support session: a null `absolute_expires_at` is first set to
-- `greatest(created_at + 90 days, now() + 30 days)` (the first touch of a session from before
-- this part); then, when less than 90 % of its idle limit is left, `expires_at` becomes
-- `least(now() + idle_seconds, absolute_expires_at)` if that is later, and `updated_at` now.
-- Returns the new `expires_at`, or null when it did not move (no such session, a support
-- session, an expired one, more than 90 % left, or the total limit reached).
create function platform_api.signin_session_touch(p_token pg_catalog.text)
returns pg_catalog.timestamptz
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_id pg_catalog.uuid;
  v_created pg_catalog.timestamptz;
  v_expires pg_catalog.timestamptz;
  v_absolute pg_catalog.timestamptz;
  v_idle pg_catalog.int4;
  v_new pg_catalog.timestamptz;
  v_move pg_catalog.bool;
begin
  if p_token is null or p_token in ('', '%') then
    return null;
  end if;
  select s.id, s.created_at, s.expires_at, s.absolute_expires_at,
         coalesce(s.idle_seconds, 2592000)
    into v_id, v_created, v_expires, v_absolute, v_idle
    from auth.session s
   where s.token = p_token and s.support_staff_id is null and s.expires_at > now()
   for update;
  if not found then
    return null;
  end if;
  if v_absolute is null then
    v_absolute := greatest(v_created + '90 days'::pg_catalog.interval,
                           now() + '30 days'::pg_catalog.interval);
    update auth.session s set absolute_expires_at = v_absolute where s.id = v_id;
  end if;
  v_new := least(now() + make_interval(secs => v_idle), v_absolute);
  v_move := v_expires - now() < make_interval(secs => v_idle::pg_catalog.float8 * 0.9)
            and v_new > v_expires;
  if not v_move then
    return null;
  end if;
  update auth.session s set expires_at = v_new, updated_at = now() where s.id = v_id;
  return v_new;
end
$fn$;

-- Adds `passkey` to the methods of the session (a null read as `{email-code}`) when the session's
-- user owns a passkey created in the last 5 minutes. Not for a support session or an expired
-- one. True when it added it.
create function platform_api.signin_session_add_passkey(p_token pg_catalog.text)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
begin
  update auth.session s
     set methods = array_append(coalesce(s.methods, '{email-code}'::pg_catalog.text[]), 'passkey')
   where s.token = p_token and p_token not in ('', '%')
     and s.support_staff_id is null
     and s.expires_at > now()
     and not ('passkey' = any (coalesce(s.methods, '{email-code}'::pg_catalog.text[])))
     and exists (select 1 from auth.passkey p
                  where p.user_id = s.user_id
                    and p.created_at > now() - '5 minutes'::pg_catalog.interval);
  return found;
end
$fn$;

-- The user's unexpired sessions that are not support sessions, never a token; `methods` and
-- `authenticated_at` with the null rules of 0500 applied. At most 200, oldest first.
create function platform_api.signin_sessions_of_user(p_user_id pg_catalog.uuid)
returns table (
  id pg_catalog.uuid,
  tenant_id pg_catalog.uuid,
  host pg_catalog.text,
  user_agent pg_catalog.text,
  created_at pg_catalog.timestamptz,
  authenticated_at pg_catalog.timestamptz,
  updated_at pg_catalog.timestamptz,
  expires_at pg_catalog.timestamptz,
  methods pg_catalog.text[]
)
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select s.id, s.tenant_id, s.host, s.user_agent, s.created_at,
         coalesce(s.authenticated_at, s.created_at), s.updated_at, s.expires_at,
         coalesce(s.methods, '{email-code}'::pg_catalog.text[])
    from auth.session s
   where s.user_id = p_user_id and s.support_staff_id is null and s.expires_at > now()
   order by s.created_at, s.id
   limit 200
$fn$;

-- Deletes that session if it is that user's and not a support session. True when it did.
create function platform_api.signin_session_end_one(
  p_user_id pg_catalog.uuid,
  p_session_id pg_catalog.uuid
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
begin
  delete from auth.session s
   where s.id = p_session_id and s.user_id = p_user_id and s.support_staff_id is null;
  return found;
end
$fn$;

-- Deletes the user's sessions but the one of `p_keep_token` and the support sessions; returns
-- the number deleted.
create function platform_api.signin_sessions_end_others(
  p_user_id pg_catalog.uuid,
  p_keep_token pg_catalog.text
) returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_count pg_catalog.int4;
begin
  delete from auth.session s
   where s.user_id = p_user_id
     and s.support_staff_id is null
     and s.token is distinct from p_keep_token;
  get diagnostics v_count = row_count;
  return v_count;
end
$fn$;

-- The same, only for the sessions whose methods (a null read as `{email-code}`) hold none of
-- `passkey`, `totp`, `backup-code`.
create function platform_api.signin_sessions_end_weak(
  p_user_id pg_catalog.uuid,
  p_keep_token pg_catalog.text
) returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_count pg_catalog.int4;
begin
  delete from auth.session s
   where s.user_id = p_user_id
     and s.support_staff_id is null
     and s.token is distinct from p_keep_token
     and not (coalesce(s.methods, '{email-code}'::pg_catalog.text[])
              && '{passkey,totp,backup-code}'::pg_catalog.text[]);
  get diagnostics v_count = row_count;
  return v_count;
end
$fn$;

-- Deletes the user's sessions of that tenant, support sessions excepted; returns the number.
create function platform_api.signin_sessions_end_in_tenant(
  p_user_id pg_catalog.uuid,
  p_tenant_id pg_catalog.uuid
) returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_count pg_catalog.int4;
begin
  delete from auth.session s
   where s.user_id = p_user_id
     and s.tenant_id = p_tenant_id
     and s.support_staff_id is null;
  get diagnostics v_count = row_count;
  return v_count;
end
$fn$;

-- A tenant's new sign-in policy, applied to the sessions of that tenant that are not support
-- sessions (design 2.5, 2.8). Deleted: a session that no longer satisfies the policy (none of
-- its first factors, `methods` a null read as `{email-code}`, is in `p_methods`; or a second
-- factor is required and its methods hold none of `passkey`, `totp`, `backup-code`), and one
-- already past the new limits (expired, or its sign-in, `authenticated_at` or else `created_at`,
-- older than `p_absolute_seconds`). The session of `p_keep_token` is never deleted. The others
-- get the `least` of the old and the new value: `idle_seconds` (`p_remember_idle_seconds` for a
-- session that chose to stay signed in, a null `remember` read as true, while the policy offers
-- it; else `p_idle_seconds`), `absolute_expires_at` (the sign-in plus `p_absolute_seconds`) and
-- `expires_at` (`least(now() + idle, absolute)`); `remember` becomes false where
-- `p_remember_idle_seconds` is null. A looser policy lengthens nothing. With `p_dry_run` (or a
-- null) nothing changes. Returns the number deleted, or that would be. `SIGNIN_POLICY_INVALID`
-- for a null `p_methods`, or a limit that is null (the remember limit aside) or below 1 second.
create function platform_api.signin_sessions_apply_policy(
  p_tenant_id pg_catalog.uuid,
  p_methods pg_catalog.text[],
  p_second_factor pg_catalog.bool,
  p_idle_seconds pg_catalog.int4,
  p_remember_idle_seconds pg_catalog.int4,
  p_absolute_seconds pg_catalog.int4,
  p_keep_token pg_catalog.text,
  p_dry_run pg_catalog.bool
) returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_count pg_catalog.int4;
  v_second pg_catalog.bool := coalesce(p_second_factor, false);
begin
  if p_methods is null
     or p_idle_seconds is null or p_idle_seconds < 1
     or p_absolute_seconds is null or p_absolute_seconds < 1
     or p_remember_idle_seconds < 1 then
    raise exception 'SIGNIN_POLICY_INVALID';
  end if;
  if p_tenant_id is null then
    return 0;
  end if;
  select count(*)::pg_catalog.int4 into v_count
    from auth.session s
   where s.tenant_id = p_tenant_id
     and s.support_staff_id is null
     and s.token is distinct from p_keep_token
     and (s.expires_at <= now()
          or not exists (select 1 from unnest(coalesce(s.methods,
                                                       '{email-code}'::pg_catalog.text[])) m
                          where m = any (p_methods) and m <> all ('{totp,backup-code}'::pg_catalog.text[]))
          or (v_second and not (coalesce(s.methods, '{email-code}'::pg_catalog.text[])
                                && '{passkey,totp,backup-code}'::pg_catalog.text[]))
          or coalesce(s.authenticated_at, s.created_at)
             + make_interval(secs => p_absolute_seconds) <= now());
  if p_dry_run is not false then
    return v_count;
  end if;
  delete from auth.session s
   where s.tenant_id = p_tenant_id
     and s.support_staff_id is null
     and s.token is distinct from p_keep_token
     and (s.expires_at <= now()
          or not exists (select 1 from unnest(coalesce(s.methods,
                                                       '{email-code}'::pg_catalog.text[])) m
                          where m = any (p_methods) and m <> all ('{totp,backup-code}'::pg_catalog.text[]))
          or (v_second and not (coalesce(s.methods, '{email-code}'::pg_catalog.text[])
                                && '{passkey,totp,backup-code}'::pg_catalog.text[]))
          or coalesce(s.authenticated_at, s.created_at)
             + make_interval(secs => p_absolute_seconds) <= now());
  get diagnostics v_count = row_count;
  update auth.session s set
    idle_seconds = least(coalesce(s.idle_seconds, 2592000), x.idle),
    absolute_expires_at = least(coalesce(s.absolute_expires_at,
                                         'infinity'::pg_catalog.timestamptz), x.absolute),
    expires_at = least(s.expires_at, now() + make_interval(secs => x.idle), x.absolute),
    remember = case when p_remember_idle_seconds is null then false else s.remember end
    from (select s2.id,
                 case when p_remember_idle_seconds is not null and coalesce(s2.remember, true)
                      then p_remember_idle_seconds else p_idle_seconds end as idle,
                 coalesce(s2.authenticated_at, s2.created_at)
                   + make_interval(secs => p_absolute_seconds) as absolute
            from auth.session s2
           where s2.tenant_id = p_tenant_id and s2.support_staff_id is null) x
   where s.id = x.id;
  return v_count;
end
$fn$;

-- As `handoff_create` (kind `self`, 60 seconds, only the SHA-256 of the token stored,
-- `TENANT_NOT_FOUND` for a tenant that is not active), plus the sign-in it carries.
create function platform_api.signin_handoff_create(
  p_user_id pg_catalog.uuid,
  p_tenant_id pg_catalog.uuid,
  p_methods pg_catalog.text[],
  p_authenticated_at pg_catalog.timestamptz,
  p_remember pg_catalog.bool
) returns table (id pg_catalog.uuid, token pg_catalog.text, expires_at pg_catalog.timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
#variable_conflict use_variable
declare
  v_id pg_catalog.uuid := gen_random_uuid();
  -- 64 random hex characters; only their SHA-256 is stored.
  v_token pg_catalog.text := replace(gen_random_uuid()::pg_catalog.text
                                     || gen_random_uuid()::pg_catalog.text, '-', '');
  v_expires pg_catalog.timestamptz := now() + '60 seconds'::pg_catalog.interval;
begin
  perform 1 from platform.tenants t where t.id = p_tenant_id and t.status = 'active';
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  insert into platform.handoffs
    (id, token_hash, kind, user_id, tenant_id, staff_id, expires_at, used_at, methods,
     authenticated_at, remember)
  values
    (v_id, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), 'self', p_user_id, p_tenant_id,
     null, v_expires, null, p_methods, p_authenticated_at, p_remember);
  return query select v_id, v_token, v_expires;
end
$fn$;

-- The sign-in a hand-off carries, read after `handoff_redeem`: one row for a known hand-off (its
-- three values null when `handoff_create` wrote it), none otherwise.
create function platform_api.signin_handoff_proof(p_handoff_id pg_catalog.uuid)
returns table (
  methods pg_catalog.text[],
  authenticated_at pg_catalog.timestamptz,
  remember pg_catalog.bool,
  expires_at pg_catalog.timestamptz
)
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select h.methods, h.authenticated_at, h.remember, h.expires_at
    from platform.handoffs h
   where h.id = p_handoff_id
$fn$;

-- True when the tenant's organization (its id is the tenant id) has an invitation for that
-- address, case ignored, with status `pending` that has not expired.
create function platform_api.signin_invitation_open(
  p_tenant_id pg_catalog.uuid,
  p_email pg_catalog.text
) returns pg_catalog.bool
language sql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
  select exists (
    select 1 from auth.invitation i
     where i.organization_id = p_tenant_id
       and p_email not in ('', '%')
       and lower(i.email) = lower(p_email)
       and i.status = 'pending'
       and i.expires_at > now())
$fn$;

-- Grants: erp_client and erp_admin by name; PUBLIC never. `create or replace` kept the owner and
-- the grants of the three replaced functions; they are repeated by name all the same.
revoke all on function
  platform_api.auth_passkey_get(pg_catalog.uuid),
  platform_api.auth_passkey_by_user(pg_catalog.uuid),
  platform_api.auth_passkey_by_credential(pg_catalog.text),
  platform_api.auth_passkey_insert(pg_catalog.jsonb),
  platform_api.auth_passkey_update(pg_catalog.uuid, pg_catalog.jsonb),
  platform_api.auth_passkey_delete(pg_catalog.uuid),
  platform_api.auth_two_factor_by_user(pg_catalog.uuid),
  platform_api.auth_two_factor_insert(pg_catalog.jsonb),
  platform_api.auth_two_factor_update(pg_catalog.uuid, pg_catalog.jsonb),
  platform_api.auth_two_factor_increment(pg_catalog.uuid, pg_catalog.jsonb, pg_catalog.jsonb,
                                         pg_catalog.jsonb),
  platform_api.auth_two_factor_delete_by_user(pg_catalog.uuid),
  platform_api.auth_account_by_account_id(pg_catalog.text),
  platform_api.auth_account_insert(pg_catalog.jsonb),
  platform_api.auth_account_update(pg_catalog.uuid, pg_catalog.jsonb),
  platform_api.auth_user_update(pg_catalog.uuid, pg_catalog.jsonb),
  platform_api.auth_session_insert(pg_catalog.jsonb),
  platform_api.auth_session_update(pg_catalog.text, pg_catalog.jsonb),
  platform_api.signin_session_touch(pg_catalog.text),
  platform_api.signin_session_add_passkey(pg_catalog.text),
  platform_api.signin_sessions_of_user(pg_catalog.uuid),
  platform_api.signin_session_end_one(pg_catalog.uuid, pg_catalog.uuid),
  platform_api.signin_sessions_end_others(pg_catalog.uuid, pg_catalog.text),
  platform_api.signin_sessions_end_weak(pg_catalog.uuid, pg_catalog.text),
  platform_api.signin_sessions_end_in_tenant(pg_catalog.uuid, pg_catalog.uuid),
  platform_api.signin_sessions_apply_policy(pg_catalog.uuid, pg_catalog.text[], pg_catalog.bool,
                                            pg_catalog.int4, pg_catalog.int4, pg_catalog.int4,
                                            pg_catalog.text, pg_catalog.bool),
  platform_api.signin_handoff_create(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text[],
                                     pg_catalog.timestamptz, pg_catalog.bool),
  platform_api.signin_handoff_proof(pg_catalog.uuid),
  platform_api.signin_invitation_open(pg_catalog.uuid, pg_catalog.text)
from public;

grant execute on function
  platform_api.auth_passkey_get(pg_catalog.uuid),
  platform_api.auth_passkey_by_user(pg_catalog.uuid),
  platform_api.auth_passkey_by_credential(pg_catalog.text),
  platform_api.auth_passkey_insert(pg_catalog.jsonb),
  platform_api.auth_passkey_update(pg_catalog.uuid, pg_catalog.jsonb),
  platform_api.auth_passkey_delete(pg_catalog.uuid),
  platform_api.auth_two_factor_by_user(pg_catalog.uuid),
  platform_api.auth_two_factor_insert(pg_catalog.jsonb),
  platform_api.auth_two_factor_update(pg_catalog.uuid, pg_catalog.jsonb),
  platform_api.auth_two_factor_increment(pg_catalog.uuid, pg_catalog.jsonb, pg_catalog.jsonb,
                                         pg_catalog.jsonb),
  platform_api.auth_two_factor_delete_by_user(pg_catalog.uuid),
  platform_api.auth_account_by_account_id(pg_catalog.text),
  platform_api.auth_account_insert(pg_catalog.jsonb),
  platform_api.auth_account_update(pg_catalog.uuid, pg_catalog.jsonb),
  platform_api.auth_user_update(pg_catalog.uuid, pg_catalog.jsonb),
  platform_api.auth_session_insert(pg_catalog.jsonb),
  platform_api.auth_session_update(pg_catalog.text, pg_catalog.jsonb),
  platform_api.signin_session_touch(pg_catalog.text),
  platform_api.signin_session_add_passkey(pg_catalog.text),
  platform_api.signin_sessions_of_user(pg_catalog.uuid),
  platform_api.signin_session_end_one(pg_catalog.uuid, pg_catalog.uuid),
  platform_api.signin_sessions_end_others(pg_catalog.uuid, pg_catalog.text),
  platform_api.signin_sessions_end_weak(pg_catalog.uuid, pg_catalog.text),
  platform_api.signin_sessions_end_in_tenant(pg_catalog.uuid, pg_catalog.uuid),
  platform_api.signin_sessions_apply_policy(pg_catalog.uuid, pg_catalog.text[], pg_catalog.bool,
                                            pg_catalog.int4, pg_catalog.int4, pg_catalog.int4,
                                            pg_catalog.text, pg_catalog.bool),
  platform_api.signin_handoff_create(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text[],
                                     pg_catalog.timestamptz, pg_catalog.bool),
  platform_api.signin_handoff_proof(pg_catalog.uuid),
  platform_api.signin_invitation_open(pg_catalog.uuid, pg_catalog.text)
to erp_client, erp_admin;
