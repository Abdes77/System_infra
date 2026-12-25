-- Guards of posted documents (part 15, design D5 and 3.2; track T15D). Three trigger functions,
-- attached per table by the migration that creates the table: `document_guard` on a document table
-- (an invoice), `document_line_guard` on the tables of its lines, `period_guard` on a dated table
-- without a draft state (a payment). They hold whatever the application does; the record store
-- gives the readable answers before them.
--
-- A refusal is SQLSTATE P0001 with the code as the whole message: DOCUMENT_DELETE,
-- DOCUMENT_TRANSITION, DOCUMENT_SYSTEM_COLUMN, DOCUMENT_POSTED, DOCUMENT_PARENT, PERIOD_LOCKED.
-- A trigger whose arguments do not fit its table refuses every write with a sentence that says so,
-- because a misspelt column would otherwise go unguarded.
--
-- Rules the three functions share:
--   - They are `security invoker`: `current_user` is the role that writes. The owner
--     (`erp_migrator`: tenant_fn.purge_tenant, tenant_fn.restore_swap, migrations) passes at once.
--     The queries behind `on delete cascade`, `on update cascade` and `set null` of a foreign key
--     run as the table's owner too and would pass: a guarded table never has such a foreign key.
--   - A new row of another tenant than the current one is left to row security, which refuses it
--     with 42501 after the trigger.
--   - The app roles hold no USAGE on schema tenant_fn, so a trigger cannot call a helper function
--     here: the period rule stands in `document_guard` and in `period_guard`.
--   - "The setting" is `erp.document_write` = `on`, set for its transaction by the system's own
--     writes. It guards against mistakes; it is not a permission.
--   - Rows are compared through their JSON. The text of a floating-point number there follows the
--     session's `extra_float_digits`, so the comparing functions fix it at its exact form: else a
--     session with fewer digits could change a posted number unseen. A `json` column (not `jsonb`)
--     is compared by its content, without the order of its keys.
--   - A generated column has no value yet in a `before` trigger and is computed from guarded
--     columns, so it is never compared.
--
-- The period rule, and why it holds for two transactions at once. A posting first locks the row of
-- its legal entity `for key share` and reads tenant.period_locks in a LATER statement. Whoever
-- locks a period takes the entity's row `for update` first. So the two wait for each other: either
-- the posting commits first and the period closes over it, or the lock commits first and the later
-- statement, which has a snapshot of its own under READ COMMITTED, sees it. Two postings do not
-- wait for each other. Under REPEATABLE READ and SERIALIZABLE that statement would read the
-- snapshot from before the wait and miss the lock, so there the period counts as locked.

