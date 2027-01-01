-- The sweep over the stored states reads what it needs and no more (keeper's repairs 66). Additive; the body
-- of `billing_advance` of 5991 is replaced, its name, arguments, columns, rights and answers stay. Only how
-- the workspaces are found changes:
--
-- 1. First those whose state may have changed (`cand`), then the state of those. PostgreSQL counts a repeated
--    call of a function in a join as free, so it asked for the state of every workspace first.
-- 2. Which workspaces have a trial, or a cancelled subscription and no current one, is read in one pass over
--    `auth.subscription` and not by up to two lookups for each workspace. They are the same workspaces.
--
-- `due` asks for the same once more, of the rows it locks: of one that somebody else changed since the
-- statement began, `tenant_billing` and `tenants` count as they are now and the rest as it was, as before.
create or replace function platform_api.billing_advance(p_limit pg_catalog.int4)
returns table (
  tenant_id pg_catalog.uuid,
  from_state pg_catalog.text,
  to_state pg_catalog.text
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
begin
  if p_limit is null or p_limit < 0 then
    raise exception 'INVALID_LIMIT';
  end if;
  return query
  with cand as materialized (
    select b.tenant_id as id, u.id is not null as by_subscription
      from platform.tenant_billing b
      join platform.tenants t on t.id = b.tenant_id
      left join (select x.reference_id as id
                   from auth.subscription x
                  group by x.reference_id
                 having bool_or(x.status = 'trialing')
                     or (bool_or(x.status = 'canceled')
                         and not bool_or(x.status in ('active', 'past_due')))) u on u.id = b.tenant_id
     where b.state <> 'active' or b.past_due_since is not null or b.trial_ends_at is not null
        or t.status = 'closed' or u.id is not null
  ),
  due as (
    select b.tenant_id as id, b.state as was, s.state as now_state, t.status as status,
           s.close_at as close_at,
           least(now(), coalesce(
             case s.state
               when 'past_due' then b.past_due_since
               when 'restricted' then s.restricted_at
               when 'shut' then s.shut_at
               when 'closed' then coalesce(s.close_at, t.closed_at)
             end,
             now())) as since
      from cand k
      join platform.tenant_billing b on b.tenant_id = k.id
      join platform.tenants t on t.id = k.id
      cross join lateral platform_api.billing_state(k.id) s
     where (b.state <> 'active' or b.past_due_since is not null or b.trial_ends_at is not null
            or t.status = 'closed' or k.by_subscription)
       and s.state <> b.state
     order by b.tenant_id
     limit p_limit
     for update of b, t skip locked
  ),
  stored as (
    update platform.tenant_billing b
       set state = d.now_state, state_since = d.since
      from due d
     where b.tenant_id = d.id
    returning b.tenant_id
  ),
  closed as (
    update platform.tenants t
       set status = 'closed', closed_at = now()
      from due d
     where t.id = d.id and d.now_state = 'closed' and d.close_at is not null
       and t.status = 'active'
    returning t.id
  )
  select d.id, d.was, d.now_state from due d order by d.id;
end;
$$;
