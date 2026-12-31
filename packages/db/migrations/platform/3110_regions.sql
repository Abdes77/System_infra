-- Regions are data (docs/design/part-31.md 2.15 and 3.3, track TS7B, step TS7BS01, requirement
-- Q31.40): the regions the platform knows, the region a signup's workspace will live in, and the
-- four functions the code needs. Only `eu` is open, so nothing changes for anybody yet.
--   * `platform.regions`: a region, the region whose deployment serves it, whether new workspaces
--     may choose it, and the hosting region of its deployment (null: it has none of its own).
--   * `platform.signups.region`: written by `signup_set_region` only.
--   * `regions_open`, `signup_set_region`, `sweep_region_tenants`, `billing_notices_claim_region`.
-- The index the sweep of a region reads is `3112_tenants_region_idx.sql`: an existing table gets
-- its index outside a transaction, so in a file of its own.
-- Every function of `platform_api`: security definer, `pg_temp` last in its search_path, every
-- table and type named with its schema, executable by `erp_client` and `erp_admin` by name only.

create table platform.regions (
  id text primary key check (id ~ '^[a-z]{2,8}$'),
  serving_region text not null references platform.regions (id),
  open boolean not null default false,
  hosting_region text check (hosting_region ~ '^[a-z]{3}[0-9]$'),
  created_at timestamptz not null default now()
);

-- `erp_client` has nothing here. `erp_admin` keeps SELECT of the default privileges of 0001; only
-- the migrator opens, closes or adds a region.
revoke insert, update, delete on platform.regions from erp_admin;

insert into platform.regions (id, serving_region, open, hosting_region) values
  ('eu', 'eu', true, 'fra1'),
  ('na', 'na', false, 'iad1'),
  ('ca', 'na', false, null);

-- No foreign key: `signup_set_region` checks the region it writes.
alter table platform.signups add column region text not null default 'eu';

-- The region whose deployment serves `p_region`; a region without a row serves itself. A helper
-- of the functions below: no app role may execute it.
create or replace function platform.serving_region(p_region pg_catalog.text)
returns pg_catalog.text
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $$
  select coalesce(
    (select r.serving_region from platform.regions r where r.id = p_region),
    p_region)
$$;

revoke all on function platform.serving_region(pg_catalog.text) from public;

-- The regions a new workspace may choose: open and serving themselves, `eu` first, then by id.
create or replace function platform_api.regions_open()
returns table (id pg_catalog.text)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
  select r.id
    from platform.regions r
   where r.open and r.serving_region = r.id
   order by r.id <> 'eu', r.id
$$;

revoke all on function platform_api.regions_open() from public;
grant execute on function platform_api.regions_open() to erp_client, erp_admin;

-- Sets the region of a signup that is not provisioned yet. The signup's row is locked first, as
-- `provision_tenant` locks it: a call during a provisioning waits for it and is then refused.
create or replace function platform_api.signup_set_region(
  p_signup_id pg_catalog.uuid,
  p_region pg_catalog.text
) returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_status pg_catalog.text;
begin
  select s.status into v_status from platform.signups s where s.id = p_signup_id for update;
  if not found then
    raise exception 'SIGNUP_NOT_FOUND';
  end if;
  if v_status = 'provisioned' then
    raise exception 'SIGNUP_PROVISIONED';
  end if;
  if not exists (select 1 from platform.regions r
                  where r.id = p_region and r.open and r.serving_region = r.id) then
    raise exception 'REGION_CLOSED';
  end if;
  update platform.signups s set region = p_region where s.id = p_signup_id;
end;
$$;

revoke all on function platform_api.signup_set_region(pg_catalog.uuid, pg_catalog.text)
  from public;
