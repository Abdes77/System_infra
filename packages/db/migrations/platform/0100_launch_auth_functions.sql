-- F-01, part 1a (docs/design/part-01.md sections 2.1 and 3.1): the keyed functions the sign-in
-- library will reach the tables `user`, `session`, `account` and `verification` of schema `auth`
-- through, instead of table grants. Each function reads or changes only the rows of one key
-- value (a user id, an email, a session token, an identifier), runs with its owner's rights
-- (erp_migrator, the role that runs this file) under a fixed search_path, and is granted by
-- name to erp_client and erp_admin. Nothing here builds SQL from its input.
--
-- The rules every function keeps:
-- - Rows come back as `setof jsonb` (`to_jsonb(row)`), so the client role needs nothing in `auth`.
-- - A null, empty (`''`) or wildcard (`'%'`) key, or an empty array of keys, matches no row.
-- - An array of more than 200 keys raises `AUTH_TOO_MANY_KEYS`.
-- - A list takes `p_limit, p_offset`, is ordered by `(created_at, id)` and returns at most 200
--   rows per call (a larger or null `p_limit` reads as 200).
-- - An insert takes the row as `jsonb`; an update takes a patch as `jsonb`. A key outside the
--   table's columns (insert) or the writable list (update) raises `AUTH_COLUMN_NOT_WRITABLE`,
--   with the column as the detail. A column the patch does not name keeps its value.
-- An error is `raise exception '<CODE>'`: SQLSTATE P0001, the code as the whole message.

-- The address a session was issued on (`<name>.<APP_DOMAIN>` or a custom domain); null for the
-- sessions that exist. Set by the server on a new session; never writable through an update.
alter table auth.session add column host text;

-- user -----------------------------------------------------------------------------------------

create function platform_api.auth_user_get(p_ids uuid[])
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth
as $fn$
begin
  if cardinality(p_ids) > 200 then
    raise exception 'AUTH_TOO_MANY_KEYS';
  end if;
  return query
    select to_jsonb(u) from auth."user" u
     where u.id = any (p_ids)
     order by u.created_at, u.id;
end
$fn$;

create function platform_api.auth_user_by_email(p_email text)
returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth
as $fn$
  select to_jsonb(u) from auth."user" u
   where u.email = p_email and p_email not in ('', '%')
$fn$;

create function platform_api.auth_user_insert(p_row jsonb)
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth
as $fn$
declare
  v_column text;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'name', 'email', 'email_verified', 'image', 'created_at',
                         'updated_at', 'stripe_customer_id'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    insert into auth."user" as u
      (id, name, email, email_verified, image, created_at, updated_at, stripe_customer_id)
    select r.id, r.name, r.email, coalesce(r.email_verified, false), r.image,
           coalesce(r.created_at, now()), coalesce(r.updated_at, now()), r.stripe_customer_id
      from jsonb_populate_record(null::auth."user", p_row) r
    returning to_jsonb(u);
end
$fn$;

create function platform_api.auth_user_update(p_id uuid, p_patch jsonb)
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth
as $fn$
declare
  v_column text;
begin
  select k into v_column from jsonb_object_keys(p_patch) k
   where k <> all (array['name', 'image', 'email_verified', 'updated_at'])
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
      updated_at = case when p_patch ? 'updated_at' then r.updated_at else u.updated_at end
      from jsonb_populate_record(null::auth."user", p_patch) r
     where u.id = p_id
    returning to_jsonb(u);
end
$fn$;

-- session --------------------------------------------------------------------------------------
-- There is no lookup of sessions by user: a session is reached only by its token.

create function platform_api.auth_session_by_token(p_token text)
returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth
as $fn$
  select to_jsonb(s) from auth.session s
   where s.token = p_token and p_token not in ('', '%')
$fn$;

