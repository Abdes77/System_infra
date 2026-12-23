-- Tests with real visitors, companies or cases (track TAB1, docs/design/part-43.md 7.5): what a
-- tenant's process may do with the tests of the platform. erp_client holds no right on the tables
-- of 4300 and reaches them only through the four functions below (docs/HOWTO.md, "How to add a
-- definer function": pg_temp last, every type schema-qualified, granted by name). They trust the
-- caller with ids (docs/contracts/tenancy.md §3), take no table or column name, and none of them
-- writes a limit, a mode, a goal or a content.

-- Every open test of the platform, by id. It holds no data of a tenant.
create function platform_api.experiments_open()
returns table (
  id pg_catalog.uuid,
  kind pg_catalog.text,
  subject pg_catalog.text,
  state pg_catalog.text,
  delivery pg_catalog.text,
  watched_by pg_catalog.text,
  versions pg_catalog.jsonb,
  stages pg_catalog.jsonb,
  goals pg_catalog.jsonb,
  winner pg_catalog.text,
  intake_until pg_catalog.timestamptz,
  watched_until pg_catalog.timestamptz,
  limits_rev pg_catalog.int4,
  waived pg_catalog.text[],
  rev pg_catalog.int4
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select e.id, e.kind, e.subject, e.state, e.delivery, e.watched_by, e.versions, e.stages, e.goals,
         e.winner, e.intake_until, e.watched_until, e.limits_rev, e.waived, e.rev
    from platform.experiments e
   where e.state in ('running', 'waits', 'watching')
   order by e.id
$fn$;

-- Notes which version a unit of a platform test got and answers the stored row, which always wins
-- over what was drawn. `added`: this call stored it. No row: the test is not open, or it takes no
-- new units and this one has no row. `p_before` is the unit this one was until now (the visitor
-- who became the person `p_user`): the person keeps the visitor's version and counts instead of
-- the visitor, also after the last day of intake. The clock is the database's.
--
-- Two calls at once: the primary key settles two inserts of one unit (the second waits for the
-- first, then finds its row), the lock on the visitor's row settles two takeovers. A call locks
-- the visitor first and inserts second, and after its insert it waits for nothing more, so calls
-- do not wait for each other in a circle. That holds for one call per transaction. The test's own
-- row is not locked on purpose: staff's moves and the reading of results would wait for visitors.
-- So a unit noted in the very moment its test ends may still get its row.
create function platform_api.experiment_unit_note(
  p_test pg_catalog.uuid,
  p_unit pg_catalog.text,
  p_before pg_catalog.text,
  p_version pg_catalog.text,
  p_stage pg_catalog.int4,
  p_share pg_catalog.int4,
  p_user pg_catalog.uuid
)
returns table (
  version pg_catalog.text,
  stage pg_catalog.int4,
  share pg_catalog.int4,
  counted pg_catalog.bool,
  seen_at pg_catalog.timestamptz,
  added pg_catalog.bool
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_test platform.experiments;
  v_visitor platform.experiment_units;
  v_added pg_catalog.bool;
begin
  select e.* into v_test from platform.experiments e
   where e.id = p_test and e.state in ('running', 'waits', 'watching');
  if not found then
    return;
  end if;

  -- 1. A unit that has a row keeps it.
  return query
    select u.version, u.stage, u.share, u.counted, u.seen_at, false
      from platform.experiment_units u where u.test_id = p_test and u.unit = p_unit;
  if found then
    return;
  end if;

  -- 2. The visitor's version goes over to the person.
  if p_before is not null then
    if p_user is null then
      raise exception 'USER_REQUIRED';
    end if;
    select b.* into v_visitor from platform.experiment_units b
     where b.test_id = p_test and b.unit = p_before
       for update;
    if found then
      -- This call may have waited for the lock: the test and the unit are read again.
      select e.* into v_test from platform.experiments e
       where e.id = p_test and e.state in ('running', 'waits', 'watching');
      if not found then
        return;
      end if;
      return query
        select u.version, u.stage, u.share, u.counted, u.seen_at, false
          from platform.experiment_units u where u.test_id = p_test and u.unit = p_unit;
      if found then
        return;
      end if;
      if v_visitor.user_id is null then
        if (char_length(p_unit) between 1 and 120) is not true then
          raise exception 'INVALID_UNIT';
        end if;
        insert into platform.experiment_units (
          test_id, unit, version, stage, share, counted, user_id, seen_at, goals_done, due_at
        ) values (
          p_test, p_unit, v_visitor.version, v_visitor.stage, v_visitor.share, v_visitor.counted,
          p_user, v_visitor.seen_at, v_visitor.goals_done, v_visitor.due_at
        ) on conflict do nothing;
        v_added := found;
        -- Only then the visitor stops counting: one person counts once.
        if v_added then
          update platform.experiment_units b
             set user_id = p_user, counted = false, due_at = null
           where b.test_id = p_test and b.unit = p_before;
        end if;
        return query
          select u.version, u.stage, u.share, u.counted, u.seen_at, v_added
            from platform.experiment_units u where u.test_id = p_test and u.unit = p_unit;
        return;
      end if;
    end if;
  end if;

  -- 3. A new unit: only while the test takes them, and only what the test can draw.
  if v_test.state = 'waits'
    or (v_test.state = 'running' and now() >= v_test.intake_until)
  then
    return;
  end if;
  if p_share is null or p_share <= 0 or not exists (
    select 1 from jsonb_array_elements(v_test.stages) s(item)
     where s.item -> 'no' = to_jsonb(p_stage)
       and s.item -> 'shares' -> p_version = to_jsonb(p_share)
  ) then
    raise exception 'INVALID_DRAW';
  end if;
  if (char_length(p_unit) between 1 and 120) is not true then
    raise exception 'INVALID_UNIT';
  end if;

  -- 4. Stored, unless another call was first; then its row is the answer.
  insert into platform.experiment_units (
    test_id, unit, version, stage, share, user_id, seen_at, due_at
  ) values (
    p_test, p_unit, p_version, p_stage, p_share, p_user, now(),
    now() + (
      select min((g.item ->> 'afterHours')::pg_catalog.float8)
        from jsonb_array_elements(v_test.goals) g(item)
    ) * '1 hour'::pg_catalog.interval
  ) on conflict do nothing;
  v_added := found;
  return query
    select u.version, u.stage, u.share, u.counted, u.seen_at, v_added
      from platform.experiment_units u where u.test_id = p_test and u.unit = p_unit;
end
$fn$;

-- Writes the row by which staff find a test of a tenant: true when written, false when the stored
-- row has the same or a higher `rev`. `TENANT_NOT_FOUND`: no such tenant (a closed one is known).
-- `TEST_TAKEN`: the index holds this test under another tenant.
--
-- What this guarantees, and no more: a pair of tenant and test that does not belong together is
-- refused, so one wrong id changes nothing of anybody. A pair that does belong together is
-- trusted, and so is a test id the index does not know, as every function of `platform_api`
-- trusts the server with ids (docs/contracts/tenancy.md §3): this function cannot look into a
-- tenant. Therefore the row is a signpost for staff, never the truth about a test; whoever acts on
-- a test reads the tenant's own rows. How far `rev` may jump is not limited.
create function platform_api.experiment_index_put(
  p_tenant pg_catalog.uuid,
  p_test pg_catalog.uuid,
  p_kind pg_catalog.text,
  p_state pg_catalog.text,
  p_outcome pg_catalog.text,
  p_rev pg_catalog.int4
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  -- The lock holds off only the deletion of the tenant.
  perform 1 from platform.tenants t where t.id = p_tenant for key share;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  -- Without a named key both unique keys of the table settle two first writes at once.
  insert into platform.experiment_index (tenant_id, test_id, kind, state, outcome, rev)
  values (p_tenant, p_test, p_kind, p_state, p_outcome, p_rev)
  on conflict do nothing;
  if found then
    return true;
  end if;
  update platform.experiment_index i
     set kind = p_kind, state = p_state, outcome = p_outcome, rev = p_rev, updated_at = now()
   where i.tenant_id = p_tenant and i.test_id = p_test and i.rev < p_rev;
  if found then
    return true;
  end if;
  perform 1 from platform.experiment_index i where i.test_id = p_test and i.tenant_id <> p_tenant;
  if found then
    raise exception 'TEST_TAKEN';
  end if;
  return false;
end
$fn$;

-- Whether testing is switched off for this kind and, when one is given, this tenant: yes or no,
-- never which switch, why or by whom.
create function platform_api.experiment_off(p_kind pg_catalog.text, p_tenant pg_catalog.uuid)
returns pg_catalog.bool
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select exists (
    select 1 from platform.experiment_switches s
     where s.off
       and s.scope in ('all', 'kind:' || p_kind, 'tenant:' || p_tenant::pg_catalog.text)
  )
$fn$;

revoke all on function platform_api.experiments_open() from public;
revoke all on function platform_api.experiment_unit_note(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.int4,
  pg_catalog.int4, pg_catalog.uuid
) from public;
revoke all on function platform_api.experiment_index_put(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text,
  pg_catalog.int4
) from public;
revoke all on function platform_api.experiment_off(pg_catalog.text, pg_catalog.uuid) from public;
grant execute on function platform_api.experiments_open() to erp_client, erp_admin;
grant execute on function platform_api.experiment_unit_note(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.int4,
  pg_catalog.int4, pg_catalog.uuid
) to erp_client, erp_admin;
grant execute on function platform_api.experiment_index_put(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text,
  pg_catalog.int4
) to erp_client, erp_admin;
grant execute on function platform_api.experiment_off(pg_catalog.text, pg_catalog.uuid)
  to erp_client, erp_admin;
