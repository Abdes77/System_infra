-- The stage of a tenant restore and its three owner functions (docs/design/part-38.md §2.5,
-- §3.2; track TRST1; docs/contracts/tenancy.md §1.4, §1.7, §2.5).
--
-- tenant.restore_stage holds pages of rows read from a snapshot, as JSON (`to_jsonb` of each
-- row), until the swap moves them into the live tables in one transaction. Its rows are copies of
-- record data with hidden fields: neither app role holds any privilege on it; only the three
-- functions below reach it.
--
-- The functions are SECURITY DEFINER, owned by erp_migrator, `execute` for erp_admin only. Each
-- refuses, whatever its caller passes:
--   - a table that is not a table of schema `tenant` in the catalog (`relkind` 'r' or 'p', not a
--     partition), the name compared as text (`"records"`, `tenant.records`, `Records` are
--     refused): `invalid_table`;
--   - the tables that are never rewound: `audit_log`, any name starting `audit_`, `outbox`, any
--     name starting `outbox_`, `jobs_done`, `staff_access` and `restore_stage`: `invalid_table`;
--   - a staged row whose `tenant_id` is not the call's: `wrong_tenant`;
--   - a column the live table lacks: `invalid_column`.
-- Each sets `app.tenant_id` to the call's tenant for the transaction, so the forced row-level
-- policy refuses any row of another tenant too, and puts the earlier value back (as
-- purge_tenant). An error is SQLSTATE P0001 with the code as the whole message. Every type and
-- table is written with its schema (docs/HOWTO.md, "How to add a definer function", rule 2);
-- inside dynamic SQL the row type is written `null::tenant."<name>"`, the name quoted as `%I`
-- quotes it, since the rule wants a name right after `tenant.`.

create table tenant.restore_stage (
  tenant_id uuid not null,
  run_id uuid not null,
  table_name text not null,
  seq integer not null,
  columns text[] not null,     -- the snapshot's columns of that table, in order
  rows jsonb not null,         -- a JSON array of at most 500 rows (to_jsonb of each row)
  created_at timestamptz not null default now(),
  primary key (tenant_id, run_id, table_name, seq)
);
select tenant_fn.protect('tenant.restore_stage');
revoke all on tenant.restore_stage from erp_client, erp_admin;

-- Stages one page of rows of one table for one run; a page put again replaces itself. Returns
-- the number of rows of the page.
create function tenant_fn.restore_stage_put(
  p_tenant_id pg_catalog.uuid,
  p_run_id pg_catalog.uuid,
  p_table pg_catalog.text,
  p_seq pg_catalog.int4,
  p_columns pg_catalog.text[],
  p_rows pg_catalog.jsonb
) returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_prior pg_catalog.text := coalesce(pg_catalog.current_setting('app.tenant_id', true), '');
  v_relid pg_catalog.oid;
  v_column pg_catalog.text;
  v_count pg_catalog.int4;
begin
  if p_tenant_id is null or p_run_id is null or p_seq is null or p_seq < 0
     or p_columns is null or p_rows is null then
    raise exception 'invalid_argument';
  end if;
  -- The table (design 2.5): never one of the tables that are never rewound, and only a table of
  -- schema tenant from the catalog, its name compared as text.
  if p_table is null
     or p_table in ('audit_log', 'outbox', 'jobs_done', 'staff_access', 'restore_stage')
     or pg_catalog.left(p_table, 6) = 'audit_'
     or pg_catalog.left(p_table, 7) = 'outbox_' then
    raise exception 'invalid_table';
  end if;
  select c.oid into v_relid
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant'
     and c.relname::pg_catalog.text = p_table
     and c.relkind in ('r', 'p')
     and not c.relispartition;
  if v_relid is null then
    raise exception 'invalid_table';
  end if;
  -- The columns: each once, each a column of the live table, `tenant_id` among them.
  if pg_catalog.cardinality(p_columns) = 0
     or not ('tenant_id' = any (p_columns))
     or (select pg_catalog.count(distinct c) from pg_catalog.unnest(p_columns) c)
        <> pg_catalog.cardinality(p_columns) then
    raise exception 'invalid_column';
  end if;
  foreach v_column in array p_columns loop
    if v_column is null or not exists (
      select 1 from pg_catalog.pg_attribute a
       where a.attrelid = v_relid and a.attnum > 0 and not a.attisdropped
         and a.attname::pg_catalog.text = v_column
    ) then
      raise exception 'invalid_column';
    end if;
  end loop;
  -- The rows: a JSON array of objects, each of the call's tenant.
  if pg_catalog.jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'invalid_argument';
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_rows) e
     where pg_catalog.jsonb_typeof(e) is distinct from 'object'
        or (e ->> 'tenant_id') is distinct from p_tenant_id::pg_catalog.text
  ) then
    raise exception 'wrong_tenant';
  end if;
  perform pg_catalog.set_config('app.tenant_id', p_tenant_id::pg_catalog.text, true);
  insert into tenant.restore_stage (tenant_id, run_id, table_name, seq, columns, rows)
  values (p_tenant_id, p_run_id, p_table, p_seq, p_columns, p_rows)
  on conflict (tenant_id, run_id, table_name, seq) do update
    set columns = excluded.columns, rows = excluded.rows, created_at = pg_catalog.now();
  v_count := pg_catalog.jsonb_array_length(p_rows);
  perform pg_catalog.set_config('app.tenant_id', v_prior, true);
  return v_count;
