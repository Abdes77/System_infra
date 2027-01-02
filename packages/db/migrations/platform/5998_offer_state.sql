-- An offer without an end (track TOF1, step TOF1S09a; docs/design/part-42.md 3.5, requirements Q42.107,
-- Q42.110 and Q42.112). Additive; the bodies of 5990 (`billing_state`), of 0670 (`meter_note`)
-- and of 4201 (`offer_get`) are replaced, their names, arguments and columns stay. Nothing else of 59xx is touched.
--
-- ON AN OFFER WITHOUT AN END is a company whose offer has no days, that has no end of a trial, and that
-- never had a subscription (the test of the trial's rule in `billing_state`: a first payment that never
-- came is none). Such a company is `active`, stage `ok`, without any date, as it was before this file.
--
-- 1. `billing_state` answers the features and the limits of that offer, as it does for a running trial. No
--    state, no stage and no date changes for anybody, and no other company gets another answer. With the
--    first subscription the offer is over, whatever state that one is in, and a company that cancelled does
--    not come back to it.
-- 2. `meter_note` takes what such a company uses for free, as it does in a trial: it stays so when a plan
--    is bought later in the same month. Buying writes the subscription, whose trigger notes the use up to
--    then by the rule of before.
--
-- 3. `offer_get` names the offer that follows only while a company could go on with it.
--
-- The first two read the same rows by the same rule. `meter_note` does not ask `billing_state` for these
-- companies: it looks at every active company in each hourly pass.

-- The state (body of 5990). Only its last block differs: whose offer is in force.
create or replace function platform_api.billing_state(p_tenant_id pg_catalog.uuid)
returns table (
  state pg_catalog.text,
  stage pg_catalog.text,
  trial_ends_at pg_catalog.timestamptz,
  restricted_at pg_catalog.timestamptz,
  shut_at pg_catalog.timestamptz,
  close_at pg_catalog.timestamptz,
  policy_key pg_catalog.text,
  reminder_days pg_catalog.int4[],
  readonly_features pg_catalog.text[],
  trial_features_off pg_catalog.text[],
  trial_limits pg_catalog.jsonb
)
language plpgsql
stable
rows 1
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_now pg_catalog.timestamptz := now();
  v_status pg_catalog.text;
  v_wanted pg_catalog.text;
  v_policy pg_catalog.text;
  v_policy_grace pg_catalog.int4;
  v_policy_shut pg_catalog.int4;
  v_trial_readonly pg_catalog.int4;
  v_reminder pg_catalog.int4[];
  v_readonly pg_catalog.text[];
  v_grace_days pg_catalog.int4;
  v_shut_days pg_catalog.int4;
  v_grace_until pg_catalog.timestamptz;
  v_shut_until pg_catalog.timestamptz;
  v_since pg_catalog.timestamptz;
  v_trial_ends pg_catalog.timestamptz;
  v_offer pg_catalog.uuid;
  v_ever_subscribed pg_catalog.bool;
  v_sub_status pg_catalog.text;
  v_sub_trial_end pg_catalog.timestamptz;
  v_features_off pg_catalog.text[];
  v_limits pg_catalog.jsonb;
  v_state pg_catalog.text;
  v_stage pg_catalog.text;
  v_trial_out pg_catalog.timestamptz;
  v_restricted pg_catalog.timestamptz;
  v_shut pg_catalog.timestamptz;
  v_close pg_catalog.timestamptz;
  v_ended pg_catalog.bool := false;
  v_open_until pg_catalog.timestamptz;
