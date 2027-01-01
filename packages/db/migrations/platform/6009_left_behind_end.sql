-- `cancelled` of `platform_api.workspace_end` and the late end of a subscription left behind (finding TUI26-F2;
-- 6002 settled the same for the days). Additive: the body of 5999 with one change, and the grants stay.
--
-- Whether a workspace is over because its customer left is said by the subscription that was paid last. One that
-- ended while nobody paid its last period (`period_unpaid`) is placed by the end of that period, as it was
-- while it stood `unpaid` or `paused`, and not by the day it was ended at last. So its end changes no answer. No day
-- that the function answers changes.
create or replace function platform_api.workspace_end(p_tenant_id pg_catalog.uuid)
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
declare
  v_closed pg_catalog.bool;
  v_closed_at pg_catalog.timestamptz;
  v_clock_at pg_catalog.timestamptz;
  v_floor pg_catalog.timestamptz;
  v_trial pg_catalog.bool;
  v_chosen pg_catalog.int4;
  v_subscribed pg_catalog.bool;
  v_running pg_catalog.bool;
  v_over pg_catalog.bool;
  v_owes pg_catalog.bool;
  v_planned pg_catalog.bool;
  v_last pg_catalog.timestamptz;
  v_open pg_catalog.timestamptz;
  v_own pg_catalog.timestamptz;
  v_left pg_catalog.timestamptz;
  v_keep pg_catalog.interval;
  v_paid pg_catalog.timestamptz;
  v_until pg_catalog.timestamptz;
  v_hold pg_catalog.timestamptz;
  v_hold_at pg_catalog.timestamptz;
  v_from pg_catalog.timestamptz;
