-- The staff permission `recordTypeMoves.read` of track TS10S (Q33.20) for the seeded `support` row
-- of `staff.roles` (`STAFF_ROLES`; docs/HOWTO.md, "Add a staff permission", step 2), written like
-- `1205_fleet_staff_permissions.sql`: the name is only added, never removed; a row that already
-- holds it is left alone, so running the file twice changes nothing; a changed row gets a new
-- version, so a role form opened before the change cannot save over it. No custom role is changed.
-- `owner` is not written: it holds every name of `STAFF_PERMISSIONS` by definition, also
-- `recordTypeMoves.manage`, and its row is informative (the same recipe, step 1).

update staff.roles
   set permissions = array(select distinct unnest(permissions || '{recordTypeMoves.read}')),
       version = version + 1,
       updated_at = now()
 where key = 'support'
   and not (permissions @> '{recordTypeMoves.read}');