grant execute on function platform_api.signup_set_region(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;

-- `sweep_tenants` for the tenants `p_region` serves. The region ids it serves are read once, so
-- `serving_region` does not run per tenant; `p_region` is among the ids asked because a region
-- without a row serves itself.
create or replace function platform_api.sweep_region_tenants(
  p_region pg_catalog.text,
  p_after pg_catalog.uuid,
  p_lim pg_catalog.int4
) returns setof pg_catalog.uuid
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_regions pg_catalog.text[];
begin
  if p_lim is null or p_lim < 1 or p_lim > 1000 then
    raise exception 'INVALID_LIMIT';
  end if;
  select array_agg(k.id) into v_regions
    from (select r.id from platform.regions r union select p_region) k
   where platform.serving_region(k.id) = p_region;
  return query
    select t.id from platform.tenants t
     where t.status = 'active' and t.region = any (v_regions)
       and (p_after is null or t.id > p_after)
     order by t.id
     limit p_lim;
end;
$$;

revoke all on function platform_api.sweep_region_tenants(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.int4) from public;
grant execute on function platform_api.sweep_region_tenants(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.int4) to erp_client, erp_admin;

-- `billing_notices_claim` (0644) for the tenants `p_region` serves: the same rows, rules, order
-- and limit, both halves (again, new) limited to those tenants. The old function claims the
-- notices of every tenant, so a deployment would claim, and after three attempts lose, reminders
-- of tenants it may not deliver to. A notice whose tenant is gone belongs to no region and is
-- never claimed again here.
create or replace function platform_api.billing_notices_claim_region(
  p_region pg_catalog.text,
  p_limit pg_catalog.int4
) returns table (
  tenant_id pg_catalog.uuid,
  key pg_catalog.text,
  kind pg_catalog.text
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_again pg_catalog.int4;
  v_regions pg_catalog.text[];
begin
  if p_limit is null or p_limit < 0 then
    raise exception 'INVALID_LIMIT';
  end if;
  if p_limit = 0 then
    return;
  end if;
  select array_agg(k.id) into v_regions
    from (select r.id from platform.regions r union select p_region) k
   where platform.serving_region(k.id) = p_region;

  return query
  with again as (
    select x.tenant_id as id, x.key as k
      from platform.billing_notices x
     where x.sent_at is null and x.attempts < 3
       and x.claimed_at < now() - '1 hour'::pg_catalog.interval
       and exists (select 1 from platform.tenants t
                    where t.id = x.tenant_id and t.region = any (v_regions))
     order by x.claimed_at, x.tenant_id, x.key
     limit p_limit
     for update skip locked
  ),
  bumped as (
    update platform.billing_notices n
       set attempts = n.attempts + 1, claimed_at = now()
      from again a
     where n.tenant_id = a.id and n.key = a.k
    returning n.tenant_id, n.key, n.kind
  )
  select u.tenant_id, u.key, u.kind from bumped u order by u.tenant_id, u.key;
  get diagnostics v_again = row_count;

  return query
  with cand as (
    select b.tenant_id as id, b.state as stored, b.state_since as since,
           b.past_due_since as overdue, s.state as computed, s.trial_ends_at as ends,
           s.reminder_days as reminders,
           coalesce(bp.trial_reminder_days, '{7,1}'::pg_catalog.int4[]) as before_end
      from platform.tenant_billing b
      join platform.tenants t on t.id = b.tenant_id
      cross join lateral platform_api.billing_state(b.tenant_id) s
      left join platform.billing_policy bp on bp.key = s.policy_key
     where t.region = any (v_regions)
       and (b.state <> 'active' or b.past_due_since is not null or b.trial_ends_at is not null
            or exists (select 1 from auth.subscription x
                        where x.reference_id = b.tenant_id and x.status = 'trialing'))
  ),
  due as (
    select c.id,
           'past_due:' || pg_catalog.to_char(pg_catalog.timezone('UTC', c.overdue), 'YYYY-MM-DD')
             || ':d' || r.n::pg_catalog.text as k,
           'payment_failed'::pg_catalog.text as kd,
           r.n = max(r.n) over (partition by c.id) as newest
      from cand c
      cross join lateral (select distinct u.n from unnest(c.reminders) as u(n)) r
     where c.overdue is not null and c.computed in ('past_due', 'restricted', 'shut')
       and r.n >= 0 and c.overdue + r.n * '1 day'::pg_catalog.interval <= now()
    union all
    select c.id,
           'trial:' || pg_catalog.to_char(pg_catalog.timezone('UTC', c.ends), 'YYYY-MM-DD')
             || ':b' || r.n::pg_catalog.text,
           'trial_ending'::pg_catalog.text,
           r.n = min(r.n) over (partition by c.id)
      from cand c
      cross join lateral (select distinct u.n from unnest(c.before_end) as u(n)) r
     where c.computed = 'trialing' and c.ends is not null and now() < c.ends
       and r.n >= 0 and c.ends - r.n * '1 day'::pg_catalog.interval <= now()
    union all
    select c.id,
           c.stored || ':' || pg_catalog.to_char(pg_catalog.timezone('UTC', c.since), 'YYYY-MM-DD'),
           c.stored,
           true
      from cand c
     where c.stored in ('restricted', 'shut', 'closed') and c.computed = c.stored
  ),
  sent as (
    insert into platform.billing_notices as n (tenant_id, key, kind, sent_at)
    select d.id, d.k, d.kd, now() from due d where not d.newest
    on conflict on constraint billing_notices_pkey do nothing
    returning n.tenant_id
  ),
  claimed as (
    insert into platform.billing_notices as n (tenant_id, key, kind)
    select d.id, d.k, d.kd
      from due d
     where d.newest
       and not exists (select 1 from platform.billing_notices x
                        where x.tenant_id = d.id and x.key = d.k)
     order by d.id, d.k
     limit p_limit - v_again
    on conflict on constraint billing_notices_pkey do nothing
    returning n.tenant_id, n.key, n.kind
  )
  select m.tenant_id, m.key, m.kind from claimed m order by m.tenant_id, m.key;
end;
$$;

revoke all on function platform_api.billing_notices_claim_region(pg_catalog.text, pg_catalog.int4)
  from public;
grant execute on function platform_api.billing_notices_claim_region(
  pg_catalog.text, pg_catalog.int4) to erp_client, erp_admin;
