-- Staff access is visible (docs/design/part-01.md 2.10 and 3.1, item 1.13, docs/REQUIREMENTS.md
-- section 9, B5). A `support` hand-off keeps the display name of the staff member who made it, so
-- the tenant host can write the row of `tenant.staff_access` before it opens the support session.
-- The name is the only staff detail the tenant gets: never the staff member's email address, never
-- the reason (that stays in `platform.staff_audit`). The frozen `platform_api.handoff_redeem` is
-- not touched; the name is read by its own function.

-- Null for the hand-offs that exist and for every `self` one.
alter table platform.handoffs add column staff_name text;

-- The staff member of a `support` hand-off: one row (staff id and name) for a hand-off of kind
-- `support`, none for a `self` one or an unknown id. The name may be null (a hand-off made before
-- this migration); the caller then refuses the sign-in. It changes nothing. `pg_temp` comes last in
-- the search_path, so no temporary object of the caller can shadow a name (see 0120).
create function platform_api.handoff_staff(p_handoff_id uuid)
returns table (staff_id uuid, staff_name text)
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select h.staff_id, h.staff_name
    from platform.handoffs h
   where h.id = p_handoff_id and h.kind = 'support'
$fn$;

-- erp_admin holds EXECUTE through the default privileges of 0001; both roles are named here.
grant execute on function platform_api.handoff_staff(uuid) to erp_client, erp_admin;
