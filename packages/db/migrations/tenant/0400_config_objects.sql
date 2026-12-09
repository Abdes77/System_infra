-- Versions stored per object (docs/design/part-04.md 3.1): one row says that from a version on the
-- tenant document holds an entry under an object id, and the open draft holds only its differences.
create table tenant.config_object_revs (
  tenant_id uuid not null,
  object_id uuid not null,
  from_version int not null,
  format smallint not null,
  entry jsonb,
  primary key (tenant_id, object_id, from_version),
  constraint config_object_revs_version_min check (from_version >= 1),
  constraint config_object_revs_format_min check (format >= 1),
  constraint config_object_revs_entry_object check (entry is null or jsonb_typeof(entry) = 'object')
);
select tenant_fn.protect('tenant.config_object_revs');
revoke all on tenant.config_object_revs from erp_client, erp_admin;
grant select, insert on tenant.config_object_revs to erp_client, erp_admin;

create table tenant.config_draft_entries (
  tenant_id uuid not null,
  object_id uuid not null,
  format smallint not null,
  entry jsonb,
  primary key (tenant_id, object_id),
  constraint config_draft_entries_format_min check (format >= 1),
  constraint config_draft_entries_entry_object check (entry is null or jsonb_typeof(entry) = 'object')
);
select tenant_fn.protect('tenant.config_draft_entries');