-- Arguments: area, date column, entity column, system columns, operational columns. The two lists
-- are comma lists without spaces; an operational column is a system column that may still change
-- after posting. `status`, `number`, `posted_at` and `deleted_at` are fixed names. After posting
-- every column that is not operational is fixed, one added later and named nowhere included.
create function tenant_fn.document_guard() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
set extra_float_digits = 1
as $fn$
declare
  v_tenant pg_catalog.uuid;
  v_system pg_catalog.text[];
  v_operational pg_catalog.text[];
  v_may_write pg_catalog.bool;
  v_old pg_catalog.jsonb;
  v_new pg_catalog.jsonb;
  v_free pg_catalog.text[];
  v_list pg_catalog.text;
  v_defaults pg_catalog.jsonb;
  v_changed pg_catalog.text[];
  v_entity pg_catalog.uuid;
  v_day pg_catalog.date;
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
  v_tenant := nullif(current_setting('app.tenant_id', true), '')::pg_catalog.uuid;
  if new.tenant_id is distinct from v_tenant then
    return new;
  end if;

  v_new := to_jsonb(new);
  v_system := string_to_array(tg_argv[3], ',');
  v_operational := string_to_array(tg_argv[4], ',');
  if tg_nargs <> 5 or not v_operational <@ v_system
     or not v_new ?& (v_system || tg_argv[1] || tg_argv[2]
                      || array['status', 'number', 'posted_at', 'deleted_at']) then
    raise exception 'document_guard: the arguments of the trigger on % do not fit the table', tg_table_name;
  end if;
  v_may_write := coalesce(current_setting('erp.document_write', true), '') = 'on';

  if tg_op = 'INSERT' then
    if v_new ->> 'status' is distinct from 'draft' then
      raise exception 'DOCUMENT_TRANSITION';
    end if;
    if not v_may_write then
      -- The defaults as the catalog has them now, brought to the column types by
      -- jsonb_populate_record; the other columns keep the new row's values.
      select string_agg(format('%s as %I', coalesce(pg_get_expr(d.adbin, d.adrelid), 'null'),
                               a.attname), ', ')
        into v_list
        from pg_attribute a
        left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
       where a.attrelid = tg_relid and a.attnum > 0 and a.attgenerated = ''
         and a.attname::pg_catalog.text = any (v_system) and a.attname <> 'status';
      if v_list is not null then
        execute 'select to_jsonb(d) from (select ' || v_list || ') d' into v_defaults;
        if to_jsonb(jsonb_populate_record(new, v_defaults)) <> v_new then
          raise exception 'DOCUMENT_SYSTEM_COLUMN';
        end if;
      end if;
    end if;
    return new;
  end if;

  v_old := to_jsonb(old);
  v_free := array(select a.attname::pg_catalog.text from pg_attribute a
                   where a.attrelid = tg_relid and a.attnum > 0 and a.attgenerated <> '');
  v_changed := array(select c from unnest(v_system) c
                      where (v_old -> c) is distinct from (v_new -> c) and c <> all (v_free));

  if v_old ->> 'status' = 'draft' then
    if v_new ->> 'status' = 'draft' then
      if cardinality(v_changed) > 0 and not v_may_write then
        raise exception 'DOCUMENT_SYSTEM_COLUMN';
      end if;
      return new;
    end if;
    if v_new ->> 'status' is distinct from 'posted' then
      raise exception 'DOCUMENT_TRANSITION';
    end if;
    if not v_may_write then
      raise exception 'DOCUMENT_SYSTEM_COLUMN';
    end if;
    v_entity := (v_new ->> tg_argv[2])::pg_catalog.uuid;
    v_day := (v_new ->> tg_argv[1])::pg_catalog.date;
    if v_entity is null or v_day is null or v_new ->> 'number' is null
       or v_new ->> 'posted_at' is null or v_new ->> 'deleted_at' is not null then
      raise exception 'DOCUMENT_TRANSITION';
    end if;
    -- The period rule (see the head of this file).
    if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
      raise exception 'PERIOD_LOCKED';
    end if;
    perform 1 from tenant.legal_entities e
      where e.tenant_id = v_tenant and e.id = v_entity
        for key share;
    if not found then
      raise exception 'DOCUMENT_TRANSITION';
    end if;
    if exists (
      select from tenant.period_locks p
       where p.tenant_id = v_tenant and p.legal_entity_id = v_entity
         and p.area in (tg_argv[0], 'all') and p.locked_through >= v_day
    ) then
      raise exception 'PERIOD_LOCKED';
    end if;
    return new;
  end if;

  -- Posted, reversed, or a state no app role can have written: fixed. The rows are compared as
  -- text, so 1.0 written as 1.00 is a change too.
  v_free := v_free || v_operational || array['status', 'version', 'updated_at', 'updated_by'];
  if (v_old - v_free)::pg_catalog.text <> (v_new - v_free)::pg_catalog.text then
    raise exception 'DOCUMENT_POSTED';
  end if;
  if not v_may_write
     and (cardinality(v_changed) > 0 or v_old -> 'status' <> v_new -> 'status') then
    raise exception 'DOCUMENT_SYSTEM_COLUMN';
  end if;
  if v_old -> 'status' <> v_new -> 'status'
     and not (v_old ->> 'status' = 'posted' and v_new ->> 'status' is not distinct from 'reversed') then
    raise exception 'DOCUMENT_TRANSITION';
  end if;
  return new;
end
$fn$;

