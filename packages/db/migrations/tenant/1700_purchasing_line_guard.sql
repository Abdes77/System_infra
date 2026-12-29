-- The guard of document lines that carry operational columns (docs/design/part-17.md 3.1, D5 and
-- D6, track T17O): a line of a placed order never changes, except the counters that receipts and
-- invoices move. This file creates the trigger function only; the migration that creates a line
-- table attaches it:
--
--   create trigger ... before insert or update or delete on tenant.<line table> for each row
--     execute function tenant_fn.document_line_guard_op(
--       '<parent table>', '<parent column>', '<system columns>', '<operational columns>');
--
-- The parent table is in schema tenant and has the columns tenant_id, id and status (draft,
-- posted, reversed). Both column lists are separated by commas; an operational column is a system
-- column too, whether the first list names it or not. A name that is no column of the line table
-- fails every insert and update, so a misspelt list cannot leave a column unguarded.
--
-- Refusals, each the whole message of the error: DOCUMENT_DELETE, DOCUMENT_PARENT,
-- DOCUMENT_POSTED, DOCUMENT_SYSTEM_COLUMN. Where `document_line_guard` (1510, repaired by 1515) has the
-- same rule, the answer is the same: an update that gives a line another `tenant_id` is refused with
-- 42501 before any setting is read, because the statement itself can change `app.tenant_id`; and the
-- rows are compared as text at the exact form of a floating-point number (`extra_float_digits`), so
-- no setting of the session hides a change. One rule is stricter here: a line never moves to another
-- document, between two drafts neither.
--
-- `erp.document_write` guards against mistakes of platform code, not against SQL run as the
-- client role: whoever can run SQL as that role can also set it (docs/design/part-15.md, D5).
--
-- Only the owner, erp_migrator, passes: it runs purge_tenant, restore_swap (which inserts lines of
-- placed and reversed orders, and lines before their order) and later migrations.
--
-- The path and the qualified types follow packages/db/test/security/definer-rules.ts.
create function tenant_fn.document_line_guard_op() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
set extra_float_digits = 1
as $fn$
declare
  v_tenant pg_catalog.uuid;
  v_write pg_catalog.bool := coalesce(current_setting('erp.document_write', true), '') = 'on';
  v_operational pg_catalog.text[];
  v_guarded pg_catalog.text[];
  v_generated pg_catalog.text[];
  v_old pg_catalog.jsonb;
  v_new pg_catalog.jsonb;
  v_default pg_catalog.jsonb;
  v_defaults pg_catalog.text;
  v_parents pg_catalog.uuid[];
  v_parent pg_catalog.uuid;
  v_status pg_catalog.text;
  v_found pg_catalog.int4 := 0;
begin
  if current_user = 'erp_migrator' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'DOCUMENT_DELETE';
  end if;
  if tg_op = 'UPDATE' and new.tenant_id is distinct from old.tenant_id then
    raise exception 'a row of % stays with its tenant', tg_table_name using errcode = '42501';
  end if;
  v_tenant := nullif(current_setting('app.tenant_id', true), '')::pg_catalog.uuid;
  -- Row security refuses a row of another tenant after this trigger, with its own error.
  if new.tenant_id is distinct from v_tenant then
    return new;
  end if;

  if tg_nargs <> 4 then
    raise exception 'document_line_guard_op on %: four arguments are needed', tg_relid::pg_catalog.regclass;
  end if;
  select coalesce(array_agg(btrim(c)), '{}') into v_operational
    from unnest(string_to_array(tg_argv[3], ',')) c;
  select coalesce(array_agg(btrim(c)), '{}') || v_operational into v_guarded
    from unnest(string_to_array(tg_argv[2], ',')) c;
  v_new := to_jsonb(new);
  if not v_new ?& (v_guarded || tg_argv[1]) then
    raise exception 'document_line_guard_op on %: an argument names no column of the table',
      tg_relid::pg_catalog.regclass;
  end if;
  -- A generated column has no value yet in a before trigger, and no statement can write it.
  select coalesce(array_agg(a.attname::pg_catalog.text), '{}') into v_generated
    from pg_attribute a
   where a.attrelid = tg_relid and a.attnum > 0 and not a.attisdropped and a.attgenerated <> '';
  v_new := v_new - v_generated;

  -- The parents, locked in id order against a change of their status until this transaction ends.
  -- The caller's row security applies: the parent of another tenant is no parent.
  v_parents := array[(v_new ->> tg_argv[1])::pg_catalog.uuid];
  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old) - v_generated;
    v_parent := (v_old ->> tg_argv[1])::pg_catalog.uuid;
    if v_parent is distinct from v_parents[1] then
      v_parents := v_parents || v_parent;
    end if;
  end if;
  for v_status in execute format(
    'select p.status from tenant.%I p where p.tenant_id = $1 and p.id = any ($2) order by p.id for share',
    tg_argv[0]) using v_tenant, v_parents
  loop
    v_found := v_found + 1;
  end loop;
  if v_found <> cardinality(v_parents) then
    raise exception 'DOCUMENT_PARENT';
  end if;

  if tg_op = 'INSERT' then
    if v_status is distinct from 'draft' then
      raise exception 'DOCUMENT_POSTED';
    end if;
    if not v_write then
      -- The row as it would be with every guarded column at its own default, read from the
      -- catalog; the cast through the row type rounds a default as the column does. A default
      -- that differs at each call (a random id) never matches: such a column needs the setting.
      select string_agg(format('%s as %I', coalesce(pg_get_expr(d.adbin, d.adrelid), 'null'), a.attname), ', ')
        into v_defaults
        from pg_attribute a
        left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
       where a.attrelid = tg_relid and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
         and a.attname::pg_catalog.text = any (v_guarded);
      if v_defaults is not null then
        execute 'select to_jsonb(jsonb_populate_record($1, to_jsonb(guard_defaults))) from (select '
          || v_defaults || ') guard_defaults'
          into v_default
          using new;
        if v_new is distinct from v_default - v_generated then
          raise exception 'DOCUMENT_SYSTEM_COLUMN';
        end if;
      end if;
    end if;
    return new;
  end if;

  -- Both parents exist, so a line that names two of them was moved.
  if cardinality(v_parents) > 1 then
    raise exception 'DOCUMENT_PARENT';
  end if;
  if v_status = 'draft' then
    if not v_write and exists (
      select 1 from unnest(v_guarded) c where v_new -> c is distinct from v_old -> c
    ) then
      raise exception 'DOCUMENT_SYSTEM_COLUMN';
    end if;
  elsif v_status = 'posted' then
    if (v_new - v_operational - array['version', 'updated_at', 'updated_by'])::pg_catalog.text
       <> (v_old - v_operational - array['version', 'updated_at', 'updated_by'])::pg_catalog.text then
      raise exception 'DOCUMENT_POSTED';
    end if;
    if not v_write and exists (
      select 1 from unnest(v_operational) c where v_new -> c is distinct from v_old -> c
    ) then
      raise exception 'DOCUMENT_SYSTEM_COLUMN';
    end if;
  elsif v_new::pg_catalog.text <> v_old::pg_catalog.text then
    raise exception 'DOCUMENT_POSTED';
  end if;
  return new;
end
$fn$;
