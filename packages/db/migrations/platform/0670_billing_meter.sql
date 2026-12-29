-- The meter of the AI use beyond the allowance (docs/design/part-06.md 3.4 and 4.4 as completed by
-- autobuild/archive/T06D/steps/T06D-contract.md sections 2 and 3, track T06D, step T06DS01a, requirement Q6.49).
-- `platform.meter_reports` holds, per tenant and UTC month, what was reported to the payment
-- provider and the amount that is under way. Its rule: an amount is stored before it is sent.
--   * `meter_open` creates the rows of the running month and notes allowance, plan and `owed` of
--     every tenant (through `platform.meter_note`, the only place that has this rule);
--   * triggers note a tenant in the same way directly before and directly after every change of its
--     limits, its plan or its trial (step T06DR03), so that use is judged by the limits it was made
--     under and not by those the next hourly pass finds;
--   * `meter_due` lists what the job has to do, a page of tenants at a time;
--   * `meter_subscribed` tells whether a tenant's use can be billed at all;
--   * `meter_item_noted` remembers that a subscription has the metered item of a plan;
--   * `meter_claim` fixes the total an event reports up to (once, until it is settled);
--   * `meter_reported` settles it.
-- The states of a row: open (`allowance` set, month running), stopped (`allowance` null: a trial, or
-- the plan or the overage ended; `owed` stays as last noted), ended (`allowance` set, the previous
-- month). The amount due is `target`: while `allowance` is set the use beyond it, less `exempt`,
-- else `owed`. A change of the limits never makes use owed that was not when it was made (free, or
-- inside the allowance of its time): `meter_open` puts it into `exempt`. Of that, `free` is the use
-- made while nothing was billable, which stays exempt for good; the rest is use made inside an
-- allowance that is lower now, and counts again as soon as the allowance is raised.
-- Every function of `platform_api`: security definer, `pg_temp` last in its search_path, every table
-- and type named with its schema, executable by `erp_client` and `erp_admin` by name only (the one of
-- the triggers by nobody). The two helpers in `platform` are not definer and run in those functions. The table has no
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
  -- The use of the month that is never billed, although it is beyond the allowance noted now.
  exempt bigint not null default 0,
  -- The part of `exempt` used while nothing was billable (a trial, a stopped row, before the first
  -- row): it takes nothing of any allowance. The rest of `exempt` was used inside an allowance
  -- that was lowered since, and is exempt only while the allowance stays below it.
  free bigint not null default 0,
  -- The use less `exempt`, as last noted while the row was open.
  counted bigint not null default 0,
  -- `<subscription id>:<plan key>` whose metered item is known to be there; null: not known.
  item_for text,
  -- The total an event under way reports up to, since when and for which customer.
  pending bigint,
  pending_since timestamptz,
  pending_customer text,
  -- The customer all of `reported` went to; null: nothing was reported, or more than one or an
  -- unknown one got a part.
  reported_customer text,
  primary key (tenant_id, metric, month),
  constraint meter_reports_month_check check (extract(day from month) = 1),
  constraint meter_reports_reported_check check (reported >= 0),
  constraint meter_reports_owed_check check (owed >= 0),
  constraint meter_reports_exempt_check check (exempt >= 0),
  constraint meter_reports_free_check check (free >= 0 and free <= exempt),
  constraint meter_reports_pending_check check (pending > reported),
  constraint meter_reports_pending_set_check
    check ((pending is null) = (pending_since is null)
           and (pending is null) = (pending_customer is null))
);

-- `meter_due` reads two months of a table that keeps every month.
create index meter_reports_month_idx on platform.meter_reports (month, tenant_id);

