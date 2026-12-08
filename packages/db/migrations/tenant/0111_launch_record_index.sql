-- The shared record index (docs/design/part-01.md §2.3, §3.2): one `record_index` row per record
-- and indexed field with a value, in the typed column of the field's kind, and one
-- `record_index_fields` state row per field the index keeps. Both are derived copies of record
-- data keyed by tenant, type and record (SPEC section 5): a reader takes only ids from them and
-- gets the rows from the record store. The record store keeps the entries of every field that has
-- a state row in the same transaction as the record write (`packages/records/src/store/
-- index-entries.ts`); records that exist are filled later, and a field is used only when ready.
create table tenant.record_index (
  tenant_id uuid not null,
  type_id uuid not null,
  record_id uuid not null,
  field_id uuid not null,
  v_num numeric,
  v_date date,
  v_time timestamptz,
  v_text text collate "C",
  v_id uuid,
  primary key (tenant_id, type_id, record_id, field_id)
);
create index record_index_v_num_idx on tenant.record_index
  (tenant_id, type_id, field_id, v_num, record_id) where v_num is not null;
create index record_index_v_date_idx on tenant.record_index
  (tenant_id, type_id, field_id, v_date, record_id) where v_date is not null;
create index record_index_v_time_idx on tenant.record_index
  (tenant_id, type_id, field_id, v_time, record_id) where v_time is not null;
create index record_index_v_text_idx on tenant.record_index
  (tenant_id, type_id, field_id, v_text, record_id) where v_text is not null;
create index record_index_v_id_idx on tenant.record_index
  (tenant_id, type_id, field_id, v_id, record_id) where v_id is not null;
select tenant_fn.protect('tenant.record_index');

create table tenant.record_index_fields (
  tenant_id uuid not null,
  type_id uuid not null,
  field_id uuid not null,
  ready boolean not null default false,
  fill_after uuid,
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  primary key (tenant_id, type_id, field_id)
);
select tenant_fn.protect('tenant.record_index_fields');

-- The default privileges of 0001 give both app roles all four verbs; staff only read the index.
revoke insert, update, delete on tenant.record_index from erp_admin;
revoke insert, update, delete on tenant.record_index_fields from erp_admin;
