-- The meter of the AI use beyond the allowance (docs/design/part-06.md 3.4 and 4.4 as completed by
-- autobuild/archive/T06D/steps/T06D-contract.md sections 2 and 3, track T06D, step T06DS01a, requirement Q6.49).
-- `platform.meter_reports` holds, per tenant and UTC month, what was reported to the payment
-- provider and the amount that is under way. Its rule: an amount is stored before it is sent.
--   * `meter_open` creates the rows of the running month and notes allowance, plan and `owed`;
--   * `meter_due` lists what the job has to do, a page of tenants at a time;
--   * `meter_item_noted` remembers that a subscription has the metered item of a plan;
--   * `meter_claim` fixes the total an event reports up to (once, until it is settled);
--   * `meter_reported` settles it.
-- The states of a row: open (`allowance` set, month running), stopped (`allowance` null: the plan or
-- the overage ended; `owed` stays as last noted), ended (`allowance` set, the previous month). The
-- amount due is `target`: use beyond the noted allowance while `allowance` is set, else `owed`.
-- Every function: security definer, `pg_temp` last in its search_path, every table and type
-- named with its schema, executable by `erp_client` and `erp_admin` by name only. The table has no
-- grant to `erp_client` and no foreign key (as `platform.billing_notices`). Additive.

create table platform.meter_reports (
  tenant_id uuid not null,
  metric text not null,
  month date not null,
  reported bigint not null default 0,
  updated_at timestamptz not null default now(),
  -- The allowance as last noted while the month ran; null: the row is stopped.
  allowance bigint,
  -- The plan as last noted while the row was open.
  plan_key text,
  -- The use beyond the allowance as last noted; what a stopped row is settled up to.
  owed bigint not null default 0,
  -- `<subscription id>:<plan key>` whose metered item is known to be there; null: not known.
  item_for text,
  -- The total an event under way reports up to, since when and for which customer.
  pending bigint,
  pending_since timestamptz,
  pending_customer text,
  primary key (tenant_id, metric, month),
  constraint meter_reports_month_check check (extract(day from month) = 1),
  constraint meter_reports_reported_check check (reported >= 0),
  constraint meter_reports_owed_check check (owed >= 0),
  constraint meter_reports_pending_check check (pending > reported),
  constraint meter_reports_pending_set_check
    check ((pending is null) = (pending_since is null)
           and (pending is null) = (pending_customer is null))
);

-- `meter_due` reads two months of a table that keeps every month.
create index meter_reports_month_idx on platform.meter_reports (month, tenant_id);

-- The rows of the running month (UTC), brought in line with the limits of every active tenant. The
-- limits are the plan's with the tenant's override laid over, as `tenant_runtime` computes them; a
-- tenant is billed beyond its allowance when `ai.overage` is the number 1 and `ai.tokens_month` is
-- a positive whole number (as `quotaLimit` of the server reads it: a safe integer).
--   * both, no row: a row is created, `item_for` copied from the previous month's row;
--   * both, a row (open or stopped): allowance, plan and `owed` noted afresh;
--   * not both, an open row: stopped (`allowance` null); plan and `owed` stay as last noted.
-- Writes only what differs; never `reported`, `pending` or a row of another month. Calls run one
-- after another (a transaction lock taken before the limits are read), so a call that read older
-- limits never writes over a newer one's; a `meter_claim` that holds a row is waited for, and
-- what it stored stays.
create or replace function platform_api.meter_open()
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_month pg_catalog.date := date_trunc('month', now() at time zone 'utc')::pg_catalog.date;
  v_previous pg_catalog.date := (v_month - '1 month'::pg_catalog.interval)::pg_catalog.date;
  v_next pg_catalog.date := (v_month + '1 month'::pg_catalog.interval)::pg_catalog.date;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.meter_reports:open', 0));

  with limits as (
    select t.id, t.plan_key,
           coalesce(p.limits, '{}'::pg_catalog.jsonb)
             || coalesce(o.limits, '{}'::pg_catalog.jsonb) as l
      from platform.tenants t
      left join platform.plans p on p.key = t.plan_key
      left join platform.tenant_overrides o on o.tenant_id = t.id
     where t.status = 'active'
  ),
  numbers as (
    select l.id, l.plan_key,
           case when l.l -> 'ai.overage' = '1'::pg_catalog.jsonb
                 and jsonb_typeof(l.l -> 'ai.tokens_month') = 'number'
                then (l.l ->> 'ai.tokens_month')::pg_catalog.numeric end as n
      from limits l
  ),
  allowed as (
    select n.id, n.plan_key,
           case when n.n between 1 and 9007199254740991 and n.n = trunc(n.n)
                then n.n::pg_catalog.int8 end as allowance
      from numbers n
  ),
  noted as materialized (
    select a.id, a.plan_key, a.allowance,
           case when a.allowance is not null then
             greatest(
               (select coalesce(sum(u.value), 0)::pg_catalog.int8
                  from platform.usage_daily u
                 where u.tenant_id = a.id and u.metric = 'ai_tokens'
                   and u.day >= v_month and u.day < v_next) - a.allowance, 0)
           end as owed
      from allowed a
  ),
  opened as (
    insert into platform.meter_reports as r
      (tenant_id, metric, month, allowance, plan_key, owed, item_for)
    select n.id, 'ai_tokens', v_month, n.allowance, n.plan_key, n.owed, b.item_for
      from noted n
      left join platform.meter_reports b
        on b.tenant_id = n.id and b.metric = 'ai_tokens' and b.month = v_previous
     where n.allowance is not null
       and not exists (
         select 1 from platform.meter_reports x
          where x.tenant_id = n.id and x.metric = 'ai_tokens' and x.month = v_month)
    on conflict on constraint meter_reports_pkey do nothing
  )
  update platform.meter_reports r
     set allowance = n.allowance,
         plan_key = case when n.allowance is null then r.plan_key else n.plan_key end,
         owed = coalesce(n.owed, r.owed),
         updated_at = now()
    from noted n
   where r.tenant_id = n.id and r.metric = 'ai_tokens' and r.month = v_month
     and case when n.allowance is null then r.allowance is not null
              else (r.allowance, r.plan_key, r.owed)
                   is distinct from (n.allowance, n.plan_key, n.owed) end;