begin
  select t.status, coalesce(o.billing_policy, pl.billing_policy, 'default'),
         o.grace_days, o.shut_days, o.grace_until, o.shut_until,
         b.past_due_since, b.trial_ends_at, b.trial_offer_id
    into v_status, v_wanted, v_grace_days, v_shut_days, v_grace_until, v_shut_until,
         v_since, v_trial_ends, v_offer
    from platform.tenants t
    left join platform.plans pl on pl.key = t.plan_key
    left join platform.tenant_overrides o on o.tenant_id = t.id
    left join platform.tenant_billing b on b.tenant_id = t.id
   where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;

  -- The named policy, else `default`; without either row the defaults of 0640's columns.
  select bp.key, bp.grace_days, bp.shut_days, bp.trial_readonly_days, bp.reminder_days,
         bp.readonly_features
    into v_policy, v_policy_grace, v_policy_shut, v_trial_readonly, v_reminder, v_readonly
    from platform.billing_policy bp
   where bp.key = v_wanted or bp.key = 'default'
   order by (bp.key = v_wanted) desc
   limit 1;
  if not found then
    v_policy := 'default';
    v_policy_grace := 14;
    v_policy_shut := 30;
    v_trial_readonly := 30;
    v_reminder := '{0,3,7,12}'::pg_catalog.int4[];
    v_readonly := null;
  end if;

  -- A subscription row ends the card-less trial's rule unless its first payment never came.
  v_ever_subscribed := exists (
    select 1 from auth.subscription s
     where s.reference_id = p_tenant_id
       and s.status not in ('incomplete', 'incomplete_expired', 'paused'));
  select s.status, s.trial_end
    into v_sub_status, v_sub_trial_end
    from auth.subscription s
   where s.reference_id = p_tenant_id
     and s.status in ('active', 'trialing', 'past_due')
   order by coalesce(s.period_start, s.trial_start) desc nulls last, s.id desc
   limit 1;
  if v_sub_status is null and v_ever_subscribed and v_status <> 'closed' then
    select e.all_over and not e.owes, e.open_until
      into v_ended, v_open_until
      from platform.subscription_end(p_tenant_id) e;
  end if;

  if v_status = 'closed' then
    v_state := 'closed';
    v_stage := 'shut';
  elsif v_since is not null and not v_ended then
    v_grace_days := coalesce(v_grace_days, v_policy_grace);
    v_shut_days := coalesce(v_shut_days, v_policy_shut);
    v_restricted := coalesce(v_grace_until,
                             v_since + v_grace_days * '1 day'::pg_catalog.interval);
    v_shut := coalesce(v_shut_until,
                       v_restricted + greatest(v_shut_days - v_grace_days, 0)
                                      * '1 day'::pg_catalog.interval);
    if v_now < v_restricted then
      v_state := 'past_due';
    elsif v_now < v_shut then
      v_state := 'restricted';
    else
      v_state := 'shut';
    end if;
    v_stage := v_state;
  elsif v_trial_ends is not null and not v_ever_subscribed then
    v_trial_out := v_trial_ends;
    v_restricted := v_trial_ends;
    v_close := coalesce(v_shut_until,
                        v_trial_ends + v_trial_readonly * '1 day'::pg_catalog.interval);
    v_shut := v_close;
    if v_now < v_trial_ends then
      v_state := 'trialing';
      v_stage := 'ok';
    elsif v_now < v_close then
      v_state := 'restricted';
      v_stage := 'restricted';
    else
      v_state := 'closed';
      v_stage := 'shut';
    end if;
  elsif v_sub_status = 'trialing' then
    v_state := 'trialing';
    v_stage := 'ok';
    v_trial_out := v_sub_trial_end;
  elsif v_ended and v_now >= v_open_until then
    v_state := 'shut';
    v_stage := 'shut';
    v_shut := v_open_until;
  else
    v_state := 'active';
    v_stage := 'ok';
  end if;

  -- The offer in force: of a running trial, and one without an end (the rule at the top of this file).
  if v_offer is not null
     and (v_state = 'trialing'
          or (v_state = 'active' and not v_ever_subscribed and v_trial_ends is null)) then
    select f.features_off, f.limits
      into v_features_off, v_limits
      from platform.trial_offers f
     where f.id = v_offer
       and case when v_state = 'trialing' then f.days is not null or not v_ever_subscribed
                else f.days is null end;
  end if;

  return query select v_state, v_stage, v_trial_out, v_restricted, v_shut, v_close, v_policy,
                      v_reminder, v_readonly, v_features_off, v_limits;
end;
$$;

revoke all on function platform_api.billing_state(pg_catalog.uuid) from public;
grant execute on function platform_api.billing_state(pg_catalog.uuid) to erp_client, erp_admin;

-- The rows of the running month (body of 0670, whose header says every rule). Only `trial` differs: a
-- company on an offer without an end is not billable either.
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
                -- An offer without an end, by the rule at the top of this file.
                when tb.trial_offer_id is not null and tb.trial_ends_at is null
                     and tb.past_due_since is null
                then exists (select 1 from platform.trial_offers f
                              where f.id = tb.trial_offer_id and f.days is null)
                     and not exists (select 1 from auth.subscription s
                                      where s.reference_id = t.id
                                        and s.status not in ('incomplete', 'incomplete_expired',
                                                             'paused'))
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

-- What a visitor may see of a version (body of 4201, whose comment says every member). Only `next` differs:
-- it is named while a company on this offer could go on with it: not without the feature `billing.offers`, and
-- not one that needs a card, is out of time or used up, or whose plan is retired.
create or replace function platform_api.offer_get(p_offer_id pg_catalog.uuid)
returns pg_catalog.jsonb
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select jsonb_build_object(
           'plan', jsonb_build_object(
             'name', p.name,
             'description', p.description,
             'limits', (
               select coalesce(jsonb_object_agg(k.key, p.limits -> k.key), jsonb_build_object())
                 from unnest(array['seats', 'records.count']) as k (key)
                where jsonb_typeof(p.limits) = 'object' and p.limits ? k.key)),
           'featuresOff', to_jsonb(array(
             select pf.feature_key
               from platform.plan_features pf
              where pf.plan_key = p.key and pf.feature_key = any (o.features_off)
              order by pf.feature_key)),
           'limits', (
             select coalesce(jsonb_object_agg(k.key, o.limits -> k.key), jsonb_build_object())
               from unnest(array['seats', 'records.count']) as k (key)
              where jsonb_typeof(o.limits) = 'object' and o.limits ? k.key),
           'title', o.title,
           'description', o.description,
           'recordTypes', to_jsonb(o.record_types),
           'next', (
             select n.title
               from platform.trial_offers n
              where n.family = o.next_family and n.offered and n.status = 'active'
                -- Going on is a feature of the plan the company is on, which this offer may leave out.
                and not ('billing.offers' = any (o.features_off))
                and exists (select 1 from platform.plan_features w
                             where w.plan_key = o.plan_key and w.feature_key = 'billing.offers')
                and not n.card_required
                and (n.valid_until is null or n.valid_until > now())
                and (n.max_uses is null or n.uses < n.max_uses)
                and exists (select 1 from platform.plans q
                             where q.key = n.plan_key and q.status = 'active')
              limit 1))
    from platform.trial_offers o
    join platform.plans p on p.key = o.plan_key
   where o.id = p_offer_id
     and o.status = 'active'
$fn$;

revoke all on function platform_api.offer_get(pg_catalog.uuid) from public;
grant execute on function platform_api.offer_get(pg_catalog.uuid) to erp_client, erp_admin;
