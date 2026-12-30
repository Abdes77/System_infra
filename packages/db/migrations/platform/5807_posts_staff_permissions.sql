-- The staff permission `posts.read` (track TPO1, docs/design/part-58.md section 10) for the seeded row
-- `support` of `staff.roles` (`STAFF_ROLES.support`; docs/HOWTO.md, "Add a staff permission"),
-- written like `3310_record_type_moves_staff_permissions.sql`: the name is only added, never removed;
-- a row that holds it already is left alone, so running the file twice changes nothing; a changed row
-- gets a new version, so a role form opened before the change cannot save over it. No role of staff's
-- own is changed. `owner` holds this name and `posts.manage` by definition, without a row.

update staff.roles
   set permissions = array(select distinct unnest(permissions || '{posts.read}')),
       version = version + 1,
       updated_at = now()
 where key = 'support'
   and not (permissions @> '{posts.read}');