create function platform_api.auth_session_insert(p_row jsonb)
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth
as $fn$
declare
  v_column text;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'expires_at', 'token', 'created_at', 'updated_at', 'ip_address',
                         'user_agent', 'user_id', 'active_organization_id', 'tenant_id',
                         'support_staff_id', 'handoff_id', 'host'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    insert into auth.session as s
      (id, expires_at, token, created_at, updated_at, ip_address, user_agent, user_id,
       active_organization_id, tenant_id, support_staff_id, handoff_id, host)
    select r.id, r.expires_at, r.token, coalesce(r.created_at, now()), r.updated_at,
           r.ip_address, r.user_agent, r.user_id, r.active_organization_id, r.tenant_id,
           r.support_staff_id, r.handoff_id, r.host
      from jsonb_populate_record(null::auth.session, p_row) r
    returning to_jsonb(s);
end
$fn$;

-- A support session (`support_staff_id` set) keeps the expiry it was created with, or an earlier
-- one: the library's session refresh cannot extend it.
create function platform_api.auth_session_update(p_token text, p_patch jsonb)
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth
as $fn$
declare
  v_column text;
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
                        when s.support_staff_id is null then r.expires_at
                        else least(s.expires_at, r.expires_at) end,
      updated_at = case when p_patch ? 'updated_at' then r.updated_at else s.updated_at end,
      active_organization_id = case when p_patch ? 'active_organization_id'
                                    then r.active_organization_id
                                    else s.active_organization_id end
      from jsonb_populate_record(null::auth.session, p_patch) r
     where s.token = p_token and p_token not in ('', '%')
    returning to_jsonb(s);
end
$fn$;

create function platform_api.auth_session_delete(p_token text)
returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth
as $fn$
  delete from auth.session s
   where s.token = p_token and p_token not in ('', '%')
  returning to_jsonb(s)
$fn$;

-- account (read only) --------------------------------------------------------------------------

create function platform_api.auth_account_by_user(p_user_id uuid, p_limit int, p_offset int)
returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth
as $fn$
  select to_jsonb(a) from auth.account a
   where a.user_id = p_user_id
   order by a.created_at, a.id
   limit least(greatest(coalesce(p_limit, 200), 0), 200)
  offset greatest(coalesce(p_offset, 0), 0)
$fn$;

-- verification ---------------------------------------------------------------------------------

create function platform_api.auth_verification_by_identifier(
  p_identifier text, p_limit int, p_offset int
) returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth
as $fn$
  select to_jsonb(v) from auth.verification v
   where v.identifier = p_identifier and p_identifier not in ('', '%')
   order by v.created_at, v.id
   limit least(greatest(coalesce(p_limit, 200), 0), 200)
  offset greatest(coalesce(p_offset, 0), 0)
$fn$;

create function platform_api.auth_verification_get(p_id uuid)
returns setof jsonb
language sql
security definer
set search_path = pg_catalog, auth
as $fn$
  select to_jsonb(v) from auth.verification v where v.id = p_id
$fn$;

create function platform_api.auth_verification_insert(p_row jsonb)
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth
as $fn$
declare
  v_column text;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'identifier', 'value', 'expires_at', 'created_at', 'updated_at'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    insert into auth.verification as v (id, identifier, value, expires_at, created_at, updated_at)
    select r.id, r.identifier, r.value, r.expires_at, coalesce(r.created_at, now()),
           coalesce(r.updated_at, now())
      from jsonb_populate_record(null::auth.verification, p_row) r
    returning to_jsonb(v);
end
$fn$;

create function platform_api.auth_verification_update(p_id uuid, p_patch jsonb)
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth
as $fn$
declare
  v_column text;
