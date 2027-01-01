-- Only the invoice that was paid counts (track TUI26, step TUI26S02f; autobuild/SPEC.md, decision D16).
-- Additive; the bodies of 5990 named below are replaced, 5990 to 5992 stay as they are.
--
-- The server tells which subscription an invoice was for and the last day of the period it was for
-- (`billing_invoice_paid`), as Stripe names both. Before, a payment said only that somebody paid, and the
-- period of every subscription Stripe had given up counted: a small old invoice paid a year.
--
-- 1. `billing_end_checks.paid_until` keeps that day. It is a fact that nothing takes back: only a later one
--    takes its place. So the payment and the end can be told in any order, and as often as they come.
-- 2. `platform.subscription_end` counts it for a subscription that is `unpaid`, `paused` or was when it
--    ended, never beyond the period the row names: what was changed or credited since is not paid.
-- 3. A payment opens a workspace that is over by a debt for 14 days, as before, whatever was paid (D6). It
--    gives no period by that, and settles the debt of the subscription it was for; of all when Stripe says
--    that nothing is owed any more, which is when a clock stops.
-- 4. `billing_clock_save` has one argument more, with a default. A server from before names nothing and calls
--    with four: it gives what it gave, the period of each one that was given up. Nobody loses a day by the
--    server that took his event.
-- 5. Every save of a subscription takes the row of the workspace first. That of a running one took its own row
--    alone, so beside a deletion each could wait for the other: it held its row and waited for the lock of the
--    AI meter, which the deletion held from the subscription before it, and waited for that row
--    (packages/server-admin/test/trials/lock-order.test.ts).
-- 6. What was paid before this release was told to nobody. So the period of each subscription that is `active`
--    when this comes is noted as paid, as an end out of `active` counts it (D2): without that, who paid a year
--    before the release would lose it by a small invoice that fails after it, even when he pays that one too.
--    One that is not `active` then, or began a moment ago, is noted where its whole period stands among what
--    was paid (`revenue_entries`): the year of who owes a small invoice on that day.
-- 7. The first invoice of a signup is told before its workspace is there. It is noted by the subscription
--    alone, which no workspace has yet: else each customer's first period, a year say, would count as unpaid.
--
-- Locks, in the order of 5990: `tenants`, `auth.subscription`, `tenant_billing`, `tenant_overrides`,
-- `billing_end_checks`, the AI meter.

alter table platform.billing_end_checks add column paid_until timestamptz;
comment on column platform.billing_end_checks.paid_until is
  'The last day of the latest period an invoice of it paid, as Stripe names it on that invoice.';

-- The body of 5990, plus: the period an invoice paid gives its last day where Stripe gave the subscription up
-- (`p.day`), also while it is only left behind: it is the same day before its end is told and after. One with
-- such a day after its end is not `given_up`, as before when its period was paid.
create or replace function platform.subscription_end(p_tenant_id pg_catalog.uuid)
returns table (
  subscribed pg_catalog.bool,
  running pg_catalog.bool,
  all_over pg_catalog.bool,
  owes pg_catalog.bool,
  planned pg_catalog.bool,
  last_day pg_catalog.timestamptz,
  open_until pg_catalog.timestamptz,
  own_until pg_catalog.timestamptz,
  left_until pg_catalog.timestamptz,
  hold_day pg_catalog.timestamptz
)
language plpgsql
stable
rows 1
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_all_canceled pg_catalog.bool;
  v_since pg_catalog.timestamptz;
  v_hold_for pg_catalog.timestamptz;
  v_hold_at pg_catalog.timestamptz;
  v_hold_until pg_catalog.timestamptz;
  v_grace_until pg_catalog.timestamptz;
  v_shut_until pg_catalog.timestamptz;
  v_staff pg_catalog.timestamptz;