-- The allowance beyond which these limits are billed: `ai.overage` is the number 1 and
-- `ai.tokens_month` a positive whole number (as `quotaLimit` of the server reads it: a safe
-- integer); else null. A helper of the functions below; no app role may execute it.
create or replace function platform.meter_allowance(p_limits pg_catalog.jsonb)
returns pg_catalog.int8
language plpgsql
immutable
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_number pg_catalog.numeric;
begin
  if p_limits -> 'ai.overage' is distinct from '1'::pg_catalog.jsonb
     or jsonb_typeof(p_limits -> 'ai.tokens_month') is distinct from 'number' then
    return null;
  end if;
  v_number := (p_limits ->> 'ai.tokens_month')::pg_catalog.numeric;
  if v_number between 1 and 9007199254740991 and v_number = trunc(v_number) then
    return v_number::pg_catalog.int8;
  end if;
  return null;
end;
$$;

revoke all on function platform.meter_allowance(pg_catalog.jsonb) from public;

-- The rows of the running month (UTC), brought in line with the limits of the active tenants among
-- `p_tenants` (null: of every active tenant); no other tenant's row is read or written. A helper of
-- `meter_open` and of the triggers below; no app role may execute it. The limits are the plan's with
-- the tenant's override laid over, as `tenant_runtime` computes them. A tenant is billable when
-- `meter_allowance` finds an allowance in them and `billing_state` is not `trialing` (`past_due` and
-- `restricted` change nothing here).
--   * billable, no row or a stopped one: open;
--   * billable, an open row: allowance, plan, `counted` and `owed` noted afresh;
--   * not billable, an open row: stopped (`allowance` null); the rest stays as last noted;
--   * not billable, no row, but the previous month's is open: a stopped row, so that the month does
--     not count as going on when the tenant is billable again.
-- One rule gives the exempt amount: what is owed for the use so far is judged by the row as it was
-- noted last, never by the limits found now. Of an open row that is the use beyond its allowance;
-- of a stopped row its `owed`, and the use since it was open is `free`: it takes nothing of any
-- allowance, for good. A month without a row goes on from the previous month's row when that is
-- open (its allowance, no use yet); else it is as a stopped row that owes nothing: the use so far
-- is free. The use that is neither free nor owed was made inside the allowance of its time
-- (`inside`). The allowance found now takes what is owed into it while it has room; where it is
-- below `inside`, the difference is exempt as well. So a lowered allowance and overage switched on
-- bill only what is used from now on, and a raised allowance lowers what is owed. Raised again
-- after it was lowered, it gives nothing away: the use that was inside the old one fills the new
-- one first (else each lowering and raising would add free use, without end).
-- Writes only what differs; never `reported`, `pending` or a row of another month. Calls run one
-- after another (a transaction lock taken before the limits are read), so a call that read older
-- limits never writes over a newer one's; a `meter_claim` that holds a row is waited for, and
-- what it stored stays (nothing but this function changes the columns computed here).
create or replace function platform.meter_note(p_tenants pg_catalog.uuid[])
returns pg_catalog.void
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_month pg_catalog.date := date_trunc('month', now() at time zone 'utc')::pg_catalog.date;
  v_previous pg_catalog.date := (v_month - '1 month'::pg_catalog.interval)::pg_catalog.date;
  v_next pg_catalog.date := (v_month + '1 month'::pg_catalog.interval)::pg_catalog.date;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.meter_reports:open', 0));

  with limits as materialized (
    -- `billing_state` is computed only for a tenant that has a trial that may still run.
    select t.id, t.plan_key,
           platform.meter_allowance(coalesce(p.limits, '{}'::pg_catalog.jsonb)
             || coalesce(o.limits, '{}'::pg_catalog.jsonb)) as allowance,
           case when tb.trial_ends_at > now()
                  or exists (select 1 from auth.subscription s
                              where s.reference_id = t.id and s.status = 'trialing')
                then (select b.state = 'trialing' from platform_api.billing_state(t.id) b)
                else false end as trial
      from platform.tenants t
      left join platform.plans p on p.key = t.plan_key
      left join platform.tenant_overrides o on o.tenant_id = t.id
      left join platform.tenant_billing tb on tb.tenant_id = t.id
     where t.status = 'active' and (p_tenants is null or t.id = any (p_tenants))
  ),
  known as materialized (
    -- `was_allowed`: the allowance the use so far was made under; null: it was free.
    select l.id, l.plan_key, case when not l.trial then l.allowance end as allowance,
           m.tenant_id is not null as has_row, b.item_for,
           case when m.tenant_id is null then b.allowance else m.allowance end as was_allowed,
           coalesce(m.exempt, 0) as exempt, coalesce(m.free, 0) as free,
           coalesce(m.counted, 0) as counted, coalesce(m.owed, 0) as owed,
           (select coalesce(sum(u.value), 0)::pg_catalog.int8
              from platform.usage_daily u
             where u.tenant_id = l.id and u.metric = 'ai_tokens'
               and u.day >= v_month and u.day < v_next) as used
      from limits l
      left join platform.meter_reports m
        on m.tenant_id = l.id and m.metric = 'ai_tokens' and m.month = v_month
      left join platform.meter_reports b
        on b.tenant_id = l.id and b.metric = 'ai_tokens' and b.month = v_previous
  ),
  judged as (
    -- As the row was noted last: `free_now`, the use that takes nothing of an allowance (of a
    -- stopped row also the use since it was open: `counted + exempt` was its use then), and
    -- `owed_before`, what was owed of the rest.
    select k.*,
           case when k.was_allowed is null
                then greatest(k.free, k.used - k.counted - k.exempt + k.free)
                else k.free end as free_now,
           case when k.was_allowed is null then k.owed
                else greatest(k.used - k.exempt - k.was_allowed, 0) end as owed_before
      from known k
     where k.allowance is not null or k.was_allowed is not null
  ),
  placed as (
    -- `inside`: the use made inside the allowance of its time; the allowance found now takes of
    -- what was owed while it has room.
    select j.*,
           greatest(greatest(j.used - j.free_now, 0) - j.owed_before,
                    least(greatest(j.used - j.free_now, 0), j.allowance),
                    0) as inside
      from judged j
  ),
  freed as (
    select p.*, p.free_now + greatest(p.inside - p.allowance, 0) as exempt_now
      from placed p
  ),
  noted as materialized (
    select f.id, f.has_row, f.allowance, f.item_for,
           case when f.allowance is not null then f.plan_key end as plan_key,
           case when f.allowance is null then 0 else f.exempt_now end as exempt,
           case when f.allowance is null then 0 else f.free_now end as free,
           case when f.allowance is null then 0 else f.used - f.exempt_now end as counted,
           case when f.allowance is null then 0
                else greatest(f.used - f.exempt_now - f.allowance, 0) end as owed
      from freed f
  ),
  opened as (
    insert into platform.meter_reports as r
      (tenant_id, metric, month, allowance, plan_key, owed, exempt, free, counted, item_for)
    select n.id, 'ai_tokens', v_month, n.allowance, n.plan_key, n.owed, n.exempt, n.free,
           n.counted, n.item_for
      from noted n
     where not n.has_row
    on conflict on constraint meter_reports_pkey do nothing
  ),
  stopped as (
    update platform.meter_reports r
       set allowance = null, updated_at = now()
      from noted n
     where r.tenant_id = n.id and r.metric = 'ai_tokens' and r.month = v_month
       and n.has_row and n.allowance is null and r.allowance is not null
  )
  update platform.meter_reports r
     set allowance = n.allowance, plan_key = n.plan_key, owed = n.owed, exempt = n.exempt,
         free = n.free, counted = n.counted, updated_at = now()
    from noted n
   where r.tenant_id = n.id and r.metric = 'ai_tokens' and r.month = v_month
     and n.has_row and n.allowance is not null
     and (r.allowance, r.plan_key, r.owed, r.exempt, r.free, r.counted)
         is distinct from (n.allowance, n.plan_key, n.owed, n.exempt, n.free, n.counted);
