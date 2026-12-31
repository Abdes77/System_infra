-- The rule of the restore functions (docs/design/part-38.md §2.5; docs/contracts/tenancy.md §1.4,
-- §1.7, §2.5; track TS10B). The functions of 3810 run as erp_migrator and took every table but
-- seven names, so erp_admin could write through them what it may not write itself: the record
-- layout of a tenant (tenant.storage_state), its sign-in policy, its change log. From here on one
-- small function decides for every table, and the two functions ask it. An error is SQLSTATE P0001
-- with the code as the whole message, as in 3810.

-- What a restore does with a table of schema tenant, its name compared as text:
--   `refuse`   the functions answer `invalid_table`;
--   `replace`  the tenant's rows are replaced by the staged ones (or merged);
--   `compare`  never written; the staged rows must equal the live ones, else the swap raises
--              `changed_since:<table>` before it deletes anything;
--   `leave`    never written and not compared (no table yet).
-- For a new table a restore must replace although erp_admin may not both insert into it and delete
-- from it, re-create this function, whole, in a later migration;
-- packages/db/test/restore/rule.test.ts tells which tables need that.
create function tenant_fn.rule_of_restore(p_table pg_catalog.text) returns pg_catalog.text
language plpgsql
stable
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_relid pg_catalog.oid;
begin
  -- 1. What is never rewound.
  if p_table is null
     or p_table in ('audit_log', 'outbox', 'jobs_done', 'staff_access', 'restore_stage')
     or pg_catalog.left(p_table, 6) = 'audit_'
     or pg_catalog.left(p_table, 7) = 'outbox_' then
    return 'refuse';
  end if;
  select c.oid into v_relid
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant'
     and c.relname::pg_catalog.text = p_table
     and c.relkind in ('r', 'p')
     and not c.relispartition;
  if v_relid is null then
    return 'refuse';
  end if;
  -- 2. The record layout: every restore stages it, and only the migrator may change it.
  if p_table = 'storage_state' then
    return 'compare';
  end if;
  -- 3. What a restore must replace although erp_admin may not insert or delete there: histories,
  -- indexes the database keeps itself, and rows that are archived, never deleted.
  if p_table in ('config_versions', 'config_object_revs', 'record_versions', 'record_index',
                 'record_index_fields', 'record_index_v2', 'activity', 'file_objects',
                 'print_outputs', 'legal_entities') then
    return 'replace';
  end if;
  -- 4. Every other table: only what erp_admin may write itself.
  if pg_catalog.has_table_privilege('erp_admin', v_relid, 'INSERT')
     and pg_catalog.has_table_privilege('erp_admin', v_relid, 'DELETE') then
    return 'replace';
  end if;
  return 'refuse';
end
$fn$;
revoke all on function tenant_fn.rule_of_restore(pg_catalog.text) from public;

