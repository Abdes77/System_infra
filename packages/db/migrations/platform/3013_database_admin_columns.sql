-- What the staff's role may write in `platform.databases` (security review of track TS6B, finding
-- F5; step TS6BS14). The default privileges of 0001 gave erp_admin every column: SQL run as that role
-- could mark a database for a removal, or name another project of the host for it
-- (`provider_ref`), and the next `pnpm db:create --remove` believes both. It keeps the columns the
-- staff server and its tick write, and those whose own triggers hold them for every role: the id
-- and the region (3111, 3114, 3115) and a row that is not in service (3012). The reference, the host
-- and the kind are the migrator's (`pnpm db:create`, `pnpm db:databases`). 3113 took `delete`.
--
-- A right on one column is enough for the row locks of `databases.update` and of the placement
-- triggers (3002).
revoke insert, update on platform.databases from erp_admin;
grant insert (id, region, state, accepts_new) on platform.databases to erp_admin;
grant update (id, region, accepts_new, state, max_tenants, max_bytes, note, size_bytes, size_measured_at,
              touched_at, updated_at)
  on platform.databases to erp_admin;
