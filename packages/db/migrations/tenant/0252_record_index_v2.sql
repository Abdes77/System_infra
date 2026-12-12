-- The split form of the record index (docs/design/part-02.md 2.13, track T02B): the columns,
-- primary key and five partial indexes of `tenant.record_index` (0111), split into 32 parts by a
-- hash of `tenant_id` in schema `tenant_part`, protected like `records_v2` (0251). A derived copy
-- of record data, read and written only by the record store (T02BS03). Grants as on
-- `record_index`: staff may only read.
create table tenant.record_index_v2 (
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
) partition by hash (tenant_id);

do $parts$
begin
  for n in 0..31 loop
    execute format(
      'create table tenant_part.%I partition of tenant.record_index_v2 '
      || 'for values with (modulus 32, remainder %s)',
      'record_index_v2_p' || lpad(n::text, 2, '0'), n);
  end loop;
end
$parts$;

create index record_index_v2_v_num_idx on tenant.record_index_v2
  (tenant_id, type_id, field_id, v_num, record_id) where v_num is not null;
create index record_index_v2_v_date_idx on tenant.record_index_v2
  (tenant_id, type_id, field_id, v_date, record_id) where v_date is not null;
create index record_index_v2_v_time_idx on tenant.record_index_v2
  (tenant_id, type_id, field_id, v_time, record_id) where v_time is not null;
create index record_index_v2_v_text_idx on tenant.record_index_v2
  (tenant_id, type_id, field_id, v_text, record_id) where v_text is not null;
create index record_index_v2_v_id_idx on tenant.record_index_v2
  (tenant_id, type_id, field_id, v_id, record_id) where v_id is not null;

select tenant_fn.protect('tenant.record_index_v2');
select tenant_fn.protect(
    format('tenant_part.%I', 'record_index_v2_p' || lpad(n::text, 2, '0'))::regclass)
  from generate_series(0, 31) as n;

-- The default privileges of 0001 give both app roles all four verbs; staff only read the index.
revoke insert, update, delete on tenant.record_index_v2 from erp_admin;