end
$fn$;

-- Deletes every page of one run of one tenant; returns the number of pages deleted.
create function tenant_fn.restore_stage_clear(
  p_tenant_id pg_catalog.uuid,
  p_run_id pg_catalog.uuid
) returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_prior pg_catalog.text := coalesce(pg_catalog.current_setting('app.tenant_id', true), '');
  v_count pg_catalog.int4;
begin
  if p_tenant_id is null or p_run_id is null then
    raise exception 'invalid_argument';
  end if;
  perform pg_catalog.set_config('app.tenant_id', p_tenant_id::pg_catalog.text, true);
  delete from tenant.restore_stage s
   where s.tenant_id = p_tenant_id and s.run_id = p_run_id;
  get diagnostics v_count = row_count;
  perform pg_catalog.set_config('app.tenant_id', v_prior, true);
  return v_count;
end
$fn$;

-- Replaces the tenant's rows of each table of p_replace by the run's staged rows, and loads the
-- staged rows of each table of p_merge_max (`{ "<table>": ["<column>", ...] }`), setting each
-- named column to the greater of the live and the staged value on a key conflict. Every check
-- runs before anything is deleted; a table named without a staged page of this run is refused
-- (`stage_missing`), so a call repeated after the swap committed (its pages are gone) can never
-- empty the tenant. Tables are tried in repeated passes on foreign_key_violation, as
-- purge_tenant does. The run's pages are deleted at the end. Returns
-- `{ "<table>": { "deleted": n, "inserted": n } }`.
create function tenant_fn.restore_swap(
  p_tenant_id pg_catalog.uuid,
  p_run_id pg_catalog.uuid,
  p_replace pg_catalog.text[],
  p_merge_max pg_catalog.jsonb
) returns pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_prior pg_catalog.text := coalesce(pg_catalog.current_setting('app.tenant_id', true), '');
  v_merge pg_catalog.text[];
  v_all pg_catalog.text[];
  v_table pg_catalog.text;
  v_relid pg_catalog.oid;
  v_column pg_catalog.jsonb;
  v_bad pg_catalog.bool;
  v_seq pg_catalog.int4;
  v_page_columns pg_catalog.text[];
  v_pending pg_catalog.text[];
  v_later pg_catalog.text[];
  v_n pg_catalog.int8;
  v_total pg_catalog.int8;
  v_cols pg_catalog.text;
  v_vals pg_catalog.text;
  v_key pg_catalog.text;
  v_conflict pg_catalog.text;
  v_deleted pg_catalog.jsonb := '{}';
  v_inserted pg_catalog.jsonb := '{}';
  v_result pg_catalog.jsonb := '{}';
