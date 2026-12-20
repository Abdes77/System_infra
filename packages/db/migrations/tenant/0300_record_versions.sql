-- One row per create, update or delete of a record (docs/design/part-03.md 3.1): the history of
-- a record. Append-only for the app roles, as config_versions (0005_config.sql). `changes` is
-- { "<field id>": [old or null, new or null] }, the form of records.md §6.12.
create table tenant.record_versions (
  tenant_id uuid not null,
  type_id uuid not null,
  record_id uuid not null,
  version int not null,
  action text not null,
  changes jsonb not null default '{}',
  base_version int,
  cause jsonb,
  actor_user_id uuid,
  actor_staff_id uuid,
  command_id uuid,
  at timestamptz not null default now(),
  primary key (tenant_id, type_id, record_id, version),
  constraint record_versions_version_min check (version >= 1),
  constraint record_versions_action_check check (action in ('create', 'update', 'delete')),
  constraint record_versions_changes_object check (jsonb_typeof(changes) = 'object')
);
select tenant_fn.protect('tenant.record_versions');
revoke all on tenant.record_versions from erp_client, erp_admin;
grant select, insert on tenant.record_versions to erp_client, erp_admin;