-- As in 3810, but for two things: the rule decides on the table, and an answer it does not know
-- refuses; and `app.tenant_id` is set before the rule is asked.
create or replace function tenant_fn.restore_stage_put(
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
  -- Set before the rule is asked, so that a rule can look at the rows of this tenant.
  perform pg_catalog.set_config('app.tenant_id', p_tenant_id::pg_catalog.text, true);
  -- The table (design 2.5): never one the rule refuses, and only a table of schema tenant from
  -- the catalog, its name compared as text.
  if coalesce(tenant_fn.rule_of_restore(p_table), 'refuse')
     not in ('replace', 'compare', 'leave') then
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
  insert into tenant.restore_stage (tenant_id, run_id, table_name, seq, columns, rows)
  values (p_tenant_id, p_run_id, p_table, p_seq, p_columns, p_rows)
  on conflict (tenant_id, run_id, table_name, seq) do update
    set columns = excluded.columns, rows = excluded.rows, created_at = pg_catalog.now();
  v_count := pg_catalog.jsonb_array_length(p_rows);
  perform pg_catalog.set_config('app.tenant_id', v_prior, true);
  return v_count;
end
$fn$;

-- As in 3810, but for three things: the rule decides which tables are taken; a table it says to
-- compare or to leave is never written (`{ "deleted": 0, "inserted": 0 }`, its pages deleted with
-- the others); and `app.tenant_id` is set before the rule is asked. The comparison runs after every
-- other check and before the first delete.
create or replace function tenant_fn.restore_swap(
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
  v_rule pg_catalog.text;
  v_compare pg_catalog.text[] := '{}';
  v_left pg_catalog.text[] := '{}';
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
  -- Set before the rule is asked, so that a rule can look at the rows of this tenant.
  perform pg_catalog.set_config('app.tenant_id', p_tenant_id::pg_catalog.text, true);
  select coalesce(pg_catalog.array_agg(k order by k), '{}') into v_merge
    from pg_catalog.jsonb_object_keys(p_merge_max) k;
  v_all := p_replace || v_merge;
  -- The tables (design 2.5), each named once, and what the rule says of each: the ones in
  -- v_left (`compare` and `leave`) are never written below.
  foreach v_table in array v_all loop
    v_rule := coalesce(tenant_fn.rule_of_restore(v_table), 'refuse');
    if v_rule not in ('replace', 'compare', 'leave')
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
    if v_rule = 'compare' then
      v_compare := v_compare || v_table;
    end if;
    if v_rule <> 'replace' then
      v_left := v_left || v_table;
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
  -- A compared table: its staged rows equal the live ones, over the columns its pages name (a
  -- column the snapshot did not know is not compared). Both sides are read through the live row
  -- type, so a time written in another time zone is the same time.
  foreach v_table in array v_compare loop
    select coalesce(pg_catalog.array_agg(distinct u), '{}') into v_page_columns
      from tenant.restore_stage s cross join lateral pg_catalog.unnest(s.columns) u
     where s.tenant_id = p_tenant_id and s.run_id = p_run_id and s.table_name = v_table;
    execute pg_catalog.format(
      'with staged as ('
      || ' select (select pg_catalog.jsonb_object_agg(x.key, x.value)'
      || ' from pg_catalog.jsonb_each(pg_catalog.to_jsonb(r)) x where x.key = any ($4)) as j'
      || ' from tenant.restore_stage s'
      || ' cross join lateral pg_catalog.jsonb_populate_recordset(null::tenant."%s", s.rows) r'
      || ' where s.tenant_id = $1 and s.run_id = $2 and s.table_name = $3'
      || '), live as ('
      || ' select (select pg_catalog.jsonb_object_agg(x.key, x.value)'
      || ' from pg_catalog.jsonb_each(pg_catalog.to_jsonb(t)) x where x.key = any ($4)) as j'
      || ' from tenant.%I t where t.tenant_id = $1'
      || ') select exists (select j from staged except all select j from live)'
      || ' or exists (select j from live except all select j from staged)',
      pg_catalog.replace(v_table, '"', '""'), v_table)
      into v_bad
      using p_tenant_id, p_run_id, v_table, v_page_columns;
    if v_bad then
      raise exception 'changed_since:%', v_table;
    end if;
  end loop;
  -- Delete the tenant's rows of the replaced tables, in passes.
  v_pending := array(
    select u.t from pg_catalog.unnest(p_replace) with ordinality u(t, n)
     where not (u.t = any (v_left)) order by u.n);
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
  -- (Never of a table in v_left.)
  v_pending := array(
    select u.t from pg_catalog.unnest(v_all) with ordinality u(t, n)
     where not (u.t = any (v_left)) order by u.n);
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
revoke all on function tenant_fn.restore_swap(pg_catalog.uuid, pg_catalog.uuid,
  pg_catalog.text[], pg_catalog.jsonb) from public;
grant execute on function tenant_fn.restore_stage_put(pg_catalog.uuid, pg_catalog.uuid,
  pg_catalog.text, pg_catalog.int4, pg_catalog.text[], pg_catalog.jsonb) to erp_admin;
grant execute on function tenant_fn.restore_swap(pg_catalog.uuid, pg_catalog.uuid,
  pg_catalog.text[], pg_catalog.jsonb) to erp_admin;
