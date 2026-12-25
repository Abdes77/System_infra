-- The redeem's re-check of the staff member (track T12G, step T12GS01; requirements Q12.73, Q12.77,
-- Q12.78, Q12.87). A `support` hand-off is spent by `handoff_redeem` before the tenant host opens
-- the session, so a staff member who was disabled, or whose role lost `support.signin`, after the
-- hand-off was made must still be refused there. This function answers that one bit: true only
-- when the hand-off exists, is of kind `support`, and its staff member is not banned and holds
-- `support.signin` now. The rule is that of `editorRights` in
-- packages/server-admin/src/auth/managers.ts: `owner` holds every name whatever its row says; any
-- other role holds the names its `staff.roles` row lists; `ban_expires` is not looked at. False
-- for anything else (an unknown id, a `self` hand-off, a staff member who is gone, a role that is
-- gone), never null, never an error, never another detail. It changes nothing. It has no tenant
-- argument (the spec's signature): the redeem has checked the hand-off's tenant before it asks.
-- `pg_temp` comes last in the search_path, and every table and type carries its schema
-- (docs/HOWTO.md, "How to add a definer function").
create function platform_api.handoff_staff_allowed(p_handoff_id pg_catalog.uuid)
returns pg_catalog.bool
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select coalesce((
    select true
      from platform.handoffs h
      join staff."user" u on u.id = h.staff_id
      left join staff.roles r on r.key = u.role_key
     where h.id = p_handoff_id
       and h.kind = 'support'
       and u.banned is not true
       and (u.role_key = 'owner'
            or coalesce('support.signin'::pg_catalog.text = any (r.permissions), false))
     limit 1
  ), false)
$fn$;

revoke all on function platform_api.handoff_staff_allowed(pg_catalog.uuid) from public;
grant execute on function platform_api.handoff_staff_allowed(pg_catalog.uuid) to erp_client, erp_admin;