begin
  if p_tenant_id is null or p_run_id is null or p_replace is null or p_merge_max is null
     or pg_catalog.jsonb_typeof(p_merge_max) is distinct from 'object' then
    raise exception 'invalid_argument';
  end if;
  select coalesce(pg_catalog.array_agg(k order by k), '{}') into v_merge
    from pg_catalog.jsonb_object_keys(p_merge_max) k;
  v_all := p_replace || v_merge;
  -- The tables (design 2.5), each named once.
  foreach v_table in array v_all loop
    if v_table is null
       or v_table in ('audit_log', 'outbox', 'jobs_done', 'staff_access', 'restore_stage')
       or pg_catalog.left(v_table, 6) = 'audit_'
       or pg_catalog.left(v_table, 7) = 'outbox_'
       or not exists (
         select 1 from pg_catalog.pg_class c
           join pg_catalog.pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant'
            and c.relname::pg_catalog.text = v_table
            and c.relkind in ('r', 'p')
            and not c.relispartition
       ) then
      raise exception 'invalid_table';
    end if;
  end loop;
  if (select pg_catalog.count(distinct t) from pg_catalog.unnest(v_all) t)
     <> pg_catalog.cardinality(v_all) then
    raise exception 'invalid_argument';
  end if;
  -- The merged columns: a list of columns of the live table, none generated.
  foreach v_table in array v_merge loop
    if pg_catalog.jsonb_typeof(p_merge_max -> v_table) is distinct from 'array' then
      raise exception 'invalid_argument';
    end if;
    for v_column in select e from pg_catalog.jsonb_array_elements(p_merge_max -> v_table) e loop
      if pg_catalog.jsonb_typeof(v_column) is distinct from 'string' or not exists (
        select 1 from pg_catalog.pg_attribute a
          join pg_catalog.pg_class c on c.oid = a.attrelid
          join pg_catalog.pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'tenant' and c.relname::pg_catalog.text = v_table
           and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
           and a.attname::pg_catalog.text = (v_column #>> '{}')
      ) then
        raise exception 'invalid_column';
      end if;
    end loop;
  end loop;
  perform pg_catalog.set_config('app.tenant_id', p_tenant_id::pg_catalog.text, true);
  -- The staged pages: present for every table named, their columns all live, their rows all of
  -- this tenant. Checked before anything is deleted.
  foreach v_table in array v_all loop
    if not exists (
      select 1 from tenant.restore_stage s
       where s.tenant_id = p_tenant_id and s.run_id = p_run_id and s.table_name = v_table
    ) then
      raise exception 'stage_missing';
    end if;
    select c.oid into v_relid
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'tenant' and c.relname::pg_catalog.text = v_table;
    if exists (
      select 1 from tenant.restore_stage s
       where s.tenant_id = p_tenant_id and s.run_id = p_run_id and s.table_name = v_table
         and exists (
           select 1 from pg_catalog.unnest(s.columns) u
            where not exists (
              select 1 from pg_catalog.pg_attribute a
               where a.attrelid = v_relid and a.attnum > 0 and not a.attisdropped
                 and a.attname::pg_catalog.text = u
            )
         )
    ) then
      raise exception 'invalid_column';
    end if;
    execute pg_catalog.format(
      'select exists (select 1 from tenant.restore_stage s'
      || ' cross join lateral pg_catalog.jsonb_populate_recordset(null::tenant."%s", s.rows) r'
      || ' where s.tenant_id = $1 and s.run_id = $2 and s.table_name = $3'
      || ' and r.tenant_id is distinct from $1)',
      pg_catalog.replace(v_table, '"', '""'))
      into v_bad
      using p_tenant_id, p_run_id, v_table;
    if v_bad then
      raise exception 'wrong_tenant';
    end if;
  end loop;
  -- Delete the tenant's rows of the replaced tables, in passes.
  v_pending := p_replace;
  while pg_catalog.cardinality(v_pending) > 0 loop
    v_later := '{}';
    foreach v_table in array v_pending loop
      begin
        execute pg_catalog.format('delete from tenant.%I t where t.tenant_id = $1', v_table)
          using p_tenant_id;
        get diagnostics v_n = row_count;
        v_deleted := v_deleted || pg_catalog.jsonb_build_object(v_table, v_n);
      exception when foreign_key_violation then
        v_later := v_later || v_table;
      end;
    end loop;
    if pg_catalog.cardinality(v_later) = pg_catalog.cardinality(v_pending) then
      raise exception 'foreign_key_blocked';
    end if;
    v_pending := v_later;
  end loop;
  -- Insert the staged rows of every table, page by page, in passes. The staged columns minus
  -- generated ones; for a merged table, the named columns take the greater value on a conflict
  -- of the primary key.
  v_pending := v_all;
  while pg_catalog.cardinality(v_pending) > 0 loop
    v_later := '{}';
    foreach v_table in array v_pending loop
      select c.oid into v_relid
        from pg_catalog.pg_class c
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'tenant' and c.relname::pg_catalog.text = v_table;
      v_conflict := '';
      if v_table = any (v_merge) then
        select pg_catalog.string_agg(pg_catalog.format('%I', a.attname), ', '
                                     order by pg_catalog.array_position(i.indkey::pg_catalog.int2[], a.attnum))
          into v_key
          from pg_catalog.pg_index i
          join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
         where i.indrelid = v_relid and i.indisprimary;
        select coalesce(pg_catalog.string_agg(
                 pg_catalog.format('%1$I = greatest(t.%1$I, excluded.%1$I)', e #>> '{}'), ', '), '')
          into v_conflict
          from pg_catalog.jsonb_array_elements(p_merge_max -> v_table) e;
        v_conflict := ' on conflict (' || v_key || ') do '
          || case when v_conflict = '' then 'nothing' else 'update set ' || v_conflict end;
      end if;
      begin
        v_total := 0;
        for v_seq, v_page_columns in
          select s.seq, s.columns from tenant.restore_stage s
           where s.tenant_id = p_tenant_id and s.run_id = p_run_id and s.table_name = v_table
           order by s.seq
        loop
          select pg_catalog.string_agg(pg_catalog.format('%I', a.attname), ', '
                                       order by a.attnum),
                 pg_catalog.string_agg(pg_catalog.format('r.%I', a.attname), ', '
                                       order by a.attnum)
            into v_cols, v_vals
            from pg_catalog.pg_attribute a
           where a.attrelid = v_relid and a.attnum > 0 and not a.attisdropped
             and a.attgenerated = '' and a.attname::pg_catalog.text = any (v_page_columns);
          execute pg_catalog.format(
            'insert into tenant.%I as t (%s) overriding system value select %s'
            || ' from tenant.restore_stage s'
            || ' cross join lateral pg_catalog.jsonb_populate_recordset(null::tenant."%s", s.rows) r'
            || ' where s.tenant_id = $1 and s.run_id = $2 and s.table_name = $3 and s.seq = $4%s',
            v_table, v_cols, v_vals, pg_catalog.replace(v_table, '"', '""'), v_conflict)
            using p_tenant_id, p_run_id, v_table, v_seq;
          get diagnostics v_n = row_count;
          v_total := v_total + v_n;
        end loop;
        v_inserted := v_inserted || pg_catalog.jsonb_build_object(v_table, v_total);
      exception when foreign_key_violation then
        v_later := v_later || v_table;
      end;
    end loop;
    if pg_catalog.cardinality(v_later) = pg_catalog.cardinality(v_pending) then
      raise exception 'foreign_key_blocked';
    end if;
    v_pending := v_later;
  end loop;
  delete from tenant.restore_stage s where s.tenant_id = p_tenant_id and s.run_id = p_run_id;
  foreach v_table in array v_all loop
    v_result := v_result || pg_catalog.jsonb_build_object(v_table, pg_catalog.jsonb_build_object(
      'deleted', coalesce((v_deleted ->> v_table)::pg_catalog.int8, 0),
      'inserted', coalesce((v_inserted ->> v_table)::pg_catalog.int8, 0)));
  end loop;
  perform pg_catalog.set_config('app.tenant_id', v_prior, true);
  return v_result;
end
$fn$;

revoke all on function tenant_fn.restore_stage_put(pg_catalog.uuid, pg_catalog.uuid,
  pg_catalog.text, pg_catalog.int4, pg_catalog.text[], pg_catalog.jsonb) from public;
revoke all on function tenant_fn.restore_stage_clear(pg_catalog.uuid, pg_catalog.uuid) from public;
revoke all on function tenant_fn.restore_swap(pg_catalog.uuid, pg_catalog.uuid,
  pg_catalog.text[], pg_catalog.jsonb) from public;
grant execute on function tenant_fn.restore_stage_put(pg_catalog.uuid, pg_catalog.uuid,
  pg_catalog.text, pg_catalog.int4, pg_catalog.text[], pg_catalog.jsonb) to erp_admin;
grant execute on function tenant_fn.restore_stage_clear(pg_catalog.uuid, pg_catalog.uuid)
  to erp_admin;
grant execute on function tenant_fn.restore_swap(pg_catalog.uuid, pg_catalog.uuid,
  pg_catalog.text[], pg_catalog.jsonb) to erp_admin;
