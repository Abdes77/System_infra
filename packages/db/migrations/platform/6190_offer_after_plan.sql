-- An offer after a plan that has ended (track TOF3, step TOF3S09; requirement Q42.306, autobuild/SPEC.md).
-- Additive. A company whose plan ended can go on with the offer its plan names (`plans.next_family`, 4247). It is
-- then open with what the offer gives, has no end and no day of deletion, until it buys again. Nobody comes onto
-- such an offer by themselves, and for every other company every column of every function is what it was. One thing
-- is new for all: a company counts once per family of offers, so one that comes back to an offer takes no second place.
--
-- THE RULE, WITHOUT A CLOCK (`platform.offer_after_plan`). When the offer is taken the ids of the company's
-- subscriptions are stored (`tenant_billing.left_subscriptions`, 4247). It is on the offer while each subscription it
-- has is among them and is over. One that is current takes the list away for good (the trigger below), so an old one
-- that is paid and cancelled later is an end like any other.
--
-- A DEBT means here `past_due_since is not null`, also one that began after the last paid day and that TUI26 leaves
-- to the rule of the end: else the company would be shut for a debt by one function and gone for years by the
-- other. While it owes, its stages are those of any debt, it keeps what the offer gives and no more, and nothing
-- counts towards a deletion.
--
-- The bodies replaced, each from its newest version: `billing_state` and `meter_note` (5998), `tenant_take_offer`
-- (4242), `tenant_next_offer` (4248), `tenant_held_line` (4245). `workspace_end` is not copied but asked: whatever
-- body stands when this file runs goes on answering as `platform.workspace_end_by_plan`, so nothing that was repaired in it is lost.
-- WHOEVER CHANGES IT LATER, or brings an older file to a database that has this one, replaces
-- `platform.workspace_end_by_plan` and not `platform_api.workspace_end`: that would take this file's case away, and a
-- company on such an offer would count as gone. 6009 replaces the second and has to come first, everywhere.
--
-- Locks, as in 5990: the row of `tenants`, those of `auth.subscription`, that of `tenant_billing`, and the lock of
-- the token meter last; `tenant_take_offer` takes the offer's own after them (the header of 4201).

-- Whether the company is on an offer it took after its plan had ended. One without a list is answered at once.
create function platform.offer_after_plan(p_tenant_id pg_catalog.uuid)
returns pg_catalog.bool
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select coalesce((
    select not exists (
             select 1 from auth.subscription s
              where s.reference_id = b.tenant_id
                and s.status not in ('incomplete', 'incomplete_expired')
                and (s.status not in ('canceled', 'unpaid', 'paused')
                     or s.id::pg_catalog.text <> all (b.left_subscriptions)))
      from platform.tenant_billing b
     where b.tenant_id = p_tenant_id and b.left_subscriptions is not null), false)
$fn$;

revoke all on function platform.offer_after_plan(pg_catalog.uuid) from public;
-- Staff's page asks `tenant_held_line` with its own rights, and that one asks this.
grant execute on function platform.offer_after_plan(pg_catalog.uuid) to erp_admin;

-- Whether a subscription was left behind for the offer the company is on now: it is in the list, and then it is over by
-- our row, by the rule above. Asked by the webhook before an event about it is saved. Another tenant's: false.
create function platform_api.subscription_left_behind(
  p_tenant_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text
) returns pg_catalog.bool
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select platform.offer_after_plan(p_tenant_id) and exists (
    select 1 from platform.tenant_billing b
      join auth.subscription s on s.reference_id = b.tenant_id
     where b.tenant_id = p_tenant_id
       and s.stripe_subscription_id = p_stripe_subscription_id
       and s.id::pg_catalog.text = any (b.left_subscriptions))
$fn$;

