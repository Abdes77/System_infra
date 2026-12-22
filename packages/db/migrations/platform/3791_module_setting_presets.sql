-- Module settings (track TSET, docs/design/part-37.md section 3, autobuild/SPEC.md Q37.121): the
-- presets staff write, one row per preset, module and key, and the named preset staff assign to
-- a tenant. A preset is either a plan's (`plan:<plan key>`, applied to every tenant on that plan)
-- or a named one (`[a-z][a-z0-9_-]{0,39}`, applied to the tenants staff assign it to). The plan
-- part accepts every key `platform.plans.key` can hold today (it has no check): printable ASCII
-- without spaces, 1 to 64 characters. Module, key and size follow `tenant.module_settings`
-- (tenant migration 3790). erp_client holds no privilege on the table and reaches it only through
-- `platform_api.module_setting_presets_of`; erp_admin gets the table verbs through the default
-- privileges of 0001 (staff write it through `authDb('admin')`, as `platform.inbox_routes`).
create table platform.module_setting_presets (
  preset text not null,
  module text not null,
  key text not null,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (preset, module, key),
  constraint module_setting_presets_preset_check check (
    preset ~ '^plan:[!-~]{1,64}$' or preset ~ '^[a-z][a-z0-9_-]{0,39}$'
  ),
  constraint module_setting_presets_module_check check (module ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint module_setting_presets_key_check check (
    char_length(key) <= 64 and key ~ '^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)*$'
  ),
  constraint module_setting_presets_value_size check (octet_length(value::text) <= 32768)
);

-- The staff's per-tenant choice of a named preset (the "override row" of the spec's default
-- decision). A plan's preset is never assigned: it follows the tenant's plan. Null: none.
alter table platform.tenant_overrides
  add column setting_preset text
    constraint tenant_overrides_setting_preset_check
      check (setting_preset ~ '^[a-z][a-z0-9_-]{0,39}$');

-- Every row of one preset, by module and key; nothing else. Presets are platform data of no
-- tenant, read by name (the server builds `plan:<plan key>` from the tenant runtime it holds).
create function platform_api.module_setting_presets_of(p_preset pg_catalog.text)
returns table (module pg_catalog.text, key pg_catalog.text, value pg_catalog.jsonb)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select p.module, p.key, p.value from platform.module_setting_presets p
   where p.preset = p_preset
   order by p.module, p.key
$fn$;

-- The named preset staff assigned to the tenant; null when none, when the tenant has no
-- overrides row, or for an unknown tenant. Nothing else of the overrides row.
create function platform_api.module_setting_preset_name(p_tenant_id pg_catalog.uuid)
returns pg_catalog.text
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select o.setting_preset from platform.tenant_overrides o where o.tenant_id = p_tenant_id
$fn$;

revoke all on function platform_api.module_setting_presets_of(pg_catalog.text) from public;
revoke all on function platform_api.module_setting_preset_name(pg_catalog.uuid) from public;
grant execute on function platform_api.module_setting_presets_of(pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.module_setting_preset_name(pg_catalog.uuid)
  to erp_client, erp_admin;
