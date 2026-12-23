-- The campaign planner's switch for all tenants (track TADA, autobuild/SPEC.md Q41.1402): one row.
-- `enabled` false stops the planner everywhere without a deployment; `platform_order` is the order
-- in which it fills the advertising platforms, null for the order in the code (so no platform is
-- named here). `set_by` is the staff id of the last change.
create table platform.ads_planner (
  id smallint primary key default 1,
  enabled boolean not null default true,
  platform_order jsonb,
  version int not null default 1,
  set_by uuid,
  constraint ads_planner_one_row check (id = 1),
  constraint ads_planner_platform_order_object check (jsonb_typeof(platform_order) = 'object'),
  constraint ads_planner_platform_order_size check (octet_length(platform_order::text) <= 4096)
);
insert into platform.ads_planner (id) values (1);

-- The client role holds nothing on the table (docs/contracts/tenancy.md §1.5) and reads the two
-- settings only through platform_api.ads_planner_settings(); the staff role keeps the table verbs
-- of 0001's default privileges.
revoke all on platform.ads_planner from public;
revoke all on platform.ads_planner from erp_client;

-- The switch and the order, or no row when the table is empty (the caller then reads "off"). It
-- takes no argument, answers the same to every caller and reveals nothing of any tenant; who
-- changed the row stays out of the answer.
create function platform_api.ads_planner_settings()
returns table (enabled pg_catalog.bool, platform_order pg_catalog.jsonb)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select p.enabled, p.platform_order from platform.ads_planner p where p.id = 1
$fn$;

revoke all on function platform_api.ads_planner_settings() from public;
grant execute on function platform_api.ads_planner_settings() to erp_client, erp_admin;
