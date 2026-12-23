-- An act of a version that a limit refused (track TAB3, design part 43, 7.5). The two functions are
-- made as docs/HOWTO.md, "How to add a definer function", says: pg_temp last, every type
-- schema-qualified, granted by name.

-- The code of the limit for which the winner that is watched has to go back. Null: nothing asks for
-- it. The first code stays; the return itself is a later move of a process of the staff side.
alter table platform.experiments
  add column return_wanted text,
  add constraint experiments_return_wanted_len check (char_length(return_wanted) between 1 and 80);

-- As before (4303), and `return_wanted` as the last column, which `create or replace` cannot add: so
-- the function is dropped and created again in this one transaction, with its settings and grants.
drop function platform_api.experiments_open();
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
  rev pg_catalog.int4,
  return_wanted pg_catalog.text
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select e.id, e.kind, e.subject, e.state, e.delivery, e.watched_by, e.versions, e.stages, e.goals,
         e.winner, e.intake_until, e.watched_until, e.limits_rev, e.waived, e.rev, e.return_wanted
    from platform.experiments e
   where e.state in ('running', 'waits', 'watching')
   order by e.id
$fn$;

-- Counts one refused act of version `p_version` under today (UTC), and for a `never` limit makes
-- sure in the same transaction that the version of a platform test is not given out again. Answers
-- `counted`, `dropped` or `return_wanted`.
--
-- With `p_tenant` it only counts: the tenant's process moves its own test. Without `p_test` the act
-- belongs to no test and stands under the tenant's id, or under the nil uuid for the platform. A
-- touch never counts on another owner's row (`TEST_TAKEN`). As in `experiment_index_put` (4303) a
-- test id the index does not know is trusted, because the index row may be late.
--
-- `p_never` comes from the caller, because the limits stand in code. A caller that lies about it
-- brings back the version in use, which is always allowed, and nothing else. For the same reason
-- the test is found by its id alone: the drop does not wait for a kind that is spelled right.
--
-- What moves a test is `touchEffect` of packages/experiment-rules/src/policy.ts, said a second time
-- because the client role cannot run TypeScript here; packages/server-admin/test/experiments/
-- touch-parity.test.ts compares the two. A version the test does not have is only counted.
--
-- Locks: the tenant's row, or the test's row; then the touch's row; nothing after. The lock on the
-- tenant holds off only its deletion, so no touch outlives it.
create function platform_api.experiment_touch(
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
  elsif p_never then
    select e.* into v_test from platform.experiments e where e.id = p_test for update;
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

revoke all on function platform_api.experiments_open() from public;
revoke all on function platform_api.experiment_touch(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.bool,
  pg_catalog.uuid
) from public;
grant execute on function platform_api.experiments_open() to erp_client, erp_admin;
grant execute on function platform_api.experiment_touch(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.bool,
  pg_catalog.uuid
) to erp_client, erp_admin;
