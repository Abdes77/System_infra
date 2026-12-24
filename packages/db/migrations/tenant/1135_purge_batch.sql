-- Deletion in batches (track T11F, docs/design/part-11.md 2.10; docs/contracts/tenancy.md §1.7,
-- §2.5). Two owner functions, SECURITY DEFINER, owned by erp_migrator, `execute` for erp_admin
-- only (docs/HOWTO.md, "How to add a definer function"). `tenant_fn.purge_tenant` is not
-- changed: it stays the whole deletion in one call and runs last as a safety net.
--
-- purge_order() lists every table of schema `tenant` (`relkind` 'r' or 'p', not a partition)
-- once, a table that holds a foreign key before the table it references, otherwise by name. A
-- table in a foreign-key cycle with another table (none exists) cannot be ordered: the tables
-- left then follow by name, and emptying them fails on the foreign key, visibly.
--
-- purge_tenant_batch(p_tenant_id, p_table, p_limit) deletes at most p_limit rows of one tenant
-- from one table of schema `tenant` and returns the count. It refuses, before deleting anything:
--   - a table that is not such a table in the catalog, the name compared as text with
--     `relname` (so `platform.tenants`, `pg_class`, `"records"`, `tenant.records`, `Records`, a
--     name with a dot, a quote or a semicolon are refused): `invalid_table`;
--   - a limit outside 1 to 10,000: `invalid_limit`;
--   - a null tenant: `invalid_argument`.
-- Rows are picked by primary key (its columns read from `pg_index`), every name quoted with
-- `format('%I')`; a partitioned table is emptied through its parent. Unlike the restore
-- functions it accepts the log tables: a deletion removes everything once the audit rows are
-- retained (T11FS05). It sets `app.tenant_id` to the call's tenant for the transaction, so the
-- forced row-level policy binds the owner too, and puts the earlier value back, as purge_tenant
-- does; an error rolls the setting back with the statement. An error is SQLSTATE P0001 with the
-- code as the whole message.

create function tenant_fn.purge_order()
returns setof pg_catalog.text
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_left pg_catalog.oid[];
  v_next pg_catalog.oid;
  v_name pg_catalog.text;
begin
  select coalesce(pg_catalog.array_agg(c.oid order by c.relname), '{}') into v_left
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition;
  while pg_catalog.cardinality(v_left) > 0 loop
    -- The first table by name that no other table still listed references.
    v_next := null;
    select c.oid into v_next
      from pg_catalog.pg_class c
     where c.oid = any (v_left)
       and not exists (
         select 1 from pg_catalog.pg_constraint k
          where k.contype = 'f' and k.confrelid = c.oid and k.conrelid <> c.oid
            and k.conrelid = any (v_left)
       )
     order by c.relname
     limit 1;
    if v_next is null then
      return query
        select c.relname::pg_catalog.text from pg_catalog.pg_class c
         where c.oid = any (v_left) order by c.relname;
      return;
    end if;
    select c.relname::pg_catalog.text into v_name from pg_catalog.pg_class c where c.oid = v_next;
    return next v_name;
    v_left := pg_catalog.array_remove(v_left, v_next);
  end loop;
  return;
end
$fn$;

revoke all on function tenant_fn.purge_order() from public;
grant execute on function tenant_fn.purge_order() to erp_admin;

create function tenant_fn.purge_tenant_batch(
  p_tenant_id pg_catalog.uuid,
  p_table pg_catalog.text,
  p_limit pg_catalog.int4
) returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_prior pg_catalog.text := coalesce(pg_catalog.current_setting('app.tenant_id', true), '');
  v_relid pg_catalog.oid;
  v_name pg_catalog.text;
  v_outer pg_catalog.text;
  v_inner pg_catalog.text;
  v_count pg_catalog.int4;
begin
  if p_tenant_id is null then
    raise exception 'invalid_argument';
  end if;
  -- The table (design 2.10): only a table of schema tenant from the catalog, its name compared
  -- as text.
  select c.oid, c.relname::pg_catalog.text into v_relid, v_name
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant'
     and c.relname::pg_catalog.text = p_table
     and c.relkind in ('r', 'p')
     and not c.relispartition;
  if v_relid is null then
    raise exception 'invalid_table';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 10000 then
    raise exception 'invalid_limit';
  end if;
  -- The primary key's columns in key order, each quoted.
  select pg_catalog.string_agg(pg_catalog.format('t.%I', a.attname), ', '
           order by pg_catalog.array_position(i.indkey::pg_catalog.int2[], a.attnum)),
         pg_catalog.string_agg(pg_catalog.format('s.%I', a.attname), ', '
           order by pg_catalog.array_position(i.indkey::pg_catalog.int2[], a.attnum))
    into v_outer, v_inner
    from pg_catalog.pg_index i
    join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
   where i.indrelid = v_relid and i.indisprimary;
  if v_outer is null then
    raise exception 'invalid_table';
  end if;
  perform pg_catalog.set_config('app.tenant_id', p_tenant_id::pg_catalog.text, true);
  execute pg_catalog.format(
    'delete from tenant.%1$I t where t.tenant_id = $1 and (%2$s) in'
    || ' (select %3$s from tenant.%1$I s where s.tenant_id = $1 limit $2)',
    v_name, v_outer, v_inner)
    using p_tenant_id, p_limit;
  get diagnostics v_count = row_count;
  perform pg_catalog.set_config('app.tenant_id', v_prior, true);
  return v_count;
end
$fn$;

revoke all on function tenant_fn.purge_tenant_batch(pg_catalog.uuid, pg_catalog.text, pg_catalog.int4)
  from public;
grant execute on function
  tenant_fn.purge_tenant_batch(pg_catalog.uuid, pg_catalog.text, pg_catalog.int4) to erp_admin;
