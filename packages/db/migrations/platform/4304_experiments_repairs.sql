-- Repairs of 4300 and 4303 after an independent review (track TAB1, step TAB1S08c). The same for a
-- tenant's own tests: 4305.

-- Nobody but the owner of the table deletes a test. A program that could delete a started test could
-- insert it again with the same id and other content, past the guard below.
revoke delete on platform.experiments from erp_admin;

-- As before (4300), and also: the id of a started test stays, because its units and events name the
-- test by id only, and a test that ended stays ended.
create or replace function platform.experiments_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if old.started_at is null then
    return new;
  end if;
  if new.id is distinct from old.id
    or new.kind is distinct from old.kind
    or new.subject is distinct from old.subject
    or new.goals is distinct from old.goals
    or new.key is distinct from old.key
    or new.started_at is distinct from old.started_at
    or (
      select jsonb_agg(
               case jsonb_typeof(v.item)
                 when 'object' then v.item - 'droppedAt' - 'dropCode'
                 else v.item
               end
               order by v.place)
        from jsonb_array_elements(
               case jsonb_typeof(new.versions) when 'array' then new.versions end
             ) with ordinality v(item, place)
    ) is distinct from (
      select jsonb_agg(
               case jsonb_typeof(v.item)
                 when 'object' then v.item - 'droppedAt' - 'dropCode'
                 else v.item
               end
               order by v.place)
        from jsonb_array_elements(
               case jsonb_typeof(old.versions) when 'array' then old.versions end
             ) with ordinality v(item, place)
    )
  then
    raise exception 'test % has started: what it tests cannot be changed', old.id
      using errcode = 'restrict_violation';
  end if;
  if old.state = 'ended' and new.state is distinct from old.state then
    raise exception 'test % has ended: it does not begin again', old.id
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$fn$;

-- As before (4303), but for one condition: a visitor whose row names the person already, because it
-- was noted with the person's id, is taken over like one that names nobody, as long as the visitor
-- still counts. Before, that person was drawn anew and stood in the figures twice. Another person
-- with the same visitor, and a second unit of the same person, are drawn anew as before: after a
-- takeover the visitor no longer counts.
--
-- Two calls at once: 4303 says what holds. A visitor's row that another call has not committed yet
-- is not there for this one, so a person noted in that moment is drawn as if they had come first.
create or replace function platform_api.experiment_unit_note(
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
      -- The visitor may have been noted with this very person already and still count.
      if v_visitor.user_id is null or (v_visitor.user_id = p_user and v_visitor.counted) then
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
revoke all on function platform_api.experiment_unit_note(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.int4,
  pg_catalog.int4, pg_catalog.uuid
) from public;
grant execute on function platform_api.experiment_unit_note(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.int4,
  pg_catalog.int4, pg_catalog.uuid
) to erp_client, erp_admin;