begin
  select k into v_column from jsonb_object_keys(p_patch) k
   where k <> all (array['value', 'expires_at', 'updated_at'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  return query
    update auth.verification as v set
      value = case when p_patch ? 'value' then r.value else v.value end,
      expires_at = case when p_patch ? 'expires_at' then r.expires_at else v.expires_at end,
      updated_at = case when p_patch ? 'updated_at' then r.updated_at else v.updated_at end
      from jsonb_populate_record(null::auth.verification, p_patch) r
     where v.id = p_id
    returning to_jsonb(v);
end
$fn$;

-- Returns the deleted rows, so "use this code once" stays one statement.
create function platform_api.auth_verification_delete(p_ids uuid[])
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth
as $fn$
begin
  if cardinality(p_ids) > 200 then
    raise exception 'AUTH_TOO_MANY_KEYS';
  end if;
  return query
    delete from auth.verification v
     where v.id = any (p_ids)
    returning to_jsonb(v);
end
$fn$;

-- The expired rows of one identifier; a null identifier deletes every expired row (the library's
-- clean-up). Returns the number of rows deleted.
create function platform_api.auth_verification_delete_expired(p_identifier text)
returns integer
language sql
security definer
set search_path = pg_catalog, auth
as $fn$
  with gone as (
    delete from auth.verification v
     where v.expires_at < now()
       and (p_identifier is null
            or (p_identifier not in ('', '%') and v.identifier = p_identifier))
    returning 1
  )
  select count(*)::int from gone
$fn$;

-- One request of `p_key` counted in a window of `p_window_seconds` (finding F-03): the statement
-- of `countRequest` (packages/server/src/auth/rate-limit.ts) for schema `auth`. The row's
-- identifier is `rate-limit:<key>` and its id is `keyUuid(identifier)` of
-- packages/server/src/auth/adapter.ts: the first 16 bytes of the SHA-256 of the identifier (UTF-8)
-- with the version nibble 8 and the variant bits 10. Returns the count of the current window and
-- its end; nothing for a null, empty or wildcard key or a window under one second.
create function platform_api.auth_counter_hit(p_key text, p_window_seconds int)
returns table (count integer, expires_at timestamptz)
language sql
security definer
set search_path = pg_catalog, auth
as $fn$
  with hashed as (
    select 'rate-limit:' || p_key as identifier,
           substring(sha256(convert_to('rate-limit:' || p_key, 'UTF8')) from 1 for 16) as b
     where p_key not in ('', '%') and p_window_seconds >= 1
  ), keyed as (
    select h.identifier,
           encode(set_byte(set_byte(h.b, 6, (get_byte(h.b, 6) & 15) | 128),
                           8, (get_byte(h.b, 8) & 63) | 128), 'hex')::uuid as id
      from hashed h
  )
  insert into auth.verification as v (id, identifier, value, expires_at)
  select k.id, k.identifier, '1', now() + make_interval(secs => p_window_seconds) from keyed k
  on conflict (id) do update
    set value = case when v.expires_at <= now() then '1' else (v.value::int + 1)::text end,
        expires_at = case when v.expires_at <= now() then excluded.expires_at
                          else v.expires_at end,
        updated_at = now()
  returning v.value::int, v.expires_at
$fn$;

-- Executable by erp_client and erp_admin only (erp_admin also holds it through the default
-- privileges of 0001; PUBLIC never, as 0001 already arranges).
revoke execute on function
  platform_api.auth_user_get(uuid[]),
  platform_api.auth_user_by_email(text),
  platform_api.auth_user_insert(jsonb),
  platform_api.auth_user_update(uuid, jsonb),
  platform_api.auth_session_by_token(text),
  platform_api.auth_session_insert(jsonb),
  platform_api.auth_session_update(text, jsonb),
  platform_api.auth_session_delete(text),
  platform_api.auth_account_by_user(uuid, int, int),
  platform_api.auth_verification_by_identifier(text, int, int),
  platform_api.auth_verification_get(uuid),
  platform_api.auth_verification_insert(jsonb),
  platform_api.auth_verification_update(uuid, jsonb),
  platform_api.auth_verification_delete(uuid[]),
  platform_api.auth_verification_delete_expired(text),
  platform_api.auth_counter_hit(text, int)
from public;

grant execute on function
  platform_api.auth_user_get(uuid[]),
  platform_api.auth_user_by_email(text),
  platform_api.auth_user_insert(jsonb),
  platform_api.auth_user_update(uuid, jsonb),
  platform_api.auth_session_by_token(text),
  platform_api.auth_session_insert(jsonb),
  platform_api.auth_session_update(text, jsonb),
  platform_api.auth_session_delete(text),
  platform_api.auth_account_by_user(uuid, int, int),
  platform_api.auth_verification_by_identifier(text, int, int),
  platform_api.auth_verification_get(uuid),
  platform_api.auth_verification_insert(jsonb),
  platform_api.auth_verification_update(uuid, jsonb),
  platform_api.auth_verification_delete(uuid[]),
  platform_api.auth_verification_delete_expired(text),
  platform_api.auth_counter_hit(text, int)
to erp_client, erp_admin;
