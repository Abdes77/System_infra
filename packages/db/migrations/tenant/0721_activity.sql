-- Timeline entries of a tenant (part 7): what happened to a record besides its field changes
-- (a workflow ran, an approval was decided). Append-only for the app roles; the data holds
-- identifiers and counts only, never record text.
create table tenant.activity (
  tenant_id uuid not null,
  id uuid not null,
  type_id uuid not null,
  record_id uuid not null,
  kind text not null,
  actor_user_id uuid,
  at timestamptz not null default now(),
  data jsonb not null default '{}',
  primary key (tenant_id, id),
  constraint activity_kind_len check (char_length(kind) <= 60),
  constraint activity_data_size check (octet_length(data::text) <= 2000),
  constraint activity_data_object check (jsonb_typeof(data) = 'object')
);
create index activity_record_idx
  on tenant.activity (tenant_id, type_id, record_id, at desc, id);
select tenant_fn.protect('tenant.activity');
revoke all on tenant.activity from erp_client, erp_admin;
grant select, insert on tenant.activity to erp_client, erp_admin;
