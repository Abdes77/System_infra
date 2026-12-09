-- The tenant's own switch for the device copy (docs/design/part-13.md §2.8, §3; track T13A): one
-- row per tenant, `mode` `device` or `memory`. No row means `device`. Written by
-- `device.settingsSet` through `commitChange`; read by `device.settingsGet` and `deviceMode`.
create table tenant.device_settings (
  tenant_id uuid not null,
  mode text not null default 'device',
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id),
  constraint device_settings_mode_check check (mode in ('device', 'memory'))
);
select tenant_fn.protect('tenant.device_settings');

-- The default privileges of 0001 give both app roles all four verbs. The client app reads,
-- inserts and updates the one row and never deletes it; staff only read it.
revoke delete on tenant.device_settings from erp_client;
revoke insert, update, delete on tenant.device_settings from erp_admin;
