-- Repair of 4323 (track TAB3, step TAB3S13). A touch without a tenant took the id of a tenant's test,
-- or of a tenant, and counted under it as one of the platform; the tenant's own count for the same
-- kind, version, code and day was then refused (`TEST_TAKEN`). Now such a touch is refused itself, but
-- only after the id was looked for among the platform's tests. An id that neither they nor the index
-- know is trusted as before, because the index row may be late. Nothing else changes: what 4323 says
-- of the function holds.
create or replace function platform_api.experiment_touch(
  p_kind pg_catalog.text,
  p_test pg_catalog.uuid,
  p_version pg_catalog.text,
  p_code pg_catalog.text,
  p_never pg_catalog.bool,
  p_tenant pg_catalog.uuid
)
returns pg_catalog.text
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_nil pg_catalog.uuid := '00000000-0000-0000-0000-000000000000';
  v_test platform.experiments;
  v_version pg_catalog.jsonb;
  v_last pg_catalog.jsonb;
  v_now pg_catalog.timestamptz;
  v_at pg_catalog.text;
begin
  if (
    char_length(p_kind) <= 80 and p_kind ~ '^[a-z][a-z0-9_.:]*$'
    and char_length(p_code) between 1 and 80
    and p_version in ('a', 'b', 'c', 'd')
    and p_never is not null
  ) is not true then
    raise exception 'INVALID_TOUCH';
  end if;

  if p_tenant is not null then
    perform 1 from platform.tenants t where t.id = p_tenant for key share;
    if not found then
      raise exception 'TENANT_NOT_FOUND';
    end if;
    -- The nil uuid and the id of a tenant are the names of acts without a test.
    if p_test = v_nil
      or exists (select 1 from platform.experiments e where e.id = p_test)
      or exists (
        select 1 from platform.experiment_index i
         where i.test_id = p_test and i.tenant_id <> p_tenant)
      or exists (select 1 from platform.tenants t where t.id = p_test and t.id <> p_tenant)
    then
      raise exception 'TEST_TAKEN';
    end if;
  else
    if p_never then
      select e.* into v_test from platform.experiments e where e.id = p_test for update;
    end if;
    -- First among the platform's tests: a wrong index row never stops the brake of one of them.
    if p_test is not null
      and not exists (select 1 from platform.experiments e where e.id = p_test)
      and (
        exists (select 1 from platform.experiment_index i where i.test_id = p_test)
        or exists (select 1 from platform.tenants t where t.id = p_test))
    then
      raise exception 'TEST_TAKEN';
    end if;
  end if;

  -- After the locks: this call may have waited, and `now()` is when it began.
  v_now := date_trunc('milliseconds', clock_timestamp());
  insert into platform.experiment_touches as x (
    kind, test_id, version, code, day, tenant_id, count, last_at
  ) values (
    p_kind, coalesce(p_test, p_tenant, v_nil), p_version, p_code,
    timezone('UTC', v_now)::pg_catalog.date, p_tenant, 1, v_now
  )
  on conflict (kind, test_id, version, code, day) do update
     set count = x.count + 1, last_at = greatest(x.last_at, excluded.last_at)
   where x.tenant_id is not distinct from excluded.tenant_id;
  if not found then
    raise exception 'TEST_TAKEN';
  end if;

  select v.item into v_version
    from jsonb_array_elements(v_test.versions) v(item)
   where v.item ->> 'key' = p_version;
  -- Also when no test was locked: every condition is null then.
  if (
    v_test.state in ('running', 'waits', 'watching')
    and v_test.watched_by = 'engine'
    and p_version <> 'a'
    and v_version is not null
  ) is not true then
    return 'counted';
  end if;

  if v_test.state = 'watching' then
    if p_version is distinct from v_test.winner then
      return 'counted';
    end if;
    if v_test.return_wanted is null then
      update platform.experiments e
         set return_wanted = p_code, rev = e.rev + 1, updated_at = v_now
       where e.id = p_test;
      insert into platform.experiment_events (id, test_id, event, detail, origin, at)
      values (
        gen_random_uuid(), p_test, 'return_wanted',
        jsonb_build_object('rev', v_test.rev + 1, 'version', p_version, 'code', p_code),
        'watch', v_now
      );
    end if;
    return 'return_wanted';
  end if;

  if v_version ->> 'droppedAt' is not null then
    return 'counted';
  end if;
  v_last := v_test.stages -> -1;
  -- The stage before was written with the clock of a process, which may be ahead of this one: a
  -- stage never begins before the one it follows.
  v_now := greatest(v_now, (v_last ->> 'from')::pg_catalog.timestamptz);
  v_at := to_char(timezone('UTC', v_now), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  update platform.experiments e
     set versions = (
           select jsonb_agg(
                    case when v.item ->> 'key' = p_version
                      then v.item || jsonb_build_object('droppedAt', v_at, 'dropCode', p_code)
                      else v.item
                    end
                    order by v.place)
             from jsonb_array_elements(v_test.versions) with ordinality v(item, place)
         ),
         stages = v_test.stages || jsonb_build_object(
           'no', (v_last ->> 'no')::pg_catalog.int4 + 1,
           'from', v_at,
           'shares', (v_last -> 'shares') || jsonb_build_object(
             'a', coalesce((v_last -> 'shares' ->> 'a')::pg_catalog.int4, 0)
                  + coalesce((v_last -> 'shares' ->> p_version)::pg_catalog.int4, 0),
             p_version, 0
           )
         ),
         rev = e.rev + 1,
         updated_at = v_now
   where e.id = p_test;
  insert into platform.experiment_events (id, test_id, event, detail, origin, at)
  values (
    gen_random_uuid(), p_test, 'dropped',
    jsonb_build_object(
      'rev', v_test.rev + 1, 'stage', (v_last ->> 'no')::pg_catalog.int4 + 1,
      'version', p_version, 'code', p_code
    ),
    'watch', v_now
  );
  return 'dropped';
end
$fn$;

revoke all on function platform_api.experiment_touch(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.bool,
  pg_catalog.uuid
) from public;
grant execute on function platform_api.experiment_touch(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.bool,
  pg_catalog.uuid
) to erp_client, erp_admin;
