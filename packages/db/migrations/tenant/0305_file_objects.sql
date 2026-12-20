-- Files kept in object storage (docs/design/part-03.md 3.1): one row per file, with its scan
-- state and the record field that claims it. Rows are never deleted by the app.
create table tenant.file_objects (
  tenant_id uuid not null,
  id uuid not null,
  kind text not null,
  name text not null,
  content_type text not null,
  size bigint not null,
  sha256 text,
  status text not null,
  scan_detail text,
  scanned_at timestamptz,
  uploaded_by uuid,
  type_id uuid,
  record_id uuid,
  field_id uuid,
  attached_at timestamptz,
  detached_at timestamptz,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (tenant_id, id),
  constraint file_objects_size_min check (size >= 0),
  constraint file_objects_status_check
    check (status in ('uploading', 'scanning', 'clean', 'infected', 'failed'))
);
create index file_objects_record_idx on tenant.file_objects (tenant_id, record_id)
  where record_id is not null;
create index file_objects_sweep_idx on tenant.file_objects (tenant_id, status, created_at);
select tenant_fn.protect('tenant.file_objects');
revoke delete on tenant.file_objects from erp_client, erp_admin;
