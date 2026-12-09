-- Harden pass of the client role's function surface, correction of 0122 (review of T01AS23,
-- docs/THREAT_MODEL.md row CF-6): a hand-off opens one session, ever.
--
-- Before. 0122 took a session that names a hand-off when the hand-off was redeemed less than two
-- minutes ago and no row of `auth.session` named it at that moment. SQL run as erp_client could
-- make that true again: within two minutes of a real support sign-in it read the session's
-- `handoff_id` and `support_staff_id` (`auth_session_by_user`), deleted the session
-- (`auth_session_delete_by_user`) and inserted one of its own for the same hand-off, with its own
-- token and any expiry: a support session naming the staff member, never issued to them. A
-- transaction with an older snapshot (repeatable read) did not see the first session either.
--
-- Now. The hand-off itself records the session it opened (`platform.handoffs.session_id`), in the
-- statement that checks it: an UPDATE that finds the row only while `session_id` is null. A second
-- insert for the hand-off finds no row, whether the first session still exists or not; two inserts
-- at once wait on the row, and the later one is refused (or fails with a serialization error under
-- repeatable read). The insert of the session and the mark are one statement of the caller: if the
-- session is not stored, the mark is not either.
--
-- The other rules of 0122 stay: `support_staff_id` needs `handoff_id` (AUTH_HANDOFF_REQUIRED); the
-- hand-off was redeemed less than two minutes ago, is for the row's user and tenant and names the
-- same staff member, none for a `self` hand-off (AUTH_HANDOFF_MISMATCH). A hand-off redeemed
-- before this migration has no mark, so the look at `auth.session` stays for it.

-- Null until the hand-off opened its session; the id of that session afterwards.
alter table platform.handoffs add column session_id uuid;

create or replace function platform_api.auth_session_insert(p_row jsonb)
returns setof jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $fn$
declare
  v_column text;
  v_row auth.session;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'expires_at', 'token', 'created_at', 'updated_at', 'ip_address',
                         'user_agent', 'user_id', 'active_organization_id', 'tenant_id',
                         'support_staff_id', 'handoff_id', 'host'])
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
       and h.used_at > now() - interval '2 minutes'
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
       active_organization_id, tenant_id, support_staff_id, handoff_id, host)
    values
      (v_row.id, v_row.expires_at, v_row.token, coalesce(v_row.created_at, now()),
       v_row.updated_at, v_row.ip_address, v_row.user_agent, v_row.user_id,
       v_row.active_organization_id, v_row.tenant_id, v_row.support_staff_id, v_row.handoff_id,
       v_row.host)
    returning to_jsonb(s);
end
$fn$;
