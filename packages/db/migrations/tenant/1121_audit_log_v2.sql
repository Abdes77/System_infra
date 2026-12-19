-- The audit log split into parts by id (docs/design/part-11.md 2.1, 2.2 and section 3.1, track
-- T11A): the columns of `tenant.audit_log` (0002) in the same order, with the same types,
-- defaults and key, partitioned by range of `id` (UUID version 7, bounds from
-- `tenant_fn.uuid7_floor`). Month parts are made in `tenant_time` by T11AS02; a row whose id
-- falls in no part lands in the default part and is never lost. The old table stays.
create table tenant.audit_log_v2 (
  tenant_id uuid not null,
  id uuid not null,
  at timestamptz not null default now(),
  actor_user_id uuid,
  actor_staff_id uuid,
  action text not null,
  object_kind text not null,
  object_id text not null,
  detail jsonb,
  request_id text,
  primary key (tenant_id, id)
) partition by range (id);

create index audit_log_v2_at_idx on tenant.audit_log_v2 (tenant_id, at, id);

create table tenant_time.audit_log_v2_default partition of tenant.audit_log_v2 default;

select tenant_fn.protect('tenant.audit_log_v2');
select tenant_fn.protect('tenant_time.audit_log_v2_default');

-- Append-only, as `audit_log` (tenancy §1.4, §1.7, §5.3): erp_client inserts only; erp_admin
-- also reads. The default part, in `tenant_time`, gets no grant.
revoke all on tenant.audit_log_v2 from erp_client, erp_admin;
grant insert on tenant.audit_log_v2 to erp_client;
grant select, insert on tenant.audit_log_v2 to erp_admin;
