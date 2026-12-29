-- The stored files of posted documents (part 15, design D10 and 3.2; track T15D): one row per
-- document and kind of file, with the hash of its bytes. `file_id` names a `tenant.file_objects`
-- row, `document_id` a record of type `type_id`; both are checked in code. A row is written once:
-- the app roles hold neither UPDATE nor DELETE.
create table tenant.document_renders (
  tenant_id uuid not null,
  id uuid not null,
  type_id uuid not null,
  document_id uuid not null,
  kind text not null,
  file_id uuid not null,
  content_type text not null,
  bytes bigint not null,
  sha256 text not null,
  pdfa boolean,
  used_field_ids uuid[] not null default '{}',
  issues jsonb not null default '[]',
  rendered_by uuid,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint document_renders_document_kind_key unique (tenant_id, document_id, kind),
  constraint document_renders_kind_check check (kind ~ '^[a-z][a-z0-9_]{0,19}$'),
  constraint document_renders_bytes_check check (bytes >= 0)
);
select tenant_fn.protect('tenant.document_renders');
revoke update, delete on tenant.document_renders from erp_client, erp_admin;