begin
  select t.status = 'closed', t.closed_at, b.clock_event_at, o.gone_floor, b.trial_ends_at is not null,
         r.closed_keep_days
    into v_closed, v_closed_at, v_clock_at, v_floor, v_trial, v_chosen
    from platform.tenants t
    left join platform.tenant_billing b on b.tenant_id = t.id
    left join platform.tenant_overrides o on o.tenant_id = t.id
    left join platform.tenant_retention r on r.tenant_id = t.id
   where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  select e.subscribed, e.running, e.all_over, e.owes, e.planned, e.last_day, e.open_until, e.own_until,
         e.left_until
    into v_subscribed, v_running, v_over, v_owes, v_planned, v_last, v_open, v_own, v_left
    from platform.subscription_end(p_tenant_id) e;

  if v_running then
    if v_planned then ends_at := v_last; else would_end_at := v_last; end if;
  end if;
  if v_over and not v_owes then
    ended_at := v_last;
  end if;
  day_unknown := v_over and not v_owes and v_last is null;
  held := false;
  if not v_closed and not v_owes and (v_over or v_planned) and v_last is not null then
    held := v_open = 'infinity';
    open_until := nullif(v_open, 'infinity');
    own_until := v_own;
  end if;
  if not v_closed and v_over and v_owes then
    pay_opens_days := platform.billing_end_days();
  end if;

  if v_closed then
    gone_at := greatest(v_closed_at, v_floor);
  elsif ended_at is not null and open_until <= now() then
    gone_at := greatest(open_until, v_floor);
    -- (`least` leaves a null out, so what is not known is asked for by name.)
    if v_clock_at is not null or v_left is not null then
      gone_at := greatest(gone_at, least(greatest(v_clock_at, v_left), now()));
    end if;
  end if;
  keep_days := greatest(case when v_trial and not v_subscribed then 30 else 90 end, v_chosen);
  v_keep := keep_days * '24 hours'::pg_catalog.interval;
  v_from := gone_at;
  if v_closed and gone_at is not null then
    v_paid := v_last;
    v_until := v_open;
    if exists (
      select 1 from auth.subscription s
        join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
       where s.reference_id = p_tenant_id and s.status = 'canceled' and c.period_unpaid
         and coalesce(s.ended_at, s.cancel_at) > v_closed_at) then
      -- One that nobody paid for ended after the closing, by the deletion itself say. That is no day that was
      -- paid: it counts as while it was left behind, by what its last invoice paid (`subscription_end`, 5993).
      select max(greatest(p.day,
               case when s.status in ('active', 'trialing', 'past_due', 'canceled')
                         and (s.status = 'canceled' and c.period_unpaid
                              and coalesce(s.ended_at, s.cancel_at) > v_closed_at) is not true then
                 platform.subscription_last_day(s.status, s.ended_at, s.cancel_at, s.period_end,
                                                s.cancel_at_period_end, c.period_unpaid)
               end))
        into v_paid
        from auth.subscription s
        left join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
       cross join lateral (
         select case when c.paid_until is not null
                          and (c.period_unpaid or s.status in ('unpaid', 'paused'))
                     then least(c.paid_until, s.period_end) end as day) p
       where s.reference_id = p_tenant_id
         and s.status not in ('incomplete', 'incomplete_expired');
      -- And a date staff gave since a hold without a day keeps its 14 days, as in `subscription_end`.
      select case when v_paid is not null then
               greatest(v_paid, nullif(b.end_hold_until, 'infinity'), o.grace_until, o.shut_until,
                        case when b.end_hold_until = 'infinity'
                                  and greatest(o.grace_until, o.shut_until) > b.end_hold_at then
                          b.end_hold_at + platform.billing_end_days() * '24 hours'::pg_catalog.interval end) end
        into v_until
        from (select p_tenant_id as id) t
        left join platform.tenant_billing b on b.tenant_id = t.id
        left join platform.tenant_overrides o on o.tenant_id = t.id;
    end if;
    select b.end_hold_until, b.end_hold_at into v_hold, v_hold_at
      from platform.tenant_billing b
     where b.tenant_id = p_tenant_id and b.end_hold_until <> 'infinity';
    if v_hold_at > v_closed_at then
      -- Written after the closing. A day its own 14 cannot have given is that of one that stood; else one that
      -- stood gave 14 days from the closing at most, and counts unless an automatic deletion ended
      -- what was left.
      -- (Its start is by the clock of a server, so it may seem some moments later than what came of it.)
      if v_hold <= v_hold_at + platform.billing_end_days() * '24 hours'::pg_catalog.interval then
        v_hold := case
          when v_hold_at >= v_closed_at + v_keep and exists (
            select 1 from platform.tenant_operations op
             where op.tenant_id = p_tenant_id and op.kind = 'delete' and op.requested_by is null
               and op.started_at <= v_hold_at + '5 minutes'::pg_catalog.interval
               and (op.finished_at is null or op.finished_at >= v_hold_at)) then null
          else least(v_hold, v_closed_at + platform.billing_end_days() * '24 hours'::pg_catalog.interval) end;
      end if;
      select least(v_until, greatest(v_paid, v_hold, o.grace_until, o.shut_until)) into v_until
        from (select p_tenant_id as id) t
        left join platform.tenant_overrides o on o.tenant_id = t.id
       where v_until is not null;
    end if;
    if v_paid is null then
      -- No day that was paid is known (any more): what a hold gave stands all the same.
      v_until := v_hold;
    end if;
    -- (`greatest` leaves a null out: no last paid day, or a hold without a day, gives none.)
    v_from := greatest(gone_at, v_paid, nullif(v_until, 'infinity'));
  end if;
  delete_at := v_from + v_keep;
  keep_until := coalesce(delete_at,
    case when v_running or (v_over and not v_owes) then nullif(v_open, 'infinity') + v_keep end);
  cancelled := false;
  if v_over and (v_owes or ended_at is not null) then
    -- Each end since this migration has a note (`auth_subscription_save`).
    cancelled := coalesce((
      select coalesce(c.end_asked, false) or coalesce(s.cancel_at_period_end, false)
             or s.cancel_at is not null
             or (not v_owes and s.status = 'canceled' and c.stripe_subscription_id is null) as left_us
        from auth.subscription s
        left join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
       where s.reference_id = p_tenant_id
         and s.status in ('canceled', 'unpaid', 'paused')
       order by case when s.status = 'canceled' and c.period_unpaid is not true
                       then coalesce(s.ended_at, s.cancel_at, s.period_end)
                     else s.period_end end desc nulls last, left_us
       limit 1), false);
  end if;
  return next;
end;
$fn$;