revoke all on function platform_api.subscription_left_behind(pg_catalog.uuid, pg_catalog.text) from public;
grant execute on function platform_api.subscription_left_behind(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;

-- A subscription that runs ends the offer for good. Security definer, and so in `platform_api`, where nobody may
-- call it: the client's role writes that table and not this one. Before the write it only takes the row, so that it comes before the lock of the token meter
-- (`meter_note_before`, by the order of their names); after it the list goes, so that the use until then is noted by
-- the rule of before.
create function platform_api.left_subscriptions_over() returns pg_catalog.trigger
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if tg_when = 'BEFORE' then
    perform 1 from platform.tenant_billing b
      where b.tenant_id = new.reference_id and b.left_subscriptions is not null for update;
    return new;
  end if;
  update platform.tenant_billing b set left_subscriptions = null, updated_at = now()
   where b.tenant_id = new.reference_id and b.left_subscriptions is not null;
  return null;
end;
$fn$;

revoke all on function platform_api.left_subscriptions_over() from public, erp_client, erp_admin;

create trigger left_subscriptions_before before insert or update of status on auth.subscription
  for each row when (new.status in ('active', 'trialing', 'past_due'))
  execute function platform_api.left_subscriptions_over();
create trigger left_subscriptions_over after insert or update of status on auth.subscription
  for each row when (new.status in ('active', 'trialing', 'past_due'))
  execute function platform_api.left_subscriptions_over();

-- The state (body of 5998, the rules 1 to 5 of 5990). Two changes, both only for a company on an offer after its plan:
-- the rule of the end does not fit, so any clock decides as a debt; and the last block gives it what the offer
-- gives, whatever its stage.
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
  v_left pg_catalog.bool;
  v_after_plan pg_catalog.bool := false;
begin
  select t.status, coalesce(o.billing_policy, pl.billing_policy, 'default'),
         o.grace_days, o.shut_days, o.grace_until, o.shut_until,
         b.past_due_since, b.trial_ends_at, b.trial_offer_id, b.left_subscriptions is not null
    into v_status, v_wanted, v_grace_days, v_shut_days, v_grace_until, v_shut_until,
         v_since, v_trial_ends, v_offer, v_left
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
  if v_left and v_status <> 'closed' then
    v_after_plan := platform.offer_after_plan(p_tenant_id);
  end if;
  if v_sub_status is null and v_ever_subscribed and v_status <> 'closed' and not v_after_plan then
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

  -- The offer in force: of a running trial, one without an end (the rule at the top of 5998), and one that was taken
  -- after a plan, which has none either.
  if v_offer is not null
     and (v_state = 'trialing'
          or v_after_plan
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

-- The end. The body that stands goes on answering for everybody, by another name and for nobody to call; the
-- function the servers ask says of a company on an offer after its plan that nothing of it is over. (`keep_days`
-- is what the body says. A closed company is answered as any closed one.)
alter function platform_api.workspace_end(pg_catalog.uuid) set schema platform;
alter function platform.workspace_end(pg_catalog.uuid) rename to workspace_end_by_plan;
-- (With the rights of its one caller below, as every function of `platform`.)
alter function platform.workspace_end_by_plan(pg_catalog.uuid) security invoker;
revoke all on function platform.workspace_end_by_plan(pg_catalog.uuid)
  from public, erp_client, erp_admin;
comment on function platform.workspace_end_by_plan(pg_catalog.uuid) is
  'The rule of the end (5990 and later). Asked by platform_api.workspace_end (6190) alone; a change of the rule is made here.';

create function platform_api.workspace_end(p_tenant_id pg_catalog.uuid)
returns table (
  ends_at pg_catalog.timestamptz,
  would_end_at pg_catalog.timestamptz,
  ended_at pg_catalog.timestamptz,
  day_unknown pg_catalog.bool,
  open_until pg_catalog.timestamptz,
  held pg_catalog.bool,
  own_until pg_catalog.timestamptz,
  pay_opens_days pg_catalog.int4,
  gone_at pg_catalog.timestamptz,
  keep_days pg_catalog.int4,
  keep_until pg_catalog.timestamptz,
  delete_at pg_catalog.timestamptz,
  cancelled pg_catalog.bool
)
language plpgsql
stable
rows 1
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  select e.ends_at, e.would_end_at, e.ended_at, e.day_unknown, e.open_until, e.held, e.own_until,
         e.pay_opens_days, e.gone_at, e.keep_days, e.keep_until, e.delete_at, e.cancelled
    into ends_at, would_end_at, ended_at, day_unknown, open_until, held, own_until,
         pay_opens_days, gone_at, keep_days, keep_until, delete_at, cancelled
    from platform.workspace_end_by_plan(p_tenant_id) e;
  if platform.offer_after_plan(p_tenant_id)
     and exists (select 1 from platform.tenants t where t.id = p_tenant_id and t.status <> 'closed') then
    -- (Nothing of it is current, so `ends_at` and `would_end_at` are null already.)
    ended_at := null;
    day_unknown := false;
    open_until := null;
    held := false;
    own_until := null;
    -- Who pays what they owe is open for good, and for no number of days.
    pay_opens_days := null;
    gone_at := null;
    keep_until := null;
    delete_at := null;
    cancelled := false;
  end if;
  return next;
end;
$fn$;

revoke all on function platform_api.workspace_end(pg_catalog.uuid) from public;
grant execute on function platform_api.workspace_end(pg_catalog.uuid) to erp_client, erp_admin;

-- The rows of the running month (body of 5998, whose header and that of 0670 say every rule). Only `trial` differs:
-- a company on an offer after its plan uses for free what any other on such an offer does.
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
                -- An offer without an end, by the rule at the top of 5998.
                -- (A debt of the old plan makes nothing billable of who is on an offer after it.)
                when tb.trial_offer_id is not null and tb.trial_ends_at is null
                     and (tb.past_due_since is null or tb.left_subscriptions is not null)
                then exists (select 1 from platform.trial_offers f
                              where f.id = tb.trial_offer_id and f.days is null)
                     and (not exists (select 1 from auth.subscription s
                                       where s.reference_id = t.id
                                         and s.status not in ('incomplete', 'incomplete_expired',
                                                              'paused'))
                          or (tb.left_subscriptions is not null and platform.offer_after_plan(t.id)))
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

-- The price a company holds without a subscription that runs (body of 4245, which says the rules; `tenant_held_price`
-- answers the line of it). Only the last condition differs: the price that the version of an offer names is also
-- held by a company that took it after its plan. One that staff gave still comes before it, and what the signup
-- stored is not held again: a version that names none is paid at the price of now.
create or replace function platform.tenant_held_line(
  p_tenant_id pg_catalog.uuid,
  p_livemode pg_catalog.bool
) returns table (held_by pg_catalog.text, price_id pg_catalog.uuid)
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select held.by_what, held.price_id
    from platform.tenants t
    cross join lateral (
      select 1 as rule, 'given' as by_what, p.price_id,
             null::pg_catalog.timestamptz as made, null::pg_catalog.uuid as signup
        from platform.tenant_prices p
       where p.tenant_id = t.id and p.stripe_subscription_id is null
         and p.applied_at is null and p.ended_at is null
      union all
      select 2, 'offer', o.price_id, null, null
        from platform.tenant_billing b
        join platform.trial_offers o on o.id = b.trial_offer_id
       where b.tenant_id = t.id and b.offer_taken_at is not null and o.price_id is not null
      union all
      select 3, case when came.price_id = u.price_id then 'offer' else 'signup' end,
             u.price_id, u.created_at, u.id
        from platform.signups u
        left join platform.trial_offers came on came.id = u.trial_offer_id
        left join platform.tenant_billing b on b.tenant_id = t.id
       where u.tenant_id = t.id
         and (came.price_id is distinct from u.price_id
              or b.trial_offer_id is not distinct from came.id)
    ) held
    join platform.plan_prices l on l.id = held.price_id
   where t.id = p_tenant_id
     and l.plan_key = t.plan_key
     and l.livemode = p_livemode
     and not exists (
       select 1 from auth.subscription s
        where s.reference_id = p_tenant_id
          and case when held.rule = 1 then s.status in ('active', 'trialing', 'past_due')
                   when held.rule = 2 and platform.offer_after_plan(p_tenant_id) then false
                   else s.status not in ('incomplete', 'incomplete_expired', 'paused') end)
   order by held.rule, held.made desc, held.signup desc
   limit 1
$fn$;

-- Whose offer it is, for "once per person": the address of the company's newest use of an offer; of one that never had
-- any, that of its signup, else that of its billing user. Null: nobody is known.
create function platform.company_email_hash(p_tenant_id pg_catalog.uuid)
returns pg_catalog.text
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select coalesce(
    (select u.email_hash from platform.trial_uses u
      where u.tenant_id = p_tenant_id order by u.created_at desc, u.id desc limit 1),
    encode(sha256(convert_to(lower(coalesce(
      (select g.email from platform.signups g
        where g.tenant_id = p_tenant_id order by g.created_at desc, g.id desc limit 1),
      (select a.email from platform.tenant_billing b join auth."user" a on a.id = b.billing_user_id
        where b.tenant_id = p_tenant_id))), 'UTF8')), 'hex'))
$fn$;

revoke all on function platform.company_email_hash(pg_catalog.uuid) from public;

-- A company goes on with the next offer (body of 4242, where its refusals are listed). One that never had a
-- subscription: as before. New is one whose every subscription is over: the offer is the one its PLAN names, which
-- has no end and needs no card. Refused by name, the first that fits:
--   HAS_SUBSCRIPTION   one is current, also one that is cancelled to a day to come
--   DELETION_STARTED   its data is being removed
--   NOT_OPEN           it is closed
--   HAS_DEBT           something is owed (at the top of this file)
--   NOT_ENDED          access has not ended, or no day is known; or it is on an offer after its plan already
-- then NO_OFFER, OFFER_CHANGED, OFFER_NEEDS_CARD and ALREADY_USED as for anybody.
create or replace function platform_api.tenant_take_offer(
  p_tenant_id pg_catalog.uuid,
  p_version_id pg_catalog.uuid
) returns pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_tenant platform.tenants;
  v_billing platform.tenant_billing;
  v_present platform.trial_offers;
  v_next platform.trial_offers;
  v_state pg_catalog.text;
  v_email_hash pg_catalog.text;
  v_plan_key pg_catalog.text;
  v_ends_at pg_catalog.timestamptz;
  v_after_plan pg_catalog.bool;
  v_family pg_catalog.uuid;
  v_counted pg_catalog.bool;
begin
  perform pg_advisory_xact_lock(
    hashtextextended('auth.subscription:attach:' || p_tenant_id::pg_catalog.text, 0));
  select * into v_tenant from platform.tenants t where t.id = p_tenant_id for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  -- A statement after the two locks, so a payment that was just written is seen.
  v_after_plan := exists (select 1 from auth.subscription s
                           where s.reference_id = p_tenant_id
                             and s.status not in ('incomplete', 'incomplete_expired', 'paused'));
  if v_after_plan then
    perform 1 from auth.subscription s where s.reference_id = p_tenant_id order by s.id for share;
    if exists (select 1 from auth.subscription s
                where s.reference_id = p_tenant_id
                  and s.status not in ('incomplete', 'incomplete_expired',
                                       'canceled', 'unpaid', 'paused')) then
      raise exception 'HAS_SUBSCRIPTION';
    end if;
  end if;
  select * into v_billing from platform.tenant_billing b where b.tenant_id = p_tenant_id for update;
  perform 1 from platform.tenant_overrides o where o.tenant_id = p_tenant_id for update;
  select * into v_present from platform.trial_offers o where o.id = v_billing.trial_offer_id;
  select s.state into v_state from platform_api.billing_state(p_tenant_id) s;
  if v_after_plan then
    if platform.billing_deletion_begun(p_tenant_id) then
      raise exception 'DELETION_STARTED';
    end if;
    if v_tenant.status <> 'active' then
      raise exception 'NOT_OPEN';
    end if;
    if p_version_id = v_present.id and platform.offer_after_plan(p_tenant_id) then
      return jsonb_build_object('taken', false, 'planKey', v_tenant.plan_key, 'offerId', v_present.id);
    end if;
    if v_billing.past_due_since is not null then
      raise exception 'HAS_DEBT';
    end if;
    -- Without a debt and without a trial `shut` is the rule of the end.
    if v_state is distinct from 'shut' then
      raise exception 'NOT_ENDED';
    end if;
    select p.next_family into v_family from platform.plans p where p.key = v_tenant.plan_key;
    v_email_hash := platform.company_email_hash(p_tenant_id);
  else
    if v_tenant.status <> 'active' or not coalesce(
         v_state = 'trialing'
         or (v_state = 'restricted'
             and v_billing.trial_ends_at is not null and v_billing.past_due_since is null)
         or (v_state = 'active' and not v_present.card_required and v_present.days is null), false) then
      raise exception 'NOT_OPEN';
    end if;
    if p_version_id = v_present.id then
      return jsonb_build_object('taken', false, 'planKey', v_tenant.plan_key, 'offerId', v_present.id);
    end if;
    v_family := v_present.next_family;
    select u.email_hash into v_email_hash from platform.trial_uses u
     where u.tenant_id = p_tenant_id order by u.created_at desc, u.id desc limit 1;
  end if;
  if v_family is null or v_email_hash is null then
    raise exception 'NO_OFFER';
  end if;

  -- The plan's row comes before the family, so its key is read first and compared again below.
  select o.plan_key into v_plan_key from platform.trial_offers o
   where o.id = p_version_id and o.family = v_family;
  if not found then
    raise exception 'OFFER_CHANGED';
  end if;
  perform 1 from platform.plans p
    where p.key = v_plan_key and p.status = 'active' for key share;
  if not found then
    raise exception 'OFFER_CHANGED';
  end if;
  perform platform.trial_offer_family_lock(v_family);
  perform 1 from platform.trial_offers o
    where o.family = v_family order by o.id for no key update;
  select * into v_next from platform.trial_offers o
   where o.id = p_version_id and o.family = v_family;
  if not found
     or v_next.plan_key <> v_plan_key
     or not v_next.offered
     or v_next.status <> 'active'
     or (v_next.valid_until is not null and v_next.valid_until <= now()) then
    raise exception 'OFFER_CHANGED';
  end if;
  -- One company counts once per family, over its versions: who had it before needs no free place and takes none.
  v_counted := exists (
    select 1 from platform.trial_uses u join platform.trial_offers o on o.id = u.offer_id
     where u.tenant_id = p_tenant_id and o.family = v_family);
  if v_next.max_uses is not null and not v_counted
     and platform.offer_places_left(v_next.family, null, null) <= 0 then
    raise exception 'OFFER_CHANGED';
  end if;
  if v_next.card_required then
    raise exception 'OFFER_NEEDS_CARD';
  end if;
  if v_after_plan and v_next.days is not null then
    raise exception 'OFFER_CHANGED';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('platform.trial_uses:email:' || v_email_hash, 0));
  if v_next.days is null then
    if platform.trial_open_workspaces(v_email_hash, v_next.family, p_tenant_id)
       >= v_next.per_person then
      raise exception 'ALREADY_USED';
    end if;
  elsif exists (
      select 1 from platform.trial_uses u
        join platform.trial_offers o on o.id = u.offer_id
       where u.tenant_id = p_tenant_id and o.family = v_next.family and not u.no_end)
     or (v_next.scope <> 'prospect' and exists (
      select 1 from platform.trial_uses u
       where u.email_hash = v_email_hash and not u.card_required and not u.no_end
         and u.tenant_id is distinct from p_tenant_id)) then
    raise exception 'ALREADY_USED';
  end if;

  -- Null without an end.
  v_ends_at := now() + pg_catalog.make_interval(days => v_next.days);
  insert into platform.trial_uses
    (id, offer_id, email_hash, ip_hash, card_required, tenant_id, no_end)
  values (gen_random_uuid(), v_next.id, v_email_hash, null, false, p_tenant_id, v_next.days is null);
  if not v_counted then
    update platform.trial_offers o set uses = o.uses + 1 where o.id = v_next.id;
  end if;
  if v_after_plan then
    -- What it used until now is noted by the rule of the plan that ended, and stays owed where it is. (Every row
    -- this function writes from here on is locked already, so the meter's lock is still the last one.)
    perform platform.meter_note(array[p_tenant_id]);
  end if;
  -- The trigger `tenant_billing_offer_taken` clears a date to shut that is not after the new end.
  update platform.tenant_billing b
     set trial_offer_id = v_next.id, offer_taken_at = now(), updated_at = now(),
         left_subscriptions = case when v_after_plan then array(
           select s.id::pg_catalog.text from auth.subscription s
            where s.reference_id = p_tenant_id
              and s.status not in ('incomplete', 'incomplete_expired')
            order by s.id) end,
         state = case when v_after_plan then 'active' else b.state end,
         state_since = case when v_after_plan then now() else b.state_since end
   where b.tenant_id = p_tenant_id;
  -- Last: the triggers of these two take the lock of the token meter (0670).
  update platform.tenants t set plan_key = v_next.plan_key
   where t.id = p_tenant_id and t.plan_key <> v_next.plan_key;
  update platform.tenant_billing b set trial_ends_at = v_ends_at where b.tenant_id = p_tenant_id;
  if v_after_plan then
    -- Free from now on, also where neither of the two changed anything and the hour that notes it is to come.
    perform platform.meter_note(array[p_tenant_id]);
  end if;
  return jsonb_build_object('taken', true, 'planKey', v_next.plan_key, 'offerId', v_next.id);
end;
$fn$;

-- What `tenant_take_offer` would give a company now, or null (body of 4248): the rules of the two are kept together.
-- New, as there: a company whose plan ended, by the offer its plan names. And one that is cancelled and still open is
-- told the same offer with `from`, the day its access ends, in UTC: until then `tenant_take_offer` refuses it.
create or replace function platform_api.tenant_next_offer(p_tenant_id pg_catalog.uuid)
returns pg_catalog.jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_tenant platform.tenants;
  v_billing platform.tenant_billing;
  v_present platform.trial_offers;
  v_next platform.trial_offers;
  v_state pg_catalog.text;
  v_email_hash pg_catalog.text;
  v_after_plan pg_catalog.bool;
  v_family pg_catalog.uuid;
  v_from pg_catalog.timestamptz;
begin
  select * into v_tenant from platform.tenants t where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  v_after_plan := exists (select 1 from auth.subscription s
                           where s.reference_id = p_tenant_id
                             and s.status not in ('incomplete', 'incomplete_expired', 'paused'));
  if v_after_plan then
    -- First what most answer: their plan names none.
    select p.next_family into v_family from platform.plans p where p.key = v_tenant.plan_key;
    if v_family is null or v_tenant.status <> 'active' then
      return null;
    end if;
  end if;
  select * into v_billing from platform.tenant_billing b where b.tenant_id = p_tenant_id;
  select * into v_present from platform.trial_offers o where o.id = v_billing.trial_offer_id;
  if not v_after_plan then
    v_family := v_present.next_family;
  end if;
  if v_family is null then
    return null;
  end if;
  select s.state into v_state from platform_api.billing_state(p_tenant_id) s;
  if v_after_plan then
    if v_billing.past_due_since is not null or platform.billing_deletion_begun(p_tenant_id) then
      return null;
    end if;
    if v_state is distinct from 'shut' then
      -- (Null for one on an offer after its plan, for one that runs on, and while no day is known.)
      select e.open_until into v_from
        from platform_api.workspace_end(p_tenant_id) e
       where e.ends_at is not null or e.ended_at is not null;
      if v_from is null then
        return null;
      end if;
    end if;
    v_email_hash := platform.company_email_hash(p_tenant_id);
  else
    if v_tenant.status <> 'active' or not coalesce(
         v_state = 'trialing'
         or (v_state = 'restricted'
             and v_billing.trial_ends_at is not null and v_billing.past_due_since is null)
         or (v_state = 'active' and not v_present.card_required and v_present.days is null), false) then
      return null;
    end if;
    select u.email_hash into v_email_hash from platform.trial_uses u
     where u.tenant_id = p_tenant_id order by u.created_at desc, u.id desc limit 1;
  end if;
  if v_email_hash is null then
    return null;
  end if;

  -- An offer that follows itself is the one the company is on: nothing to take. (Not after a plan: it is on none.)
  select * into v_next from platform.trial_offers o
   where o.family = v_family and o.offered and o.status = 'active'
     and (v_after_plan or o.id <> v_present.id) and not o.card_required
     and not (v_after_plan and o.days is not null)
     -- (Still good on the day it can be taken from, which is told with it and may have passed already.)
     and (o.valid_until is null or o.valid_until > greatest(v_from, now()))
     -- (One company counts once per family, as there.)
     and (o.max_uses is null
          or exists (select 1 from platform.trial_uses u join platform.trial_offers f on f.id = u.offer_id
                      where u.tenant_id = p_tenant_id and f.family = o.family)
          or platform.offer_places_left(o.family, null, null) > 0)
     and exists (select 1 from platform.plans p where p.key = o.plan_key and p.status = 'active');
  if not found then
    return null;
  end if;
  if v_next.days is null then
    if platform.trial_open_workspaces(v_email_hash, v_next.family, p_tenant_id)
       >= v_next.per_person then
      return null;
    end if;
  elsif exists (
      select 1 from platform.trial_uses u
        join platform.trial_offers o on o.id = u.offer_id
       where u.tenant_id = p_tenant_id and o.family = v_next.family and not u.no_end)
     or (v_next.scope <> 'prospect' and exists (
      select 1 from platform.trial_uses u
       where u.email_hash = v_email_hash and not u.card_required and not u.no_end
         and u.tenant_id is distinct from p_tenant_id)) then
    return null;
  end if;

  return (
    select jsonb_build_object(
             'id', v_next.id,
             'planKey', v_next.plan_key,
             'title', v_next.title,
             'description', v_next.description,
             'days', v_next.days,
             'recordTypes', to_jsonb(v_next.record_types),
             'featuresOff', to_jsonb(v_next.features_off),
             'limits', v_next.limits,
             'features', (
               select coalesce(jsonb_agg(k.key order by k.key collate "C"), jsonb_build_array())
                 from (select pf.feature_key as key
                         from platform.plan_features pf
                        where pf.plan_key = p.key
                          and coalesce(g.features -> pf.feature_key, 'null'::pg_catalog.jsonb)
                              <> 'false'::pg_catalog.jsonb
                       union
                       select e.key
                         from jsonb_each(coalesce(g.features, jsonb_build_object())) e
                        where e.value = 'true'::pg_catalog.jsonb) k),
             'planLimits', coalesce(p.limits, jsonb_build_object())
                           || coalesce(g.limits, jsonb_build_object()))
           || case when v_from is null then jsonb_build_object()
                   else jsonb_build_object('from',
                     to_char(v_from at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) end
      from platform.plans p
      left join platform.tenant_overrides g on g.tenant_id = p_tenant_id
     where p.key = v_next.plan_key);
end;
$fn$;
