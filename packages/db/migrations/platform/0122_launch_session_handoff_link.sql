-- Harden pass of the client role's function surface (T01AS23, docs/THREAT_MODEL.md row CF-6): a
-- session that names a hand-off or a staff member must belong to that hand-off.
--
-- Before. `platform_api.auth_session_insert` took `support_staff_id` and `handoff_id` from its
-- row as they came. SQL run as erp_client could create a support session (the staff marker every
-- change of it is audited with) for any user, naming any staff id, or link a session to any
-- hand-off, without a hand-off ever being redeemed.
--
-- Now, for a row that names either column:
-- - `support_staff_id` without `handoff_id`: AUTH_HANDOFF_REQUIRED;
-- - `handoff_id`: the hand-off exists, was redeemed (`used_at`) less than two minutes ago, is for
--   the row's user and tenant, names the same staff member (none for a `self` hand-off), and no
--   session holds it yet; otherwise AUTH_HANDOFF_MISMATCH. The hand-off row is locked, so two
--   inserts for one hand-off cannot both pass.
-- The redeem route (packages/server/src/routes/handoff.ts) redeems the hand-off and creates the
-- session at once, for exactly that user, tenant and staff member, so no allowed route changes. A
-- session that names neither column is stored as before: a plain session for a known user stays
-- possible (the residual risk of tenancy.md §1.3, threat-model row CF-5).
--
-- The rules of 0100 and 0120 stay: security definer, `set search_path = pg_catalog, auth,
-- pg_temp`, owned by erp_migrator, granted to erp_client and erp_admin (create or replace keeps
-- the grants), the same writable columns, the row back as jsonb.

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
    perform 1 from platform.handoffs h
     where h.id = v_row.handoff_id
       and h.used_at is not null
       and h.used_at > now() - interval '2 minutes'
       and h.user_id = v_row.user_id
       and h.tenant_id = v_row.tenant_id
       and h.staff_id is not distinct from v_row.support_staff_id
       for update of h;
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