end;
$$;

revoke all on function platform_api.meter_open() from public;
grant execute on function platform_api.meter_open() to erp_client, erp_admin;

-- What the job has to do, for at most `p_limit` tenants with an id above `p_after` (null: from the
-- start), by tenant, then month: the rows of the running and the previous month of tenants whose
-- billing state is `active` or `past_due` and whose newest current subscription (as
-- `billing_state` picks it) has a customer, with one of:
--   * a total under way (`pending`), whatever the target is now;
--   * a target (`owed` in the answer) above `reported`;
--   * an open row whose metered item is not known for this subscription and the noted plan.
-- `live`: the row is open (its month runs). Reads only; stable, and the candidates and
-- `billing_state` are read in one statement, so both see one snapshot and a tenant deleted
-- meanwhile cannot make `billing_state` raise (what 0645 repaired for the sweep). The cheap
-- conditions come first: `billing_state` is computed only for tenants with something due.
create or replace function platform_api.meter_due(
  p_limit pg_catalog.int4,
  p_after pg_catalog.uuid default null
)
returns table (
  tenant_id pg_catalog.uuid,
  metric pg_catalog.text,
  month pg_catalog.date,
  used pg_catalog.int8,
  allowance pg_catalog.int8,
  owed pg_catalog.int8,
  reported pg_catalog.int8,
  pending pg_catalog.int8,
  plan_key pg_catalog.text,
  live pg_catalog.bool,
  item_known pg_catalog.bool,
  customer_id pg_catalog.text,
  subscription_id pg_catalog.text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_month pg_catalog.date := date_trunc('month', now() at time zone 'utc')::pg_catalog.date;
  v_previous pg_catalog.date := (v_month - '1 month'::pg_catalog.interval)::pg_catalog.date;
begin
  if p_limit is null or p_limit < 0 then
    raise exception 'INVALID_LIMIT';
  end if;
  return query
  with candidate as materialized (
    select m.tenant_id as id, m.metric as of_metric, m.month as of_month, u.total as total,
           m.allowance as allowed,
           case when m.allowance is null then m.owed
                else greatest(u.total - m.allowance, 0) end as target,
           m.reported as done, m.pending as under_way, m.plan_key as plan,
           m.allowance is not null and m.month = v_month as is_open,
           coalesce(m.item_for = s.subscription || ':' || m.plan_key, false) as known,
           s.customer, s.subscription
      from platform.meter_reports m
      join platform.tenants t on t.id = m.tenant_id
      cross join lateral (
        select coalesce(sum(d.value), 0)::pg_catalog.int8 as total
          from platform.usage_daily d
         where d.tenant_id = m.tenant_id and d.metric = m.metric
           and d.day >= m.month and d.day < m.month + '1 month'::pg_catalog.interval
      ) u
      cross join lateral (
        select x.stripe_customer_id as customer, x.stripe_subscription_id as subscription
          from auth.subscription x
         where x.reference_id = m.tenant_id
           and x.status in ('active', 'trialing', 'past_due')
         order by coalesce(x.period_start, x.trial_start) desc nulls last, x.id desc
         limit 1
      ) s
     where m.metric = 'ai_tokens'
       and m.month in (v_previous, v_month)
       and (p_after is null or m.tenant_id > p_after)
       and s.customer <> '' and s.subscription <> ''
  ),
  due as materialized (
    select c.* from candidate c
     where c.under_way is not null
        or c.target > c.done
        or (c.is_open and not c.known)
  ),
  page as materialized (
    select i.id
      from (select distinct d.id from due d order by d.id) i
      cross join lateral platform_api.billing_state(i.id) b
     where b.state in ('active', 'past_due')
     order by i.id
     limit p_limit
  )
  select d.id, d.of_metric, d.of_month, d.total, d.allowed, d.target, d.done, d.under_way,
         d.plan, d.is_open, d.known, d.customer, d.subscription
    from due d
    join page g on g.id = d.id
   order by d.id, d.of_month;
end;
$$;

revoke all on function platform_api.meter_due(pg_catalog.int4, pg_catalog.uuid) from public;
grant execute on function platform_api.meter_due(pg_catalog.int4, pg_catalog.uuid)
  to erp_client, erp_admin;

-- The metered item of `p_item_for` (`<subscription id>:<plan key>`) is there. No row: nothing.
create or replace function platform_api.meter_item_noted(
  p_tenant_id pg_catalog.uuid,
  p_metric pg_catalog.text,
  p_month pg_catalog.date,
  p_item_for pg_catalog.text
) returns pg_catalog.void
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
  update platform.meter_reports m
     set item_for = p_item_for, updated_at = now()
   where m.tenant_id = p_tenant_id and m.metric = p_metric and m.month = p_month
     and m.item_for is distinct from p_item_for
$$;

revoke all on function platform_api.meter_item_noted(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.date, pg_catalog.text) from public;
grant execute on function platform_api.meter_item_noted(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.date, pg_catalog.text) to erp_client, erp_admin;

-- Fixes the total an event reports up to, before the event is sent. Under a lock on the row, so two
-- claims at once answer the same: with nothing pending and `p_total` above `reported`, stores
-- `p_total` for `p_customer`; otherwise changes nothing. Answers `reported`, what is pending now
-- (null: nothing to send), for which customer, and `stale`: pending for 23 hours or more. No row:
-- no answer, and none is created. `INVALID_METER`: an unknown metric, a month that is not the
-- first day of the running or the previous month (UTC), no or a negative total, no customer.
create or replace function platform_api.meter_claim(
  p_tenant_id pg_catalog.uuid,
  p_metric pg_catalog.text,
  p_month pg_catalog.date,
  p_total pg_catalog.int8,
  p_customer pg_catalog.text
)
returns table (
  reported pg_catalog.int8,
  pending pg_catalog.int8,
  customer_id pg_catalog.text,
  stale pg_catalog.bool
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_month pg_catalog.date := date_trunc('month', now() at time zone 'utc')::pg_catalog.date;
  v_previous pg_catalog.date := (v_month - '1 month'::pg_catalog.interval)::pg_catalog.date;
  v_reported pg_catalog.int8;
  v_pending pg_catalog.int8;
  v_since pg_catalog.timestamptz;
  v_customer pg_catalog.text;
begin
  if p_metric is distinct from 'ai_tokens'
     or p_month is null or p_month not in (v_previous, v_month)
     or p_total is null or p_total < 0
     or p_customer is null or btrim(p_customer) = '' then
    raise exception 'INVALID_METER';
  end if;
  select m.reported, m.pending, m.pending_since, m.pending_customer
    into v_reported, v_pending, v_since, v_customer
    from platform.meter_reports m
   where m.tenant_id = p_tenant_id and m.metric = p_metric and m.month = p_month
     for update;
  if not found then
    return;
  end if;
  if v_pending is null and p_total > v_reported then
    v_pending := p_total;
    v_since := now();
    v_customer := p_customer;
    update platform.meter_reports m
       set pending = v_pending, pending_since = v_since, pending_customer = v_customer,
           updated_at = now()
     where m.tenant_id = p_tenant_id and m.metric = p_metric and m.month = p_month;
  end if;
  return query select v_reported, v_pending, v_customer,
                      coalesce(v_since <= now() - '23 hours'::pg_catalog.interval, false);
end;
$$;

revoke all on function platform_api.meter_claim(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.date, pg_catalog.int8, pg_catalog.text) from public;
grant execute on function platform_api.meter_claim(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.date, pg_catalog.int8, pg_catalog.text)
  to erp_client, erp_admin;

-- The use up to `p_reported` is at the payment provider: `reported` never goes down, and a pending
-- total at or below it is settled (its three columns cleared); one above it stays. Because
-- `pending > reported` always holds, a `p_reported` at or below `reported` changes nothing. No
-- row: nothing.
create or replace function platform_api.meter_reported(
  p_tenant_id pg_catalog.uuid,
  p_metric pg_catalog.text,
  p_month pg_catalog.date,
  p_reported pg_catalog.int8
) returns pg_catalog.void
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
  update platform.meter_reports m
     set reported = p_reported,
         pending = case when m.pending > p_reported then m.pending end,
         pending_since = case when m.pending > p_reported then m.pending_since end,
         pending_customer = case when m.pending > p_reported then m.pending_customer end,
         updated_at = now()
   where m.tenant_id = p_tenant_id and m.metric = p_metric and m.month = p_month
     and m.reported < p_reported
$$;

revoke all on function platform_api.meter_reported(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.date, pg_catalog.int8) from public;
grant execute on function platform_api.meter_reported(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.date, pg_catalog.int8) to erp_client, erp_admin;