end;
$$;

revoke all on function platform.meter_note(pg_catalog.uuid[]) from public;

-- Notes every active tenant (`platform.meter_note`).
create or replace function platform_api.meter_open()
returns pg_catalog.void
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
  select platform.meter_note(null)
$$;

revoke all on function platform_api.meter_open() from public;
grant execute on function platform_api.meter_open() to erp_client, erp_admin;

-- The use is noted at the moment the limits change (step T06DR03): directly before a row that decides
-- about a tenant's allowance changes, by the old limits, and directly after it, by the new ones, in
-- the transaction of the change. On the tables and not in their writers, so that none can forget it;
-- a failure here undoes the change as well. Arguments of the trigger: the column with the tenant's id
-- (of `plans`: its key, for every tenant on the plan), then the paths in the row that decide; a
-- change of anything else notes nothing. A trial that ends by the clock changes no row: the next look
-- of the job notes it.
-- A tenant whose limits give no allowance and that has no open row is left out before the lock is
-- taken: a change without overage neither waits for a pass nor makes a row.
-- Locks: the one of `meter_note` is taken last, after the rows a writer holds. Hence the plan's row
-- is locked first, as the foreign key does afterwards (`plans.setLimit` holds it `for update` while it
-- waits for `meter_note`), and an insert that will meet the row that is there leaves the noting to
-- the update that follows.
create or replace function platform_api.meter_limits_changed()
returns pg_catalog.trigger
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_old pg_catalog.jsonb := to_jsonb(old);
  v_new pg_catalog.jsonb := to_jsonb(new);
  v_month pg_catalog.date := date_trunc('month', now() at time zone 'utc')::pg_catalog.date;
  v_previous pg_catalog.date := (v_month - '1 month'::pg_catalog.interval)::pg_catalog.date;
  v_tenants pg_catalog.uuid[];
