-- Signing out ends the whole sign-in of that browser (keeper repairs 16, SR-6; docs/design/part-05.md
-- 2.9). Additive: a column each on `auth.session` and `platform.handoffs`, three functions, and
-- `auth_session_insert` replaced with the same signature.
--
-- Before, a session handed off from the platform address did not know where it came from: signing out
-- of the workspace left the platform session, which led back in, and the other workspaces opened from
-- it. Now every session carries `browser_id`, the id of the session its sign-in began with in that
-- browser. A session without a hand-off begins one (its own id); one from a hand-off takes the
-- hand-off's; one the library puts in the place of another keeps that one's. Support sessions have
-- none: they belong to the staff member and end by themselves. A sign-in made where an earlier one of
-- the same person in the same browser still has a session joins that one (`signin_browser_join`; the
-- browser says which in a cookie, and a name that is not the person's joins nothing).
--
-- Whoever adds a session to a sign-in holds its advisory lock shared, whoever ends or joins one holds
-- it alone, each before it looks: so a session is either seen by the sign-out or refused.
--
-- Sessions from before: a platform session gets its own id here, so what is handed off from it from now
-- on is found. A workspace session from before says only which hand-off it came from, and no hand-off
-- recorded its origin: it stays null and ends alone.
--
-- Grants: none for the columns (they fall under their tables': `erp_client` reaches neither); the new
-- functions to `erp_client` and `erp_admin` by name.

alter table auth.session add column browser_id uuid;
alter table platform.handoffs add column browser_id uuid;
update auth.session set browser_id = id where handoff_id is null and support_staff_id is null;

-- As 0501 has it, and: `browser_id` is set here. The row may name one only when a session of the same
-- user holds it (the session it replaces). A hand-off's is taken only while a session of it is left.
create or replace function platform_api.auth_session_insert(p_row pg_catalog.jsonb)
returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column pg_catalog.text;
  v_row auth.session;
  v_browser pg_catalog.uuid;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'expires_at', 'token', 'created_at', 'updated_at', 'ip_address',
                         'user_agent', 'user_id', 'active_organization_id', 'tenant_id',
                         'support_staff_id', 'handoff_id', 'host', 'methods',
                         'authenticated_at', 'remember', 'idle_seconds', 'absolute_expires_at',
                         'pending', 'browser_id'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  v_row := jsonb_populate_record(null::auth.session, p_row);
  if v_row.support_staff_id is not null and v_row.handoff_id is null then
    raise exception 'AUTH_HANDOFF_REQUIRED';
  end if;
  v_browser := v_row.browser_id;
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
       and h.staff_id is not distinct from v_row.support_staff_id
    returning h.browser_id into v_browser;
    if not found then
      raise exception 'AUTH_HANDOFF_MISMATCH';
    end if;
    if exists (select 1 from auth.session s where s.handoff_id = v_row.handoff_id) then
      raise exception 'AUTH_HANDOFF_MISMATCH';
    end if;
  end if;
  if v_row.support_staff_id is not null then
    v_browser := null;
  elsif v_browser is null then
    v_browser := v_row.id;
  else
    perform pg_catalog.pg_advisory_xact_lock_shared(
      pg_catalog.hashtextextended('auth.session:browser:' || v_browser::pg_catalog.text, 0));
    if not exists (select 1 from auth.session s
                    where s.user_id = v_row.user_id and s.browser_id = v_browser
                      and s.support_staff_id is null) then
      raise exception 'AUTH_HANDOFF_MISMATCH';
    end if;
  end if;
  return query
    insert into auth.session as s
      (id, expires_at, token, created_at, updated_at, ip_address, user_agent, user_id,
       active_organization_id, tenant_id, support_staff_id, handoff_id, host, methods,
       authenticated_at, remember, idle_seconds, absolute_expires_at, pending, browser_id)
    values
      (v_row.id, v_row.expires_at, v_row.token, coalesce(v_row.created_at, now()),
       v_row.updated_at, v_row.ip_address, v_row.user_agent, v_row.user_id,
       v_row.active_organization_id, v_row.tenant_id, v_row.support_staff_id, v_row.handoff_id,
       v_row.host, v_row.methods, v_row.authenticated_at, v_row.remember, v_row.idle_seconds,
       v_row.absolute_expires_at, v_row.pending, v_browser)
    returning to_jsonb(s);
end
$fn$;

-- Records which session a `self` hand-off nobody has used yet was made from, by that session's token.
-- False when there is no such session of the hand-off's user any more (signed out meanwhile): the
-- caller then hands nothing out. A session without a hand-off that names no sign-in (made by the old
-- `auth_session_insert` while this migration ran) begins one here.
create function platform_api.signin_handoff_from(
  p_handoff_id pg_catalog.uuid,
  p_token pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_user pg_catalog.uuid;
  v_browser pg_catalog.uuid;
begin
  update auth.session s set browser_id = s.id
   where s.token = p_token and p_token not in ('', '%') and s.browser_id is null
     and s.handoff_id is null and s.support_staff_id is null;
  select s.user_id, s.browser_id into v_user, v_browser
    from auth.session s
   where s.token = p_token and p_token not in ('', '%') and s.support_staff_id is null;
  if v_browser is null then
    return false;
  end if;
  update platform.handoffs h set browser_id = v_browser
   where h.id = p_handoff_id and h.user_id = v_user and h.kind = 'self' and h.used_at is null;
  return found;
end
$fn$;

-- Ends the session of that token and every session of the same sign-in in that browser; the number
-- ended. A support session, and one that names no sign-in, end alone. One transaction: nothing is left
-- that leads back in. The sign-in is read again under its lock, for it may have joined another.
create function platform_api.signin_sign_out(p_token pg_catalog.text)
returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_id pg_catalog.uuid;
  v_user pg_catalog.uuid;
  v_browser pg_catalog.uuid;
  v_locked pg_catalog.uuid;
  v_count pg_catalog.int4;
begin
  loop
    select s.id, s.user_id, s.browser_id into v_id, v_user, v_browser
      from auth.session s
     where s.token = p_token and p_token not in ('', '%');
    if v_id is null then
      return 0;
    end if;
    exit when v_browser is not distinct from v_locked;
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('auth.session:browser:' || v_browser::pg_catalog.text, 0));
    v_locked := v_browser;
  end loop;
  delete from auth.session s
   where s.user_id = v_user and (s.id = v_id or s.browser_id = v_browser);
  get diagnostics v_count = row_count;
  return v_count;
end
$fn$;

-- The session of that token and the others of its sign-in join the sign-in `p_browser`, when the same
-- person still has a session of it. Answers the sign-in the session belongs to then; null for a token
-- of no session or of a support session. `p_browser` comes from the browser and proves nothing: a name
-- of somebody else's sign-in, or of an ended one, changes nothing.
create function platform_api.signin_browser_join(
  p_token pg_catalog.text,
  p_browser pg_catalog.uuid
) returns pg_catalog.uuid
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_user pg_catalog.uuid;
  v_own pg_catalog.uuid;
begin
  select s.user_id, s.browser_id into v_user, v_own
    from auth.session s
   where s.token = p_token and p_token not in ('', '%') and s.support_staff_id is null;
  if v_own is null or p_browser is null or v_own = p_browser
     or not exists (select 1 from auth.session s
                     where s.user_id = v_user and s.browser_id = p_browser
                       and s.support_staff_id is null) then
    return v_own;
  end if;
  -- Both locks, in the order of the ids, so that two joins never wait for each other.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('auth.session:browser:' || least(v_own, p_browser)::pg_catalog.text, 0));
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('auth.session:browser:' || greatest(v_own, p_browser)::pg_catalog.text, 0));
  update auth.session s set browser_id = p_browser
   where s.user_id = v_user and s.browser_id = v_own and s.support_staff_id is null
     and exists (select 1 from auth.session o
                  where o.user_id = v_user and o.browser_id = p_browser
                    and o.support_staff_id is null);
  select s.browser_id into v_own from auth.session s where s.token = p_token;
  return v_own;
end
$fn$;

revoke all on function
  platform_api.auth_session_insert(pg_catalog.jsonb),
  platform_api.signin_handoff_from(pg_catalog.uuid, pg_catalog.text),
  platform_api.signin_sign_out(pg_catalog.text),
  platform_api.signin_browser_join(pg_catalog.text, pg_catalog.uuid)
from public;
grant execute on function
  platform_api.auth_session_insert(pg_catalog.jsonb),
  platform_api.signin_handoff_from(pg_catalog.uuid, pg_catalog.text),
  platform_api.signin_sign_out(pg_catalog.text),
  platform_api.signin_browser_join(pg_catalog.text, pg_catalog.uuid)
to erp_client, erp_admin;