-- Arguments: parent table (in schema tenant, with `id` and `status`), parent column, system columns
-- (a comma list without spaces). A line is written only while every document it belongs or belonged
-- to is a draft. The document's row is locked `for share`: a line write waits for a posting that is
-- under way and is then refused, and a posting waits for the line writes that came before it. A
-- draft that is deleted softly is still a parent, so its lines can be deleted with it.
create function tenant_fn.document_line_guard() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
set extra_float_digits = 1
as $fn$
declare
  v_tenant pg_catalog.uuid;
  v_system pg_catalog.text[];
  v_old pg_catalog.jsonb;
  v_new pg_catalog.jsonb;
  v_parents pg_catalog.uuid[];
  v_status pg_catalog.text;
  v_found pg_catalog.int4 := 0;
  v_closed pg_catalog.bool := false;
  v_list pg_catalog.text;
  v_defaults pg_catalog.jsonb;
  v_wrong pg_catalog.bool := false;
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
  v_tenant := nullif(current_setting('app.tenant_id', true), '')::pg_catalog.uuid;
  if new.tenant_id is distinct from v_tenant then
    return new;
  end if;

  v_new := to_jsonb(new);
  v_system := string_to_array(tg_argv[2], ',');
  if tg_nargs <> 3 or not v_new ?& (v_system || tg_argv[1]) then
    raise exception 'document_line_guard: the arguments of the trigger on % do not fit the table', tg_table_name;
  end if;

  v_parents := array[(v_new ->> tg_argv[1])::pg_catalog.uuid];
  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    if v_old -> tg_argv[1] <> v_new -> tg_argv[1] then
      v_parents := v_parents || (v_old ->> tg_argv[1])::pg_catalog.uuid;
    end if;
  end if;
  for v_status in
    execute format('select d.status::pg_catalog.text from tenant.%I d'
                   || ' where d.tenant_id = $1 and d.id = any ($2) order by d.id for share',
                   tg_argv[0])
      using v_tenant, v_parents
  loop
    v_found := v_found + 1;
    v_closed := v_closed or v_status is distinct from 'draft';
  end loop;
  if v_found <> cardinality(v_parents) then
    raise exception 'DOCUMENT_PARENT';
  end if;
  if v_closed then
    raise exception 'DOCUMENT_POSTED';
  end if;

  if coalesce(current_setting('erp.document_write', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- The catalog's defaults, as in document_guard.
    select string_agg(format('%s as %I', coalesce(pg_get_expr(d.adbin, d.adrelid), 'null'),
                             a.attname), ', ')
      into v_list
      from pg_attribute a
      left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where a.attrelid = tg_relid and a.attnum > 0 and a.attgenerated = ''
       and a.attname::pg_catalog.text = any (v_system);
    if v_list is not null then
      execute 'select to_jsonb(d) from (select ' || v_list || ') d' into v_defaults;
      v_wrong := to_jsonb(jsonb_populate_record(new, v_defaults)) <> v_new;
    end if;
  else
    v_wrong := exists (
      select from unnest(v_system) c
       where (v_old -> c) is distinct from (v_new -> c)
         and not exists (
           select from pg_attribute a
            where a.attrelid = tg_relid and a.attgenerated <> ''
              and a.attname::pg_catalog.text = c
         )
    );
  end if;
  if v_wrong then
    raise exception 'DOCUMENT_SYSTEM_COLUMN';
  end if;
  return new;
end
$fn$;

-- Arguments: area, date column, entity column. The day of the new row, and on an update of the old
-- row too, must be in an open period of its legal entity; a row without a date or an entity is
-- refused. The entities are locked in the order of their ids. The trigger is made `before insert or
-- update`: whether a row may be deleted is the table's grant.
create function tenant_fn.period_guard() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_tenant pg_catalog.uuid;
  v_rows pg_catalog.jsonb[];
  v_entity pg_catalog.uuid;
  v_day pg_catalog.date;
begin
  if current_user = 'erp_migrator' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  v_tenant := nullif(current_setting('app.tenant_id', true), '')::pg_catalog.uuid;
  if tg_op <> 'DELETE' and new.tenant_id is distinct from v_tenant then
    return new;
  end if;
  v_rows := case tg_op when 'INSERT' then array[to_jsonb(new)]
                       when 'UPDATE' then array[to_jsonb(new), to_jsonb(old)]
                       else array[to_jsonb(old)] end;
  if tg_nargs <> 3 or not v_rows[1] ?& array[tg_argv[1], tg_argv[2]] then
    raise exception 'period_guard: the arguments of the trigger on % do not fit the table', tg_table_name;
  end if;
  -- The period rule (see the head of this file).
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception 'PERIOD_LOCKED';
  end if;
  for v_entity, v_day in
    select distinct (r ->> tg_argv[2])::pg_catalog.uuid, (r ->> tg_argv[1])::pg_catalog.date
      from unnest(v_rows) r
     order by 1, 2
  loop
    if v_entity is null or v_day is null then
      raise exception 'PERIOD_LOCKED';
    end if;
    perform 1 from tenant.legal_entities e
      where e.tenant_id = v_tenant and e.id = v_entity
        for key share;
    if not found then
      raise exception 'PERIOD_LOCKED';
    end if;
    if exists (
      select from tenant.period_locks p
       where p.tenant_id = v_tenant and p.legal_entity_id = v_entity
         and p.area in (tg_argv[0], 'all') and p.locked_through >= v_day
    ) then
      raise exception 'PERIOD_LOCKED';
    end if;
  end loop;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$fn$;