begin
  if not exists (
       select 1 from unnest(tg_argv[1:]) a(path)
        where v_old #> a.path::pg_catalog.text[] is distinct from v_new #> a.path::pg_catalog.text[])
     or (tg_when = 'BEFORE' and tg_op = 'INSERT' and case tg_table_name
           when 'tenant_overrides' then exists (
             select 1 from platform.tenant_overrides o
              where o.tenant_id = (v_new ->> 'tenant_id')::pg_catalog.uuid)
           when 'tenant_billing' then exists (
             select 1 from platform.tenant_billing b
              where b.tenant_id = (v_new ->> 'tenant_id')::pg_catalog.uuid)
           when 'subscription' then exists (
             select 1 from auth.subscription s
              where s.stripe_subscription_id = v_new ->> 'stripe_subscription_id')
           else false end) then
    return coalesce(new, old);
  end if;

  if tg_table_name = 'plans' then
    v_tenants := array(select t.id from platform.tenants t
                        where t.plan_key = coalesce(v_new, v_old) ->> tg_argv[0]);
  else
    v_tenants := array[(v_old ->> tg_argv[0])::pg_catalog.uuid,
                       (v_new ->> tg_argv[0])::pg_catalog.uuid];
  end if;
  v_tenants := array(
    select t.id
      from platform.tenants t
      left join platform.plans p on p.key = t.plan_key
      left join platform.tenant_overrides o on o.tenant_id = t.id
     where t.id = any (v_tenants) and t.status = 'active'
       and (platform.meter_allowance(coalesce(p.limits, '{}'::pg_catalog.jsonb)
              || coalesce(o.limits, '{}'::pg_catalog.jsonb)) is not null
            or exists (select 1 from platform.meter_reports m
                        where m.tenant_id = t.id and m.metric = 'ai_tokens'
                          and m.month in (v_previous, v_month) and m.allowance is not null)));
  if cardinality(v_tenants) > 0 then
    if tg_table_name = 'tenants' and tg_when = 'BEFORE' then
      perform 1 from platform.plans p where p.key = v_new ->> 'plan_key' for key share;
    end if;
    perform platform.meter_note(v_tenants);
  end if;
  return coalesce(new, old);
end;
$$;

revoke all on function platform_api.meter_limits_changed() from public, erp_admin;

create trigger meter_note_before before update of plan_key on platform.tenants
  for each row execute function platform_api.meter_limits_changed('id', '{plan_key}');
create trigger meter_note_after after insert or update of plan_key on platform.tenants
  for each row execute function platform_api.meter_limits_changed('id', '{plan_key}');

create trigger meter_note_before before update of limits on platform.plans
  for each row execute function platform_api.meter_limits_changed(
    'key', '{limits,ai.overage}', '{limits,ai.tokens_month}');
create trigger meter_note_after after update of limits on platform.plans
  for each row execute function platform_api.meter_limits_changed(
    'key', '{limits,ai.overage}', '{limits,ai.tokens_month}');

create trigger meter_note_before before insert or delete or update of limits
  on platform.tenant_overrides
  for each row execute function platform_api.meter_limits_changed(
    'tenant_id', '{limits,ai.overage}', '{limits,ai.tokens_month}');
create trigger meter_note_after after insert or delete or update of limits
  on platform.tenant_overrides
  for each row execute function platform_api.meter_limits_changed(
    'tenant_id', '{limits,ai.overage}', '{limits,ai.tokens_month}');

-- Between a trial and a paid tenant: what `platform_api.billing_state` reads for `trialing`.
create trigger meter_note_before before insert or delete or update of trial_ends_at, past_due_since
  on platform.tenant_billing
  for each row execute function platform_api.meter_limits_changed(
    'tenant_id', '{trial_ends_at}', '{past_due_since}');
create trigger meter_note_after after insert or delete or update of trial_ends_at, past_due_since
  on platform.tenant_billing
  for each row execute function platform_api.meter_limits_changed(
    'tenant_id', '{trial_ends_at}', '{past_due_since}');

create trigger meter_note_before
  before insert or delete or update of reference_id, status, period_start, trial_start
  on auth.subscription
  for each row execute function platform_api.meter_limits_changed(
    'reference_id', '{reference_id}', '{status}', '{period_start}', '{trial_start}');
create trigger meter_note_after
  after insert or delete or update of reference_id, status, period_start, trial_start
  on auth.subscription
  for each row execute function platform_api.meter_limits_changed(
    'reference_id', '{reference_id}', '{status}', '{period_start}', '{trial_start}');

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
                else greatest(u.total - m.exempt - m.allowance, 0) end as target,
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

-- Whether the tenant has a subscription its use can be billed on: its newest current one, picked as
-- `meter_due` picks it, has a customer and a subscription id at the payment provider. The quota lifts
-- the stop at the allowance only then; without it `meter_due` never lists the tenant.
create or replace function platform_api.meter_subscribed(p_tenant_id pg_catalog.uuid)
returns pg_catalog.bool
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
  select coalesce((
    select x.stripe_customer_id <> '' and x.stripe_subscription_id <> ''
      from auth.subscription x
     where x.reference_id = p_tenant_id
       and x.status in ('active', 'trialing', 'past_due')
     order by coalesce(x.period_start, x.trial_start) desc nulls last, x.id desc
     limit 1), false)
$$;

revoke all on function platform_api.meter_subscribed(pg_catalog.uuid) from public;
grant execute on function platform_api.meter_subscribed(pg_catalog.uuid) to erp_client, erp_admin;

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
-- `p_total` for `p_customer`; otherwise changes nothing. In the running month the limits in force
-- now decide as well as those noted last: a total above what either allows is lowered to it (a
-- raised allowance counts at once; a lowered one is not noted yet and bills nothing), and when the
-- tenant is not billable now, or the row is stopped, to the `owed` noted last. Answers `reported`,
-- what is pending now (null: nothing to send), for which customer, `stale`: pending for 23 hours
-- or more, and `other_customer`: a part of `reported` went to another customer, or to one that is
-- not known, so the sum of the pending total's customer does not tell whether it arrived. No row,
-- or a month before the previous one (UTC; its row was listed just before the month ended): no
-- answer, and none is created. `INVALID_METER`: an unknown metric, a month to come or no first day
-- of a month, no or a negative total, no customer.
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
  stale pg_catalog.bool,
  other_customer pg_catalog.bool
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_month pg_catalog.date := date_trunc('month', now() at time zone 'utc')::pg_catalog.date;
  v_previous pg_catalog.date := (v_month - '1 month'::pg_catalog.interval)::pg_catalog.date;
  v_next pg_catalog.date := (v_month + '1 month'::pg_catalog.interval)::pg_catalog.date;
  v_row platform.meter_reports;
  v_total pg_catalog.int8 := p_total;
  v_allowance pg_catalog.int8;
  v_used pg_catalog.int8;
begin
  if p_metric is distinct from 'ai_tokens'
     or p_month is null or p_month > v_month or extract(day from p_month) <> 1
     or p_total is null or p_total < 0
     or p_customer is null or btrim(p_customer) = '' then
    raise exception 'INVALID_METER';
  end if;
  if p_month < v_previous then
    return;
  end if;
  select m.* into v_row
    from platform.meter_reports m
   where m.tenant_id = p_tenant_id and m.metric = p_metric and m.month = p_month
     for update;
  if not found then
    return;
  end if;
  if v_row.pending is null and p_month = v_month and v_total > v_row.reported then
    -- As `meter_open` reads them; no row: closed, or a trial.
    select platform.meter_allowance(coalesce(p.limits, '{}'::pg_catalog.jsonb)
             || coalesce(o.limits, '{}'::pg_catalog.jsonb))
      into v_allowance
      from platform.tenants t
      left join platform.plans p on p.key = t.plan_key
      left join platform.tenant_overrides o on o.tenant_id = t.id
      cross join lateral platform_api.billing_state(t.id) b
     where t.id = p_tenant_id and t.status = 'active' and b.state <> 'trialing';
    if v_row.allowance is null or v_allowance is null then
      v_total := least(v_total, v_row.owed);
    end if;
    if v_allowance is not null then
      select coalesce(sum(u.value), 0)::pg_catalog.int8 into v_used
        from platform.usage_daily u
       where u.tenant_id = p_tenant_id and u.metric = p_metric
         and u.day >= v_month and u.day < v_next;
      -- A stopped row: what counted when it was open, as `meter_open` will reckon it.
      v_total := least(v_total,
                       case when v_row.allowance is null
                            then v_row.counted + v_row.exempt - v_row.free - v_allowance
                            else v_used - v_row.exempt
                                 - greatest(v_allowance, v_row.allowance) end);
    end if;
  end if;
  if v_row.pending is null and v_total > v_row.reported then
    v_row.pending := v_total;
    v_row.pending_since := now();
    v_row.pending_customer := p_customer;
    update platform.meter_reports m
       set pending = v_row.pending, pending_since = v_row.pending_since,
           pending_customer = v_row.pending_customer, updated_at = now()
     where m.tenant_id = p_tenant_id and m.metric = p_metric and m.month = p_month;
  end if;
  return query select v_row.reported, v_row.pending, v_row.pending_customer,
                      coalesce(v_row.pending_since <= now() - '23 hours'::pg_catalog.interval,
                               false),
                      v_row.pending is not null and v_row.reported > 0
                        and v_row.reported_customer is distinct from v_row.pending_customer;
end;
$$;

revoke all on function platform_api.meter_claim(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.date, pg_catalog.int8, pg_catalog.text) from public;
grant execute on function platform_api.meter_claim(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.date, pg_catalog.int8, pg_catalog.text)
  to erp_client, erp_admin;

-- The use up to `p_reported` is at the payment provider: `reported` never goes down, and a pending
-- total at or below it is settled (its three columns cleared); one above it stays. Because
-- `pending > reported` always holds, a `p_reported` at or below `reported` changes nothing. What is
-- added went to the pending total's customer: `reported_customer` is that one while all of
-- `reported` is its, and null once another one's or an unknown one's is among it. Without a pending
-- total (by hand, after a restore) it stays as it is. No row: nothing.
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
         reported_customer = case
           when m.pending is null then m.reported_customer
           when m.reported = 0 or m.reported_customer = m.pending_customer then m.pending_customer
         end,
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
