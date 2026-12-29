-- The staff permission `experiments.read` (track TAB1, docs/design/part-43.md) for the seeded row
-- `support` of `staff.roles` (`STAFF_ROLES.support`; docs/HOWTO.md, "Add a staff permission"),
-- written like `1205_fleet_staff_permissions.sql`: the name is only added, never removed; a row that
-- holds it already is left alone, so running the file twice changes nothing; a changed row gets a
-- new version, so a role form opened before the change cannot save over it. `owner` holds this name,
-- `experiments.manage` and `experiments.limits` by definition, without a row.

update staff.roles
   set permissions = array(select distinct unnest(permissions || '{experiments.read}')),
       version = version + 1,
       updated_at = now()
 where key = 'support'
   and not (permissions @> '{experiments.read}');
