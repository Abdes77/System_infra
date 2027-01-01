-- A hold written after the closing keeps no closed workspace (track TUI26, step TUI26S04b; autobuild/SPEC.md,
-- D15 and D19). Additive; the body of `workspace_end` of 5996 is replaced, its name, arguments, columns and
-- rights stay, and 5990 to 5997 stay as they are.
--
-- The deletion of a closed workspace first ends what it has left at Stripe. Of an `unpaid` subscription whose
-- debt nobody had heard of, that end is the first word, so `auth_subscription_save` gives the 14 days of D15, and
-- 5996 took that dated hold into the day the data is kept until: the deletion put itself off by 97 days. A closed
-- workspace is open for nobody, so such a hold gives it nothing.
--
-- But a hold takes the place of the one that stood (`billing_end_hold_write` keeps the later day of the two), and
-- no day that was answered before may become an earlier one by it. So where one may have stood at the closing, what
-- it can have given at most still counts: see below. Only `delete_at` and `keep_until` of a closed workspace
-- change, and never to a later day than 5996 answered. Nothing here opens or shuts anybody, and no row is written.

-- Who is gone, since when, and until when the data is kept: the columns of decision D7, one row. Both servers
-- and the lifecycle read it, nobody computes it again.
--   ends_at         the planned last paid day while each current subscription is cancelled;
--   would_end_at    the last paid day a cancellation made now would have, while one runs on;
--   ended_at        the last paid day of a workspace ended because it was cancelled; null while a debt decides;
--   day_unknown     it ended and no day is known: it stays open;
--   open_until      the day access ends or ended, of an ended workspace and of one that is cancelled; `held`:
--                   it has no day yet. Null, and false, when it is closed or a debt decides;
--   own_until       the same without the dates staff gave;
--   pay_opens_days  the days paying a debt opens it for, when its subscriptions are over;
--   gone_at         null while anybody can use it or a debt decides. Closed: since its closing. Ended: since
--                   access ended, or, when that is later, since its clock was last written or the period of a
--                   subscription left behind ended (never later than now). Never before
--                   `tenant_overrides.gone_floor`;
--   keep_days       90, or 30 for a trial without a card that never subscribed; more when somebody chose more;
--   keep_until      as `delete_at`, or while it is open `keep_days` from the day it would be gone;
--   delete_at       `keep_days` from `gone_at`. Of a closed one from the latest of `gone_at`, its last paid
--                   day and the dated day it would be open until, both also when they are still to come (D19).
--                   So while a subscription runs on at Stripe the day moves on with each period. One that
--                   nobody paid for and that ends after the closing brings no later day by that, nor does a
--                   dated hold that was written after it;
--   cancelled       it is over because an end was asked for; the subscription that was over last decides, and
--                   it says yes when an end had been asked for on it, a debt paid since or not (D13, D15). Of
--                   one that ended before 5990, without a note, only its two columns say so; when
--                   they do not, a day in `ended_at` does. One left behind `unpaid` or `paused` counts as over
--                   with its period; of two that were over in one moment each has to say yes. It has no say in
--                   access, and no other column follows from it. Never null.
-- `TENANT_NOT_FOUND`.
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
    if exists (select 1 from platform.tenant_billing b
                where b.tenant_id = p_tenant_id and b.end_hold_at > v_closed_at
                  and b.end_hold_until <> 'infinity') then
      -- Written after the closing: it says nothing, but for the one that stood at the closing. A day it cannot
      -- have given itself is that one's. Otherwise nothing tells that one's day: it gave 14 days from the closing
      -- at most, and only where a subscription was over by then, or ran then and ended since: one whose
      -- cancellation had no day in its row had a hold too (5990, DATA). That is not asked any more once the days
      -- that are kept have passed, when the deletion itself ends what is left.
      select least(v_until, greatest(v_paid, o.grace_until, o.shut_until,
               case when b.end_hold_until > greatest(b.end_hold_for, b.end_hold_at + h.days) then b.end_hold_until
                    when b.end_hold_at < v_closed_at + v_keep and exists (
                      select 1 from auth.subscription s
                        left join platform.billing_end_checks c
                          on c.stripe_subscription_id = s.stripe_subscription_id
                       where s.reference_id = p_tenant_id and s.status = 'canceled'
                         and (coalesce(s.ended_at, s.cancel_at, s.period_end) <= v_closed_at
                              or not coalesce(c.period_unpaid, false))) then
                      least(b.end_hold_until, v_closed_at + h.days) end))
        into v_until
        from platform.tenant_billing b
        left join platform.tenant_overrides o on o.tenant_id = b.tenant_id
       cross join (select platform.billing_end_days() * '24 hours'::pg_catalog.interval as days) h
       where b.tenant_id = p_tenant_id and v_until is not null;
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
       order by case when s.status = 'canceled' then coalesce(s.ended_at, s.cancel_at, s.period_end)
                     else s.period_end end desc nulls last, left_us
       limit 1), false);
  end if;
  return next;
end;
$fn$;