begin
  select coalesce(bool_or(d.status <> 'paused'), false),
         coalesce(bool_or(d.is_current), false),
         coalesce(bool_or(d.status = 'canceled')
                  and bool_and(d.status in ('canceled', 'unpaid', 'paused')), false),
         coalesce(bool_and(d.status = 'canceled'), false),
         coalesce(bool_and(d.at_period_end or d.cancel_at is not null) filter (where d.is_current), false),
         -- One that runs and has no day: the day of the whole is not known.
         case when not coalesce(bool_or(d.is_current and d.day is null), false) then max(d.day) end,
         max(d.period_end) filter (where d.status in ('unpaid', 'paused')),
         max(d.day) filter (where not d.given_up)
    into subscribed, running, all_over, v_all_canceled, planned, last_day, left_until, hold_day
    from (select s.status, s.cancel_at, s.period_end, coalesce(s.cancel_at_period_end, false) as at_period_end,
                 s.status in ('active', 'trialing', 'past_due') as is_current,
                 s.status = 'canceled' and coalesce(c.period_unpaid, false)
                   and coalesce(p.day <= coalesce(s.ended_at, s.cancel_at), true) as given_up,
                 greatest(p.day,
                          case when s.status in ('active', 'trialing', 'past_due', 'canceled') then
                            platform.subscription_last_day(s.status, s.ended_at, s.cancel_at, s.period_end,
                                                           s.cancel_at_period_end, c.period_unpaid)
                          end) as day
            from auth.subscription s
            left join platform.billing_end_checks c
              on c.stripe_subscription_id = s.stripe_subscription_id
            -- (`least` leaves a null out: a row without a period names no end of it.)
           cross join lateral (
             select case when c.paid_until is not null
                              and (c.period_unpaid or s.status in ('unpaid', 'paused'))
                         then least(c.paid_until, s.period_end) end as day) p
           where s.reference_id = p_tenant_id
             and s.status not in ('incomplete', 'incomplete_expired')) d;

  select b.past_due_since, b.end_hold_for, b.end_hold_at, b.end_hold_until, o.grace_until, o.shut_until
    into v_since, v_hold_for, v_hold_at, v_hold_until, v_grace_until, v_shut_until
    from (select p_tenant_id as id) t
    left join platform.tenant_billing b on b.tenant_id = t.id
    left join platform.tenant_overrides o on o.tenant_id = t.id;

  hold_day := case when last_day is not null then coalesce(hold_day, last_day) end;
  if v_hold_for is null or hold_day is null or hold_day > v_hold_for then
    v_hold_until := null;
  end if;
  owes := v_since is not null
          and not coalesce(all_over and v_all_canceled and v_since >= last_day
                           and not (coalesce(v_hold_until = 'infinity', false) and v_since < v_hold_at),
                           false);

  if last_day is not null then
    v_staff := greatest(v_grace_until, v_shut_until);
    own_until := last_day;
    if v_hold_until = 'infinity' then
      -- A date staff gave since then takes its place, but never one too near to tell anybody.
      open_until := case when v_staff > v_hold_at then
          greatest(last_day, v_staff,
                   v_hold_at + platform.billing_end_days() * '24 hours'::pg_catalog.interval)
        else v_hold_until end;
    else
      own_until := greatest(last_day, v_hold_until);
      open_until := greatest(own_until, v_staff);
    end if;
  end if;
  return next;
end;
$fn$;

revoke all on function platform.subscription_end(pg_catalog.uuid) from public;

