-- The staff permissions that tracks T11C (`credits.read`, `credits.manage`) and T02A (`jobs.read`,
-- `jobs.manage`) added to `STAFF_PERMISSIONS` while staff roles became rows (track T12A, merge of
-- `main`). `pnpm seed:platform` no longer changes a row that exists, so the seeded roles get the
-- names here (docs/HOWTO.md, "Add a staff permission"): `support` gets `credits.read` and
-- `jobs.read` (`STAFF_ROLES.support`); `owner` gets all four, which only keeps its informative row
-- whole, since the gate gives `owner` every name. Names are only added, never removed, and a row
-- that already holds them is left alone, so the file gives the same result when run twice. A
-- changed row gets a new version, so a role form opened before the change cannot save over it.

update staff.roles
   set permissions = array(
         select distinct unnest(permissions || '{credits.read,credits.manage,jobs.read,jobs.manage}')
       ),
       version = version + 1,
       updated_at = now()
 where key = 'owner'
   and not (permissions @> '{credits.read,credits.manage,jobs.read,jobs.manage}');

update staff.roles
   set permissions = array(select distinct unnest(permissions || '{credits.read,jobs.read}')),
       version = version + 1,
       updated_at = now()
 where key = 'support'
   and not (permissions @> '{credits.read,jobs.read}');
