-- Offline use (docs/design/part-21.md §3.1; track T21B): the tenant's consent, its working sets
-- and the devices its users enrolled. No row in `offline_settings` means "not allowed", so no
-- tenant changes until an admin allows it.

-- One row per tenant. `role_ids` null: every member; else at most 100 role ids.
create table tenant.offline_settings (
  tenant_id uuid not null,
  allowed boolean not null default false,
  max_days int not null default 3,
  role_ids uuid[],
  consent_at timestamptz,
  consent_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id),
  constraint offline_settings_max_days_check check (max_days between 1 and 13),
  constraint offline_settings_role_ids_check check (role_ids is null or cardinality(role_ids) <= 100)
);
select tenant_fn.protect('tenant.offline_settings');

-- One row per record type the tenant lets devices keep. `filter` is an expression document or null.
create table tenant.offline_working_sets (
  tenant_id uuid not null,
  type_id uuid not null,
  filter jsonb,
  max_rows int not null default 500,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id, type_id),
  constraint offline_working_sets_max_rows_check check (max_rows between 1 and 2000)
);
select tenant_fn.protect('tenant.offline_working_sets');

-- One row per enrolled device. A revoked device keeps its row: the tenant's record of which
-- devices held data.
create table tenant.offline_devices (
  tenant_id uuid not null,
  id uuid not null,
  user_id uuid not null,
  label text not null,
  created_at timestamptz not null default now(),
  last_check_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid,
  revoked_reason text,
  primary key (tenant_id, id),
  constraint offline_devices_label_check check (char_length(label) between 1 and 80),
  constraint offline_devices_revoked_reason_check
    check (revoked_reason is null or revoked_reason in ('user', 'admin', 'settings'))
);
create index offline_devices_user_idx on tenant.offline_devices (tenant_id, user_id)
  where revoked_at is null;
select tenant_fn.protect('tenant.offline_devices');

-- The default privileges of 0001 give both app roles all four verbs. The client app reads,
-- inserts and updates and never deletes; staff only read (the consent and the device list are
-- the tenant's own; staff switch the feature, not the rows).
revoke delete on tenant.offline_settings, tenant.offline_working_sets, tenant.offline_devices
  from erp_client;
revoke insert, update, delete
  on tenant.offline_settings, tenant.offline_working_sets, tenant.offline_devices from erp_admin;
