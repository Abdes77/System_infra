-- The base tables of every tenant database (docs/contracts/tenancy.md §2.3).
create table tenant.audit_log (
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
);
select tenant_fn.protect('tenant.audit_log');
-- Append-only (§5.3): erp_client inserts only; erp_admin also reads.
revoke all on tenant.audit_log from erp_client, erp_admin;
grant insert on tenant.audit_log to erp_client;
grant select, insert on tenant.audit_log to erp_admin;

create table tenant.outbox (
  tenant_id uuid not null,
  id uuid not null,
  topic text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  attempts int not null default 0,
  processed_at timestamptz,
  primary key (tenant_id, id)
);
select tenant_fn.protect('tenant.outbox');

create table tenant.files (
  tenant_id uuid not null,
  id uuid not null,
  kind text not null,
  content_type text not null,
  size int not null,
  bytes bytea not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint files_bytes_max check (octet_length(bytes) <= 524288)
);
select tenant_fn.protect('tenant.files');

create table tenant.user_roles (
  tenant_id uuid not null,
  user_id uuid not null,
  role_id uuid not null,
  primary key (tenant_id, user_id, role_id)
);
select tenant_fn.protect('tenant.user_roles');
