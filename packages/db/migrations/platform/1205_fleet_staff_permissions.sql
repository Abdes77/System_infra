-- The staff permissions of track T11D (docs/design/part-11.md 4.4): `fleet.read` reads the fleet
-- figures, a tenant's health, the alerts and the isolation checks; `alerts.manage` acknowledges an
-- alert and runs the isolation check now. Both go to the seeded `owner` and `support` rows of
-- `staff.roles` (`STAFF_ROLES`; docs/HOWTO.md, "Add a staff permission"), written like
-- `1201_staff_roles_main_permissions.sql`: names are only added, never removed; a row that already
-- holds them is left alone, so running the file twice changes nothing; a changed row gets a new
-- version, so a role form opened before the change cannot save over it. Numbered after
-- `1200_staff_roles_data.sql`, which creates the two rows and the `version` column on a fresh
-- database (autobuild/steps/T11D-contract.md section 1).

update staff.roles
   set permissions = array(select distinct unnest(permissions || '{fleet.read,alerts.manage}')),
       version = version + 1,
       updated_at = now()
 where key in ('owner', 'support')
   and not (permissions @> '{fleet.read,alerts.manage}');