-- An invoice of the subscription was paid whose period ends on `p_until`: noted, whatever the state of the
-- workspace, its clock or the order of the events. One that ended has its period already unless it was given
-- up, and such a one has a note since 5990; no note is made for one that ended before, since without one its
-- end counts as asked for (`workspace_end`). The last paid day may move by it: a hold that stood goes on
-- standing. Answers whether anything new was noted; false too for a workspace without that subscription.
-- `p_tenant_id` null: the workspace that bought it is not made yet. Only for a subscription no workspace has;
-- false when one has it by now, and then it is told again with its name.
create function platform_api.billing_invoice_paid(
  p_tenant_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text,
  p_until pg_catalog.timestamptz
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_status pg_catalog.text;
  v_was pg_catalog.timestamptz;
begin
  if p_until is null then
    return false;
  end if;
  if p_tenant_id is null then
    if coalesce(p_stripe_subscription_id, '') = ''
       or exists (select 1 from auth.subscription s
                   where s.stripe_subscription_id = p_stripe_subscription_id) then
      return false;
    end if;
    insert into platform.billing_end_checks as c (stripe_subscription_id, paid_until)
    values (p_stripe_subscription_id, p_until)
    on conflict (stripe_subscription_id) do update set paid_until = excluded.paid_until
     where c.paid_until is null or c.paid_until < excluded.paid_until;
    return found;
  end if;
  perform 1 from platform.tenants t where t.id = p_tenant_id for no key update;
  perform 1 from platform.tenant_billing b where b.tenant_id = p_tenant_id for update;
  -- (Read without its lock: a save that ends it holds the row of the workspace.)
  select s.status into v_status
    from auth.subscription s
   where s.stripe_subscription_id = p_stripe_subscription_id and s.reference_id = p_tenant_id;
  if not found then
    return false;
  end if;
  select e.hold_day into v_was from platform.subscription_end(p_tenant_id) e;
  if v_status in ('canceled', 'incomplete_expired') then
    update platform.billing_end_checks c set paid_until = p_until
     where c.stripe_subscription_id = p_stripe_subscription_id
       and (c.paid_until is null or c.paid_until < p_until);
  else
    insert into platform.billing_end_checks as c (stripe_subscription_id, paid_until)
    values (p_stripe_subscription_id, p_until)
    on conflict (stripe_subscription_id) do update set paid_until = excluded.paid_until
     where c.paid_until is null or c.paid_until < excluded.paid_until;
  end if;
  if not found then
    return false;
  end if;
  update platform.tenant_billing b
     set end_hold_for = e.hold_day
    from platform.subscription_end(p_tenant_id) e
   where b.tenant_id = p_tenant_id and b.end_hold_for >= v_was and b.end_hold_for < e.hold_day;
  return true;
end;
$fn$;

revoke all on function platform_api.billing_invoice_paid(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz) from public;
grant execute on function platform_api.billing_invoice_paid(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz) to erp_client, erp_admin;

-- A debt was paid, by a server that says of which subscription: what was heard of the debt of that one is over
-- (null: of all of them, when Stripe says that nothing is owed), and the next one is a new debt with 14 days of
-- its own (D15). It gives no period; that is `billing_invoice_paid`'s. The rest as `billing_debt_paid` and
-- `billing_end_paid` (5990) have it:
--   the workspace can go on   the hold such a debt gave goes, and no later end can use it;
--   it is over (`p_over`)     open for 14 days from now (D6). One that is only left behind may run again: its
--                             debt counts as heard of now, so that this hold goes when it does.
-- Answers the day the hold stands until; null where none is written. The caller holds the rows of `tenants` and
-- `tenant_billing`.
create function platform.billing_debt_settled(
  p_tenant_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text,
  p_over pg_catalog.bool
) returns pg_catalog.timestamptz
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if not p_over then
    update platform.tenant_billing b
       set end_hold_for = null, end_hold_at = null, end_hold_until = null
      from auth.subscription s
      join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
     where b.tenant_id = p_tenant_id and s.reference_id = p_tenant_id
       and b.end_hold_until = c.debt_heard_at
                              + platform.billing_end_days() * '24 hours'::pg_catalog.interval;
  end if;
  update platform.billing_end_checks c
     set debt_known = false, day_stands = false,
         debt_heard_at = case when p_over and s.status in ('unpaid', 'paused') then now() end
    from auth.subscription s
   where s.reference_id = p_tenant_id
     and s.stripe_subscription_id = c.stripe_subscription_id
     and (p_stripe_subscription_id is null or c.stripe_subscription_id = p_stripe_subscription_id)
     and (c.debt_heard_at is not null or c.debt_known);
  if not p_over then
    return null;
  end if;
  return platform.billing_end_hold_write(p_tenant_id, null, null, null);
end;
$fn$;

revoke all on function platform.billing_debt_settled(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.bool) from public;

-- The body of 5990, plus `p_paid`: the subscription whose invoice was paid, when the clock is told to stop
-- while none runs. Its debt alone is settled then, and the period is what `billing_invoice_paid` was told. Null:
-- a server from before, which calls with four arguments; what 5990 did stands for it. A function gets no new
-- argument by `create or replace`, and beside the old one a call with four would fit both, so that one goes,
-- in the transaction of this migration: no call finds none.
drop function platform_api.billing_clock_save(
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.timestamptz, pg_catalog.timestamptz);
create function platform_api.billing_clock_save(
  p_tenant_id pg_catalog.uuid,
  p_since pg_catalog.timestamptz,
  p_seen pg_catalog.timestamptz,
  p_as_of pg_catalog.timestamptz,
  p_paid pg_catalog.text default null
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_at pg_catalog.timestamptz;
  v_since pg_catalog.timestamptz;
  v_open pg_catalog.bool;
begin
  select t.status <> 'closed' into v_open
    from platform.tenants t where t.id = p_tenant_id for no key update;
  select b.clock_event_at, b.past_due_since into v_at, v_since
    from platform.tenant_billing b where b.tenant_id = p_tenant_id for update;
  perform 1 from platform.tenant_overrides o where o.tenant_id = p_tenant_id for update;
  if v_at is distinct from p_seen then
    return false;
  end if;
  if p_since is null and v_since is null and exists (
    select 1 from auth.subscription s
      join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
     where s.reference_id = p_tenant_id
       and (c.debt_known or c.paid_at is not null or (c.debt_heard_at is not null and not c.end_asked))
  ) then
    if not (select e.all_over from platform.subscription_end(p_tenant_id) e) then
      if p_paid is null then
        perform platform.billing_debt_paid(p_tenant_id, null);
      else
        perform platform.billing_debt_settled(p_tenant_id, p_paid, false);
      end if;
    elsif v_open and exists (
      select 1 from auth.subscription s
        join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
       where s.reference_id = p_tenant_id and c.debt_heard_at is not null and not c.end_asked
         and not platform.billing_over_by_another(p_tenant_id, c.debt_heard_at, false)
    ) then
      if p_paid is null then
        perform platform.billing_end_paid(p_tenant_id);
      else
        perform platform.billing_debt_settled(p_tenant_id, p_paid, true);
      end if;
    end if;
  end if;
  perform platform_api.billing_set_past_due(p_tenant_id, p_since);
  update platform.tenant_billing b
     set clock_event_at = date_trunc('milliseconds', greatest(v_at, p_as_of))
   where b.tenant_id = p_tenant_id;
  return true;
end;
$fn$;

revoke all on function platform_api.billing_clock_save(
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.timestamptz, pg_catalog.timestamptz, pg_catalog.text) from public;
grant execute on function platform_api.billing_clock_save(
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.timestamptz, pg_catalog.timestamptz, pg_catalog.text)
  to erp_client, erp_admin;

-- The body of 5990, but for a payment (`p_end` null): it gives the 14 days and no period. The clock is about to
-- stop because Stripe says that nothing is owed, whichever event was the occasion, so every debt is over; what
-- was paid is known from the invoice alone. No server from before calls it (5990 comes with this one). The note
-- of an unpaid period stays now when a debt is paid, so it counts here only while its debt is known.
create or replace function platform_api.billing_end_hold(
  p_tenant_id pg_catalog.uuid,
  p_end pg_catalog.timestamptz
) returns pg_catalog.timestamptz
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_owes pg_catalog.bool;
  v_open pg_catalog.bool;
begin
  select t.status <> 'closed' into v_open
    from platform.tenants t where t.id = p_tenant_id for no key update;
  if not found then
    return null;
  end if;
  if p_end is null then
    -- The clock's row first: a stop that is under way ends before it is judged whether the clock runs.
    select b.past_due_since is not null into v_owes
      from platform.tenant_billing b where b.tenant_id = p_tenant_id for update;
    if (select e.pay_opens_days from platform_api.workspace_end(p_tenant_id) e) is null then
      if v_owes and not (select e.all_over from platform.subscription_end(p_tenant_id) e) then
        perform platform.billing_debt_settled(p_tenant_id, null, false);
      elsif v_owes and v_open and exists (
        select 1 from auth.subscription s
          join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
         where s.reference_id = p_tenant_id and s.status = 'canceled' and not c.end_asked
           and not coalesce(s.cancel_at_period_end, false) and s.cancel_at is null
           and (c.debt_heard_at is not null or (c.period_unpaid and c.debt_known))
           and not platform.billing_over_by_another(p_tenant_id, coalesce(c.debt_heard_at, s.ended_at), false)
      ) then
        return nullif(platform.billing_debt_settled(p_tenant_id, null, true), 'infinity');
      end if;
      return null;
    end if;
    return nullif(platform.billing_debt_settled(p_tenant_id, null, true), 'infinity');
  end if;
  return nullif(platform.billing_end_hold_write(p_tenant_id, p_end, null, null), 'infinity');
end;
$fn$;

revoke all on function platform_api.billing_end_hold(pg_catalog.uuid, pg_catalog.timestamptz) from public;
grant execute on function platform_api.billing_end_hold(pg_catalog.uuid, pg_catalog.timestamptz)
  to erp_client, erp_admin;

-- The body of 5990, but for two things. The row of the workspace is locked first by every save, and not only by
-- that of an end, of one given up or of one whose debt is over (point 5 above); a server's save holds it
-- already (`billing_subscription_save`, 5981). And a save of one that is left behind moves a hold along, as an
-- end does: the period it brings may let a payment count further.
create or replace function platform_api.auth_subscription_save(p_row pg_catalog.jsonb)
returns setof pg_catalog.jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, pg_temp
as $$
declare
  v_column pg_catalog.text;
  v_saved pg_catalog.jsonb;
  v_reference pg_catalog.uuid;
  v_was pg_catalog.text;
  v_has_end pg_catalog.bool;
  v_asked pg_catalog.bool;
  v_owes pg_catalog.bool;
  v_ours pg_catalog.bool;
  v_hold pg_catalog.bool := false;
  v_gave_up pg_catalog.bool := false;
  v_heard pg_catalog.timestamptz;
  v_known pg_catalog.bool;
  v_before pg_catalog.timestamptz;
  v_stands pg_catalog.bool;
  v_paid pg_catalog.bool := false;
  v_over pg_catalog.bool;
  v_hold_day pg_catalog.timestamptz;
begin
  select k into v_column from jsonb_object_keys(p_row) k
   where k <> all (array['id', 'plan', 'reference_id', 'stripe_subscription_id',
                         'stripe_customer_id', 'status', 'seats', 'period_start', 'period_end',
                         'trial_start', 'trial_end', 'cancel_at',
                         'cancel_at_period_end', 'canceled_at', 'ended_at', 'billing_interval'])
   limit 1;
  if v_column is not null then
    raise exception 'AUTH_COLUMN_NOT_WRITABLE' using detail = v_column;
  end if;
  if p_row is null or coalesce(p_row ->> 'stripe_subscription_id', '') in ('', '%') then
    return;
  end if;
  v_reference := (p_row ->> 'reference_id')::pg_catalog.uuid;
  -- Before any row that is the workspace's, whatever is saved.
  perform 1 from platform.tenants t where t.id = v_reference for no key update;
  v_ours := found;
  if p_row ->> 'status' = 'canceled' then
    select s.status,
           coalesce(s.cancel_at_period_end, false) or s.cancel_at is not null or s.ended_at is not null,
           coalesce(s.cancel_at_period_end, false) or s.cancel_at is not null
      into v_was, v_has_end, v_asked
      from auth.subscription s
     where s.stripe_subscription_id = p_row ->> 'stripe_subscription_id'
       and s.reference_id = v_reference
       for update;
    v_asked := coalesce(v_asked, false)
               or coalesce((p_row ->> 'cancel_at_period_end')::pg_catalog.bool, false)
               or p_row ->> 'cancel_at' is not null;
    -- An end nobody knew of, while the pass is open; and one that nobody asked for.
    v_hold := v_ours and coalesce(v_was in ('active', 'trialing', 'past_due') and not v_has_end, false)
              and exists (select 1 from platform.job_cursors j
                           where j.name = 'billing.ends_pass' and j.cursor is distinct from 'done');
    v_gave_up := v_ours and not v_asked
                 and coalesce(v_was in ('active', 'trialing', 'past_due', 'unpaid', 'paused'), false);
    -- (Of any end, before its note: a clock that starts takes the two in this order too.)
    select b.past_due_since is not null into v_owes
      from platform.tenant_billing b where b.tenant_id = v_reference for update;
    v_owes := coalesce(v_owes, false);
    select c.debt_heard_at,
           coalesce(v_was in ('unpaid', 'paused'), false) and c.paid_at is not null
             and coalesce((p_row ->> 'period_start')::pg_catalog.timestamptz <= c.paid_at, true)
      into v_before, v_paid
      from platform.billing_end_checks c
     where c.stripe_subscription_id = p_row ->> 'stripe_subscription_id';
    v_paid := coalesce(v_paid, false);
    select e.all_over, e.hold_day into v_over, v_hold_day from platform.subscription_end(v_reference) e;
    -- Noted when it turns, and when an ended row holds or brings what its note does not say yet. A row of
    -- another workspace is not written below, so nothing is noted of it.
    if (v_was is distinct from 'canceled' or v_asked)
       and (v_was is not null
            or not exists (select 1 from auth.subscription s
                            where s.stripe_subscription_id = p_row ->> 'stripe_subscription_id')) then
      insert into platform.billing_end_checks as c
        (stripe_subscription_id, period_unpaid, end_asked, debt_heard_at, debt_known)
      values (p_row ->> 'stripe_subscription_id',
              coalesce(v_was in ('unpaid', 'paused'), false) and not v_paid, v_asked,
              case when v_gave_up and not v_owes then now() end, v_gave_up and v_owes)
      on conflict (stripe_subscription_id) do update
        set period_unpaid = c.period_unpaid or excluded.period_unpaid, end_asked = excluded.end_asked,
            debt_heard_at = case when c.debt_known then c.debt_heard_at
                                 else coalesce(c.debt_heard_at, excluded.debt_heard_at) end,
            debt_known = c.debt_known or excluded.debt_known
      returning c.debt_heard_at, c.debt_known into v_heard, v_known;
    end if;
    -- Over already, without it: to end what was left behind is no new end. But of the debt the workspace is
    -- over by, it is the end that starts the days when no mail named one.
    v_gave_up := v_gave_up and not v_owes and not v_known
                 and (not v_over
                      or (v_before is not null
                          and not platform.billing_over_by_another(v_reference, v_before, true)));
  elsif p_row ->> 'status' in ('unpaid', 'paused') then
    select s.status into v_was
      from auth.subscription s
     where s.stripe_subscription_id = p_row ->> 'stripe_subscription_id'
       and s.reference_id = v_reference
       for update;
    v_ours := v_ours
              and (found or not exists (select 1 from auth.subscription s
                                         where s.stripe_subscription_id = p_row ->> 'stripe_subscription_id'));
    if v_ours then
      select b.past_due_since is not null into v_owes
        from platform.tenant_billing b where b.tenant_id = v_reference for update;
      v_owes := coalesce(v_owes, false);
      -- (Its row may bring a later period, in which a payment that was told before it counts further.)
      select e.all_over, e.hold_day into v_over, v_hold_day from platform.subscription_end(v_reference) e;
      insert into platform.billing_end_checks as c (stripe_subscription_id, debt_heard_at, debt_known)
      values (p_row ->> 'stripe_subscription_id', case when not v_owes then now() end, v_owes)
      on conflict (stripe_subscription_id) do update
        set debt_heard_at = coalesce(c.debt_heard_at, excluded.debt_heard_at),
            debt_known = c.debt_known or excluded.debt_known
        where (c.debt_heard_at is null and excluded.debt_heard_at is not null)
           or (excluded.debt_known and not c.debt_known);
      -- A second delivery that waited here finds it turned already. Whether another one is current is asked
      -- under the lock only: of two given up at once each would else take the other for running.
      v_gave_up := not v_owes and coalesce(v_was in ('active', 'trialing', 'past_due'), false)
                   and not exists (select 1 from auth.subscription s
                                    where s.reference_id = v_reference
                                      and s.stripe_subscription_id is distinct from
                                          p_row ->> 'stripe_subscription_id'
                                      and s.status in ('active', 'trialing', 'past_due'));
    end if;
  elsif p_row ->> 'status' in ('active', 'trialing') then
    -- Paid: its own debt, or, by another plan that was bought, the hold of one that is over. Looked at before
    -- more is locked: hardly any save finds one.
    if exists (select 1 from auth.subscription s
                 join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
                where s.reference_id = v_reference
                  and ((c.stripe_subscription_id = p_row ->> 'stripe_subscription_id'
                        and (c.debt_heard_at is not null or c.debt_known or c.paid_at is not null))
                       or (c.debt_heard_at is not null and p_row ->> 'status' = 'active'))) then
      perform 1 from auth.subscription s
        where s.stripe_subscription_id = p_row ->> 'stripe_subscription_id'
          and s.reference_id = v_reference
          for update;
      if found or not exists (select 1 from auth.subscription s
                               where s.stripe_subscription_id = p_row ->> 'stripe_subscription_id') then
        select b.past_due_since is not null into v_owes
          from platform.tenant_billing b where b.tenant_id = v_reference for update;
        if not coalesce(v_owes, false) then
          perform platform.billing_debt_paid(v_reference, p_row ->> 'stripe_subscription_id');
        end if;
      end if;
    end if;
  end if;
  insert into auth.subscription as s
    (id, plan, reference_id, stripe_subscription_id, stripe_customer_id, status, seats,
     period_start, period_end, trial_start, trial_end, cancel_at_period_end, cancel_at, canceled_at,
     ended_at, billing_interval)
  select r.id, r.plan, r.reference_id, r.stripe_subscription_id, r.stripe_customer_id,
         coalesce(r.status, 'incomplete'), r.seats, r.period_start, r.period_end,
         r.trial_start, r.trial_end,
         coalesce(r.cancel_at_period_end, false), r.cancel_at, r.canceled_at, r.ended_at,
         r.billing_interval
    from jsonb_populate_record(null::auth.subscription, p_row) r
  on conflict (stripe_subscription_id) do update set
    stripe_customer_id = coalesce(excluded.stripe_customer_id, s.stripe_customer_id),
    status = excluded.status,
    seats = excluded.seats,
    period_start = excluded.period_start,
    period_end = excluded.period_end,
    -- Named in the call: Stripe's value (null included); not named: the stored one stays.
    trial_start = case when p_row ? 'trial_start' then excluded.trial_start else s.trial_start end,
    trial_end = case when p_row ? 'trial_end' then excluded.trial_end else s.trial_end end,
    cancel_at = case when p_row ? 'cancel_at' then excluded.cancel_at else s.cancel_at end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    canceled_at = excluded.canceled_at,
    ended_at = excluded.ended_at,
    billing_interval = excluded.billing_interval
  where s.reference_id = excluded.reference_id
  returning to_jsonb(s), s.reference_id into v_saved, v_reference;
  if v_saved is null then
    return;
  end if;
  if v_paid or v_over then
    -- No new end: it was over before, or its period counts from now on. The day a hold is measured by may
    -- have moved all the same: one that stood goes on standing.
    update platform.tenant_billing b
       set end_hold_for = e.hold_day
      from platform.subscription_end(v_reference) e
     where b.tenant_id = v_reference and b.end_hold_for >= v_hold_day and b.end_hold_for < e.hold_day;
  end if;
  if v_hold then
    perform platform.billing_end_hold_write(v_reference,
              platform.subscription_last_day(r.status, r.ended_at, r.cancel_at, r.period_end,
                                             r.cancel_at_period_end, false),
              null, null)
       from jsonb_populate_record(null::auth.subscription, v_saved) r;
  end if;
  if v_gave_up and (select e.all_over from platform.subscription_end(v_reference) e) then
    select c.day_stands, c.debt_known into v_stands, v_known
      from platform.billing_end_checks c
     where c.stripe_subscription_id = p_row ->> 'stripe_subscription_id';
    -- From the first we heard of it, or of the last one that was given up beside it: until then the workspace
    -- could go on by that one.
    select greatest(v_heard, max(c.debt_heard_at)) into v_heard
      from auth.subscription s
      join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
     where s.reference_id = v_reference and s.status in ('unpaid', 'paused');
    -- (One we knew the debt of comes here only when it is given up beside one that ended.)
    if not v_stands and not v_known
       and (v_saved ->> 'status' = 'canceled'
            or v_heard + platform.billing_end_days() * '24 hours'::pg_catalog.interval <= now()) then
      update platform.billing_end_checks c
         set debt_heard_at = now(), day_stands = true
        from auth.subscription s
       where s.reference_id = v_reference
         and s.stripe_subscription_id = c.stripe_subscription_id
         and c.debt_heard_at is not null and not c.day_stands;
      v_heard := now();
    end if;
    -- More than 14 days ago: he had them.
    if not v_hold
       and v_heard + platform.billing_end_days() * '24 hours'::pg_catalog.interval > now() then
      -- Given up and not ended by Stripe yet: the end nobody told is now, since its period was not paid.
      perform platform.billing_end_hold_write(
        v_reference, case when v_saved ->> 'status' <> 'canceled' then now() end, null, v_heard);
    end if;
  end if;
  if coalesce(p_row ->> 'stripe_customer_id', '') <> '' then
    update auth.organization as o set stripe_customer_id = p_row ->> 'stripe_customer_id'
     where o.id = v_reference and o.stripe_customer_id is null;
  end if;
  return next v_saved;
end;
$$;

revoke all on function platform_api.auth_subscription_save(pg_catalog.jsonb) from public;
grant execute on function platform_api.auth_subscription_save(pg_catalog.jsonb)
  to erp_client, erp_admin;

-- DATA: the periods that were paid before (point 6). An `active` one that began within these two hours is not
-- taken for paid by that: Stripe charges a renewal about an hour after it began, and says `active` until then.
-- What was paid is known of any that is not over, by the line of its whole period (a proration begins later).
-- No one's state changes by it: a subscription that runs is judged by its row.
insert into platform.billing_end_checks as c (stripe_subscription_id, paid_until)
select s.stripe_subscription_id, s.period_end
  from auth.subscription s
 where s.status in ('active', 'past_due')
   and s.stripe_subscription_id is not null
   and s.period_end > now()
   and ((s.status = 'active' and s.period_start <= now() - '2 hours'::pg_catalog.interval)
        or exists (select 1 from platform.revenue_entries r
                    where r.tenant_id = s.reference_id and r.source = 'invoice' and r.amount_minor > 0
                      and r.period_from = s.period_start and r.period_to = s.period_end))
on conflict (stripe_subscription_id) do update set paid_until = excluded.paid_until;

-- DATA: the same for one that was left behind. It may count at once, beside one that ended, so it goes by the
-- function, which moves the hold that stands (5990 gave one to each workspace that had ended) along with it.
select platform_api.billing_invoice_paid(s.reference_id, s.stripe_subscription_id, s.period_end)
  from auth.subscription s
 where s.status in ('unpaid', 'paused')
   and s.stripe_subscription_id is not null
   and s.period_end > now()
   and exists (select 1 from platform.revenue_entries r
                where r.tenant_id = s.reference_id and r.source = 'invoice' and r.amount_minor > 0
                  and r.period_from = s.period_start and r.period_to = s.period_end);
