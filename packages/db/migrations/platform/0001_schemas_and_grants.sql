-- Schemas of the platform database and the grants of docs/contracts/tenancy.md §1.
-- A function is executable by nobody unless it is granted by name (§1.2).
alter default privileges for role erp_migrator revoke execute on functions from public;

create schema auth;
create schema staff;
create schema platform;
create schema platform_api;

grant usage on schema auth to erp_client, erp_admin;
grant usage on schema platform_api to erp_client, erp_admin;
grant usage on schema staff to erp_admin;
grant usage on schema platform to erp_admin;

-- erp_admin: table privileges on staff, platform and auth, and every platform_api function.
-- erp_client holds exactly the verbs of §1.3 on each auth table and each function, granted by
-- name in the migration that creates the object. A table that must be narrower for erp_admin
-- (staff_audit) revokes in its own migration.
alter default privileges for role erp_migrator in schema auth
  grant select, insert, update, delete on tables to erp_admin;
alter default privileges for role erp_migrator in schema staff
  grant select, insert, update, delete on tables to erp_admin;
alter default privileges for role erp_migrator in schema platform
  grant select, insert, update, delete on tables to erp_admin;
alter default privileges for role erp_migrator in schema platform_api
  grant execute on functions to erp_admin;
