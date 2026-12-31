-- The end that was set on an older subscription fits what comes after it (track TUI26, step TUI26S03b;
-- autobuild/SPEC.md, decision D18). Additive; the bodies named below are replaced, 5980 to 5994 stay as they are.
--
-- U is the older `unpaid` subscription that holds a debt. When its customer cancels, it is set to end an hour
-- after the last paid day or later (packages/server/src/billing/cancel.ts, step 5; 5994).
--
-- 1. That the end is ours stays on record. Before, the row of `billing_end_wishes` went once the end was set,
--    and nobody knew afterwards whose it was. Now it stays until U is paid or over, with the end Stripe has
--    (`set_end`), whether it was asked for here (`ours`), and the last paid day it was set for (`set_for`). The
--    end a request asks for is noted before Stripe is asked (`asked_end`), so that one whose answer was lost
--    is known by its day. An end that is neither is that of staff: nothing here moves or takes it back.
-- 2. What is to be done is read from our rows each time (`platform.billing_end_follow`), as in 5994, and
--    stored nowhere:
--      `back`    something of the workspace goes on without an end, and U has an end of ours: it is taken back,
--                since beside a subscription that is paid the debt of an ended one counts no more;
--      `look`    ours was to be taken back, or the workspace goes on, and a request may have reached Stripe
--                whose outcome is not known: Stripe is read, and then it is one of the others;
--      `ask`     everything that runs is cancelled, and U has no end yet, or one of ours less than an hour
--                after the last paid day of what runs, which moved: it is set, anew where there is one;
--      `record`  it fits and is not on record;
--      `keep`    nothing: it fits, or it is an end of staff;
--      `drop`    U was paid or is over; or it has no end and none is wished: the row goes.
--    Taking back and setting anew are due 10 minutes after the last try, before all others when the end of U
--    is less than a day away. When Stripe refuses, staff see it in the alert of 5994, as `back_refused` and
--    `back_no_answer` where an end had to be taken back. An end of staff on or before the last paid day is in the
--    same alert as `ends_too_early`: with it the debt would disappear beside what is paid.
-- 3. Who pays the debt after the last paid day and before U's end has his 14 days (D2, D6) in any order of the
--    events. Before, U that ran again took them back or kept them from being written, though it runs to that
--    end only. Now a payment's 14 days go only when something runs that has no planned end; and they are
--    written, too, while all that runs is one that was left behind and came back with its end
--    (`billing_end_checks.back_at`), or one whose last day has passed (`platform.billing_only_back`).
--    `hold_from` is the moment such a hold is counted from, so that it is known when it has to go.
-- 4. That one left behind is to end at once is noted in `billing_end_checks.now_asked_at`, and no more by
--    `cancel_at_period_end` in its row: when Stripe failed, that passed for an end which Stripe has.
--
-- Locks: as in the head of 5993, `tenants`, `auth.subscription`, `tenant_billing`, `tenant_overrides`,
-- `billing_end_checks`, the AI meter. Those of the wishes as in 5994: the wish, then its alert, and no other.

alter table platform.billing_end_wishes
  add column set_end timestamptz,
  add column set_for timestamptz,
  add column ours boolean not null default false,
  add column asked_end timestamptz;
comment on table platform.billing_end_wishes is
  'The end of an older subscription that holds a debt: wished, and once Stripe has it whose it is. Until it is paid or over.';
comment on column platform.billing_end_wishes.set_end is 'The end Stripe has, once it is on record; null: none.';
comment on column platform.billing_end_wishes.set_for is 'The last paid day of the workspace `set_end` was set for.';
comment on column platform.billing_end_wishes.ours is '`set_end` was asked for here, not by staff at Stripe.';
comment on column platform.billing_end_wishes.asked_end is
  'The end Stripe was asked for last, while it is not known whether it set it.';

alter table platform.billing_end_checks
  add column back_at timestamptz,
  add column hold_from timestamptz,
  add column now_asked_at timestamptz;
comment on column platform.billing_end_checks.back_at is
  'Left behind in a workspace that was over, or past its last day, it ran again then, with a planned end.';
comment on column platform.billing_end_checks.hold_from is
  'The 14 days its debt gave count from then. They go once something runs without a planned end.';
comment on column platform.billing_end_checks.now_asked_at is
  'Stripe was asked to end it at once: its end was asked for, whoever tells it.';

-- ---- The 14 days of a payment (point 3) ----

-- Whether all that runs is about to be over: each current subscription has a planned end, and it came back from
-- being left behind, or its last day has passed and only the event of its end is missing. False when none runs.
-- (Staff stop a clock by a statement of their own role, and the trigger below asks this with their rights.)
create function platform.billing_only_back(p_tenant_id pg_catalog.uuid) returns pg_catalog.bool
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select coalesce(bool_and(
           (coalesce(s.cancel_at_period_end, false) or s.cancel_at is not null)
           and (c.back_at is not null
                or coalesce(platform.subscription_last_day(s.status, s.ended_at, s.cancel_at, s.period_end,
                                                           s.cancel_at_period_end, false) < now(), false))), false)
    from auth.subscription s
    left join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
   where s.reference_id = p_tenant_id and s.status in ('active', 'trialing', 'past_due')
$fn$;

-- Takes back the hold a debt or its payment gave, when something runs that has no planned end; answers whether
-- something does. No later end can use it then. The caller holds the rows of `tenants` and `tenant_billing`.
create function platform.billing_debt_hold_gone(p_tenant_id pg_catalog.uuid) returns pg_catalog.bool
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if not (select e.running and not e.planned from platform.subscription_end(p_tenant_id) e) then
    return false;
  end if;
  update platform.tenant_billing b
     set end_hold_for = null, end_hold_at = null, end_hold_until = null
    from auth.subscription s
    join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
   where b.tenant_id = p_tenant_id and s.reference_id = p_tenant_id
     and b.end_hold_until in (
           c.debt_heard_at + platform.billing_end_days() * '24 hours'::pg_catalog.interval,
           c.hold_from + platform.billing_end_days() * '24 hours'::pg_catalog.interval);
  return true;
end;
$fn$;

revoke all on function platform.billing_only_back(pg_catalog.uuid) from public;
grant execute on function platform.billing_only_back(pg_catalog.uuid) to erp_admin;
grant execute on function platform.subscription_last_day(
  pg_catalog.text, pg_catalog.timestamptz, pg_catalog.timestamptz, pg_catalog.timestamptz, pg_catalog.bool,
  pg_catalog.bool) to erp_admin;
revoke all on function platform.billing_debt_hold_gone(pg_catalog.uuid) from public;

-- The body of 5990, but the hold stays while everything that runs has a planned end.
create or replace function platform.billing_debt_paid(
  p_tenant_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text
) returns pg_catalog.void
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_goes_on pg_catalog.bool := platform.billing_debt_hold_gone(p_tenant_id);
begin
  update platform.billing_end_checks c
     set debt_heard_at = null, debt_known = false, day_stands = false,
         hold_from = case when not v_goes_on then coalesce(c.debt_heard_at, c.hold_from) end,
         paid_at = case when p_stripe_subscription_id is not null or s.status not in ('unpaid', 'paused')
                          then null
                        when (select e.running from platform.subscription_end(p_tenant_id) e) then c.paid_at
                        else now() end
    from auth.subscription s
   where s.reference_id = p_tenant_id
     and s.stripe_subscription_id = c.stripe_subscription_id
     and (p_stripe_subscription_id is null or c.stripe_subscription_id = p_stripe_subscription_id)
     and (c.debt_heard_at is not null or c.debt_known or c.paid_at is not null
          or c.hold_from is not null);
end;
$fn$;

revoke all on function platform.billing_debt_paid(pg_catalog.uuid, pg_catalog.text) from public;

-- The body of 5993, but the hold stays while everything that runs has a planned end; and `p_over` is said too of
-- a workspace where only such a one runs as `billing_only_back` names.
create or replace function platform.billing_debt_settled(
  p_tenant_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text,
  p_over pg_catalog.bool
) returns pg_catalog.timestamptz
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_goes_on pg_catalog.bool := false;
  v_end pg_catalog.timestamptz;
begin
  if not p_over then
    v_goes_on := platform.billing_debt_hold_gone(p_tenant_id);
  end if;
  update platform.billing_end_checks c
     set debt_known = false, day_stands = false,
         debt_heard_at = case when p_over and s.status in ('unpaid', 'paused') then now() end,
         hold_from = case when p_over and (s.status in ('unpaid', 'paused') or c.back_at is not null) then now()
                          when not p_over and not v_goes_on then coalesce(c.debt_heard_at, c.hold_from) end
    from auth.subscription s
   where s.reference_id = p_tenant_id
     and s.stripe_subscription_id = c.stripe_subscription_id
     and (p_stripe_subscription_id is null or c.stripe_subscription_id = p_stripe_subscription_id)
     and (c.debt_heard_at is not null or c.debt_known or c.back_at is not null or c.hold_from is not null);
  if not p_over then
    return null;
  end if;
  -- One that runs to its planned end ends some moments after it, mostly: the hold is written for its own day,
  -- so that it counts for that end too.
  select greatest(e.last_day, now() + platform.billing_end_days() * '24 hours'::pg_catalog.interval) into v_end
    from platform.subscription_end(p_tenant_id) e where e.running;
  return platform.billing_end_hold_write(p_tenant_id, v_end, null, null);
end;
$fn$;

revoke all on function platform.billing_debt_settled(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.bool) from public;

-- The body of 5993, plus: the clock is about to stop because somebody paid, and only one that came back runs, to
-- its planned end. The 14 days are written as if it were over already.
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
      if v_owes and v_open and platform.billing_only_back(p_tenant_id) then
        return nullif(platform.billing_debt_settled(p_tenant_id, null, true), 'infinity');
      elsif v_owes and not (select e.all_over from platform.subscription_end(p_tenant_id) e) then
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

-- The body of 5990, but a later end that staff promised stays also when only one that came back runs.
create or replace function platform.billing_clock_turned() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_trial_unpaid pg_catalog.bool;
  v_over pg_catalog.bool;
begin
  if new.past_due_since is null then
    select e.ended_at is not null or e.day_unknown or platform.billing_only_back(new.tenant_id) into v_over
      from platform_api.workspace_end(new.tenant_id) e;
    update platform.tenant_overrides o
       set grace_until = case when v_over and o.grace_until > now() then o.grace_until end,
           shut_until = case when v_over and o.shut_until > now() then o.shut_until end
     where o.tenant_id = new.tenant_id;
    return null;
  end if;
  v_trial_unpaid := coalesce(new.trial_ends_at <= now(), false) and not exists (
    select 1 from auth.subscription s
     where s.reference_id = new.tenant_id
       and s.status not in ('incomplete', 'incomplete_expired', 'paused'));
  update platform.tenant_overrides o
     set grace_until = case when o.grace_until < new.past_due_since then null
                            else o.grace_until end,
         shut_until = case when o.shut_until < new.past_due_since and not v_trial_unpaid then null
                           else o.shut_until end
   where o.tenant_id = new.tenant_id;
  insert into platform.billing_end_checks as c (stripe_subscription_id, debt_known)
  select min(s.stripe_subscription_id), true
    from auth.subscription s
   where s.reference_id = new.tenant_id
     and s.status in ('active', 'trialing', 'past_due', 'unpaid', 'paused')
     and s.stripe_subscription_id is not null
  having count(*) = 1
  on conflict (stripe_subscription_id) do update set debt_known = true where not c.debt_known;
  return null;
end;
$fn$;

revoke all on function platform.billing_clock_turned() from public;

-- One that was left behind is to be ended at once: noted before Stripe is asked, so that whoever hears of its end
-- first knows that it was asked for (D13, D15). The note goes with the next save that says it is not over. False,
-- and nothing noted, when it is not the tenant's, is not left behind any more, or is `unpaid` while the payment
-- clock runs: such a one may hold the debt and is never ended at once.
create function platform_api.billing_end_at_once(
  p_tenant_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_status pg_catalog.text;
  v_owes pg_catalog.bool;
begin
  perform 1 from platform.tenants t where t.id = p_tenant_id for no key update;
  select s.status into v_status
    from auth.subscription s
   where s.stripe_subscription_id = p_stripe_subscription_id and s.reference_id = p_tenant_id
     for update;
  select b.past_due_since is not null into v_owes
    from platform.tenant_billing b where b.tenant_id = p_tenant_id for update;
  if v_status is null or v_status not in ('unpaid', 'paused')
     or (v_status = 'unpaid' and coalesce(v_owes, false)) then
    return false;
  end if;
  insert into platform.billing_end_checks as c (stripe_subscription_id, now_asked_at)
  values (p_stripe_subscription_id, now())
  on conflict (stripe_subscription_id) do update set now_asked_at = excluded.now_asked_at;
  return true;
end;
$fn$;

revoke all on function platform_api.billing_end_at_once(pg_catalog.uuid, pg_catalog.text) from public;
grant execute on function platform_api.billing_end_at_once(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;

-- The body of 5993, but for three things. An end counts as asked for, too, when Stripe was asked to make it at once
-- (`now_asked_at`). Whether the hold of a debt goes is judged after the write, by what then runs. And one that
-- was left behind and runs again, to a planned end, is noted (`back_at`), and a hold that stands is
-- written for that end; so is one that is `past_due` then.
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
  v_looked pg_catalog.bool := false;
  v_was_over pg_catalog.bool;
  v_near pg_catalog.bool;
  v_planned pg_catalog.bool;
  v_day pg_catalog.timestamptz;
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
               or p_row ->> 'cancel_at' is not null
               or exists (select 1 from platform.billing_end_checks c
                           where c.stripe_subscription_id = p_row ->> 'stripe_subscription_id'
                             and c.now_asked_at is not null);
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
      -- It is not over, whatever was asked for; and one that ran again since its debt was paid owes a new one.
      update platform.billing_end_checks c
         set now_asked_at = null,
             back_at = case when v_was in ('unpaid', 'paused') then c.back_at end,
             hold_from = case when v_was in ('unpaid', 'paused') then c.hold_from end
       where c.stripe_subscription_id = p_row ->> 'stripe_subscription_id'
         and (c.now_asked_at is not null
              or (v_was is distinct from 'unpaid' and v_was is distinct from 'paused'
                  and (c.back_at is not null or c.hold_from is not null)));
      -- A second delivery that waited here finds it turned already. Whether another one is current is asked
      -- under the lock only: of two given up at once each would else take the other for running.
      v_gave_up := not v_owes and coalesce(v_was in ('active', 'trialing', 'past_due'), false)
                   and not exists (select 1 from auth.subscription s
                                    where s.reference_id = v_reference
                                      and s.stripe_subscription_id is distinct from
                                          p_row ->> 'stripe_subscription_id'
                                      and s.status in ('active', 'trialing', 'past_due'));
    end if;
  elsif p_row ->> 'status' in ('active', 'trialing', 'past_due') then
    -- Paid: its own debt, or, by another plan that was bought, the hold of one that is over; or it was left
    -- behind and runs again. Looked at before more is locked: hardly any save finds one.
    if exists (select 1 from auth.subscription s
                 left join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
                where s.reference_id = v_reference
                  and ((s.stripe_subscription_id = p_row ->> 'stripe_subscription_id'
                        and (s.status in ('unpaid', 'paused') or c.back_at is not null
                             or (p_row ->> 'status' <> 'past_due'
                                 and (c.debt_heard_at is not null or c.debt_known or c.paid_at is not null))))
                       or (p_row ->> 'status' = 'active'
                           and (c.debt_heard_at is not null or c.hold_from is not null)))) then
      select s.status into v_was from auth.subscription s
        where s.stripe_subscription_id = p_row ->> 'stripe_subscription_id'
          and s.reference_id = v_reference
          for update;
      if found or not exists (select 1 from auth.subscription s
                               where s.stripe_subscription_id = p_row ->> 'stripe_subscription_id') then
        select b.past_due_since is not null into v_owes
          from platform.tenant_billing b where b.tenant_id = v_reference for update;
        v_owes := coalesce(v_owes, false);
        select e.all_over, e.hold_day into v_was_over, v_hold_day from platform.subscription_end(v_reference) e;
        -- (The last day of what ran has come, and only the event of its end is missing.)
        v_near := platform.billing_only_back(v_reference);
        v_looked := true;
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
  if v_looked then
    -- (After the write: whether anything goes on without a planned end now is what decides.)
    select e.running and e.planned, e.hold_day into v_planned, v_day from platform.subscription_end(v_reference) e;
    if v_planned and (v_was_over or v_near) and v_was in ('unpaid', 'paused') then
      insert into platform.billing_end_checks as c (stripe_subscription_id, back_at)
      values (p_row ->> 'stripe_subscription_id', now())
      on conflict (stripe_subscription_id) do update set back_at = excluded.back_at, now_asked_at = null
      returning c.debt_heard_at, c.hold_from is not null into v_heard, v_stands;
    else
      update platform.billing_end_checks c
         set back_at = case when v_planned then c.back_at end, now_asked_at = null
       where c.stripe_subscription_id = p_row ->> 'stripe_subscription_id'
         and (c.now_asked_at is not null or (c.back_at is not null and not v_planned));
    end if;
    if not v_owes and p_row ->> 'status' in ('active', 'trialing') then
      if v_heard is not null and not v_stands then
        -- A debt without a clock (D15), and nobody told of its payment yet: that it runs again says it.
        perform platform.billing_debt_settled(v_reference, p_row ->> 'stripe_subscription_id', true);
      else
        perform platform.billing_debt_paid(v_reference, p_row ->> 'stripe_subscription_id');
      end if;
    end if;
    if v_planned and v_was_over then
      -- The hold that stood goes on standing until that end, and for it: of the one that came back, or of a
      -- payment when another plan was bought that has a planned end. Any other hold says nothing about a new plan.
      update platform.tenant_billing b
         set end_hold_for = case when b.end_hold_until = 'infinity'
                                 then greatest(b.end_hold_for, v_day + '24 hours'::pg_catalog.interval)
                                 else greatest(b.end_hold_for, v_day, b.end_hold_until) end
       where b.tenant_id = v_reference and b.end_hold_for >= v_hold_day
         and (coalesce(v_was in ('unpaid', 'paused'), false)
              or exists (
                select 1 from auth.subscription s
                  join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
                 where s.reference_id = v_reference
                   and b.end_hold_until =
                       c.hold_from + platform.billing_end_days() * '24 hours'::pg_catalog.interval));
    end if;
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

-- ---- The end of the older one (points 1 and 2) ----

-- What our rows say of that subscription, with a wish for it or without: its workspace; `stands`, nothing
-- goes on without an end, and `goes_on`, something does, both only while it is `unpaid` and a debt clock runs;
-- the end its row names; the workspace's last paid day; whether that end is ours; `early`, an end of staff on or
-- before that day; and what is to be done (the top of this file). Of a debt without a clock nothing is asked.
create function platform.billing_end_follow(p_stripe_subscription_id pg_catalog.text)
returns table (
  tenant_id pg_catalog.uuid,
  stands pg_catalog.bool,
  goes_on pg_catalog.bool,
  row_end pg_catalog.timestamptz,
  last_day pg_catalog.timestamptz,
  ours pg_catalog.bool,
  early pg_catalog.bool,
  todo pg_catalog.text
)
language sql
stable
rows 1
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select x.tenant, x.owes and not x.goes_on, x.owes and x.goes_on, x.row_end, x.last_day, x.ours,
         x.owes and x.row_end is not null and not x.ours and coalesce(x.row_end <= x.last_day, false),
         case
           when not x.unpaid then 'drop'
           when not x.owes then case when x.ours then 'keep' else 'drop' end
           when x.goes_on then
             case when x.ours then 'back' when x.under_way then 'look'
                  when x.row_end is null then 'drop' else 'keep' end
           when x.row_end is null then
             -- Staff took it away at Stripe: it is not asked for again.
             case when x.set_end is not null and not x.under_way then 'drop' else 'ask' end
           -- (Once nothing runs any more it ends beside none, whenever it does.)
           when x.ours and x.running and x.row_end < x.last_day + '1 hour'::pg_catalog.interval then 'ask'
           when x.under_way and x.set_end = x.row_end and x.asked_end is null then 'look'
           when x.under_way or x.set_end is distinct from x.row_end then 'record'
           else 'keep'
         end
    from (select r.tenant, r.unpaid, r.unpaid and r.clock as owes, r.goes_on, r.row_end, r.last_day,
                 r.running, r.set_end, r.asked_end, r.under_way,
                 -- (The last: a server from before this file asked for it and does not say for which day.)
                 coalesce((r.ours and r.row_end = r.set_end) or r.row_end = r.asked_end
                          or (r.row_end is not null and r.under_way and r.set_end is null and r.asked_end is null),
                          false) as ours
            from (select t.id as tenant, s.status = 'unpaid' as unpaid, b.past_due_since is not null as clock,
                         e.running, e.running and not e.planned as goes_on,
                         coalesce(s.cancel_at, case when s.cancel_at_period_end then s.period_end end) as row_end,
                         coalesce(e.last_day, w.last_day) as last_day,
                         w.set_end, w.asked_end, coalesce(w.ours, false) as ours,
                         coalesce(w.under_way, false) as under_way
                    from auth.subscription s
                    join platform.tenants t on t.id = s.reference_id
                    left join platform.tenant_billing b on b.tenant_id = t.id
                    left join platform.billing_end_wishes w
                      on w.stripe_subscription_id = s.stripe_subscription_id
                   cross join lateral platform.subscription_end(t.id) e
                   where s.stripe_subscription_id = p_stripe_subscription_id) r) x
$fn$;

-- One alert for a subscription, brought up to date while it is open. One that a person closed is not opened again for
-- the same reason. True when an open alert says it.
create function platform.billing_end_refused_open(
  p_tenant_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text,
  p_reason pg_catalog.text,
  p_code pg_catalog.text
) returns pg_catalog.bool
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_key pg_catalog.text := 'billing_end_refused:' || p_stripe_subscription_id;
begin
  -- (Its lock: whoever closes it at this moment is waited for, and the next statement sees it closed.)
  perform 1 from platform.alerts a where a.key = v_key and a.resolved_at is null for update;
  if not found and exists (
    select 1 from platform.alerts a
     where a.key = v_key and a.params ->> 'resolvedBy' = 'staff' and a.params ->> 'reason' = p_reason
  ) then
    return false;
  end if;
  insert into platform.alerts as a
    (id, key, rule, severity, code, subject_kind, subject_id, params)
  values
    (gen_random_uuid(), v_key, 'billing_end_refused', 'warning', 'billing_end_refused', 'tenant',
     p_tenant_id::pg_catalog.text, jsonb_build_object(
       'tenantId', p_tenant_id,
       'subscriptionId', p_stripe_subscription_id,
       'reason', p_reason,
       'code', case when p_code ~ '^[A-Za-z0-9_.-]{1,64}$' then p_code else 'none' end))
  on conflict (key) where resolved_at is null do update
     set params = excluded.params, last_seen_at = now()
   where a.rule = excluded.rule;
  return found;
end;
$fn$;

-- Brings one row and its alert in line with what our rows say now. The caller holds the row of the wish.
create function platform.billing_end_wish_tidy(p_stripe_subscription_id pg_catalog.text)
returns pg_catalog.void
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_tenant pg_catalog.uuid;
  v_goes_on pg_catalog.bool;
  v_early pg_catalog.bool;
  v_todo pg_catalog.text;
begin
  select f.tenant_id, f.goes_on, f.early, f.todo into v_tenant, v_goes_on, v_early, v_todo
    from platform.billing_end_follow(p_stripe_subscription_id) f;
  if coalesce(v_todo, 'drop') = 'drop' then
    delete from platform.billing_end_wishes w where w.stripe_subscription_id = p_stripe_subscription_id;
    perform platform.billing_end_refused_close(p_stripe_subscription_id);
  elsif v_early then
    perform platform.billing_end_refused_open(v_tenant, p_stripe_subscription_id, 'ends_too_early', null);
  else
    -- An alert of what is not to be done any more is closed; one of what is still to be done stays.
    update platform.alerts a set resolved_at = now()
     where a.key = 'billing_end_refused:' || p_stripe_subscription_id and a.resolved_at is null
       and (v_todo = 'keep'
            or not coalesce(a.params ->> 'reason' = any (case when v_goes_on
                 then array['back_refused', 'back_no_answer'] else array['refused', 'no_answer'] end), false));
  end if;
end;
$fn$;

-- The body of 5994, by the rules of this file: of one workspace, or of all (null), what is to go goes, and the
-- alerts say what is so.
create or replace function platform.billing_end_wishes_close(p_tenant_id pg_catalog.uuid)
returns pg_catalog.void
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_id pg_catalog.text;
begin
  for v_id in
    select w.stripe_subscription_id
      from platform.billing_end_wishes w
      left join lateral platform.billing_end_follow(w.stripe_subscription_id) f on true
     where (p_tenant_id is null or f.tenant_id = p_tenant_id)
       and (coalesce(f.todo, 'drop') = 'drop' or f.early
            or exists (select 1 from platform.alerts a
                        where a.key = 'billing_end_refused:' || w.stripe_subscription_id
                          and a.resolved_at is null))
     order by w.stripe_subscription_id
  loop
    perform 1 from platform.billing_end_wishes w where w.stripe_subscription_id = v_id for update;
    -- (Looked at again under its lock: it may have been cancelled anew meanwhile.)
    if found then
      perform platform.billing_end_wish_tidy(v_id);
    end if;
  end loop;
end;
$fn$;

revoke all on function platform.billing_end_follow(pg_catalog.text) from public;
revoke all on function platform.billing_end_refused_open(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text) from public;
revoke all on function platform.billing_end_wish_tidy(pg_catalog.text) from public;
revoke all on function platform.billing_end_wishes_close(pg_catalog.uuid) from public;

-- The body of 5994, but what is known of an end that is there stays, and an end that is there and nobody here asked
-- for is noted as one of staff. True when the wish stands; whether Stripe is to be asked then, `billing_end_next` says.
create or replace function platform_api.billing_end_wish(
  p_tenant_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text,
  p_last_day pg_catalog.timestamptz
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_stands pg_catalog.bool;
  v_end pg_catalog.timestamptz;
begin
  select f.stands, f.row_end into v_stands, v_end
    from platform.billing_end_follow(p_stripe_subscription_id) f
   where f.tenant_id = p_tenant_id and (f.stands or f.goes_on) and p_last_day is not null;
  if not found then
    return false;
  end if;
  insert into platform.billing_end_wishes as w (stripe_subscription_id, last_day, under_way, set_end, set_for)
  values (p_stripe_subscription_id, p_last_day, v_end is null, v_end, case when v_end is not null then p_last_day end)
  on conflict on constraint billing_end_wishes_pkey do update
    set last_day = excluded.last_day, tried_at = now(), under_way = w.under_way or v_end is null,
        set_end = case when v_end is not null then w.set_end end,
        set_for = case when v_end is not null then w.set_for end,
        ours = w.ours and v_end is not null;
  perform platform.billing_end_wish_tidy(p_stripe_subscription_id);
  return v_stands;
end;
$fn$;

-- What is to be done about the end of that subscription now (the top of this file), for the caller who has just
-- brought its row up to what Stripe has: with the last paid day, whether the end it has is ours, and the day it
-- was set for. No row without a wish. It writes nothing.
create function platform_api.billing_end_next(p_stripe_subscription_id pg_catalog.text)
returns table (
  todo pg_catalog.text,
  last_day pg_catalog.timestamptz,
  ours pg_catalog.bool,
  set_for pg_catalog.timestamptz
)
language sql
stable
rows 1
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select f.todo, f.last_day, f.ours, w.set_for
    from platform.billing_end_wishes w
   cross join lateral platform.billing_end_follow(w.stripe_subscription_id) f
   where w.stripe_subscription_id = p_stripe_subscription_id
$fn$;

-- Stripe is about to be asked for the end `p_end` of that subscription, or, with null, to take back the one it has:
-- noted first, so that an end whose answer is lost is known as ours. False, and nothing noted, when that end is not
-- to be set any more, or when the one it has is not ours: then Stripe is not asked.
create function platform_api.billing_end_asking(
  p_stripe_subscription_id pg_catalog.text,
  p_end pg_catalog.timestamptz
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_todo pg_catalog.text;
  v_ours pg_catalog.bool;
  v_last_day pg_catalog.timestamptz;
begin
  perform 1 from platform.billing_end_wishes w
    where w.stripe_subscription_id = p_stripe_subscription_id for update;
  if not found then
    return false;
  end if;
  select f.todo, f.ours, f.last_day into v_todo, v_ours, v_last_day
    from platform.billing_end_follow(p_stripe_subscription_id) f;
  if not found or (p_end is not null and v_todo <> 'ask') or (p_end is null and not v_ours) then
    return false;
  end if;
  update platform.billing_end_wishes w
     set under_way = true, asked_end = coalesce(p_end, w.asked_end), last_day = v_last_day
   where w.stripe_subscription_id = p_stripe_subscription_id;
  return true;
end;
$fn$;

-- The body of 5994, but it is told as well when Stripe did not take back an end of ours: `back_refused`,
-- `back_no_answer`. After a refusal the end that was asked for is not there, so whoever sets it later is staff.
create or replace function platform_api.billing_end_wish_failed(
  p_stripe_subscription_id pg_catalog.text,
  p_reason pg_catalog.text,
  p_code pg_catalog.text
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_tenant pg_catalog.uuid;
  v_goes_on pg_catalog.bool;
begin
  if p_reason is null or p_reason not in ('refused', 'no_answer') then
    raise exception 'INVALID_REASON';
  end if;
  -- (An end that is there already by such a request stays ours: it is that of the row.)
  update platform.billing_end_wishes w
     set under_way = p_reason = 'no_answer',
         asked_end = case when p_reason = 'no_answer' or w.asked_end = (
                            select f.row_end from platform.billing_end_follow(p_stripe_subscription_id) f)
                          then w.asked_end end
   where w.stripe_subscription_id = p_stripe_subscription_id;
  if not found then
    return false;
  end if;
  select f.tenant_id, f.goes_on into v_tenant, v_goes_on
    from platform.billing_end_follow(p_stripe_subscription_id) f
   where (f.stands and f.todo in ('ask', 'record')) or f.todo = 'back';
  if not found then
    return false;
  end if;
  return platform.billing_end_refused_open(
    v_tenant, p_stripe_subscription_id, case when v_goes_on then 'back_' else '' end || p_reason, p_code);
end;
$fn$;

-- What Stripe has now is known, and our row has it too. `p_has_end`: whether that subscription has an end there;
-- null: it is over, or was paid, so there is nothing more to follow. An end stays on record from now on. True when
-- nothing is left to be done. True too when there was no wish.
create or replace function platform_api.billing_end_wish_settled(
  p_stripe_subscription_id pg_catalog.text,
  p_has_end pg_catalog.bool
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_asked pg_catalog.timestamptz;
  v_stands pg_catalog.bool;
  v_end pg_catalog.timestamptz;
  v_last_day pg_catalog.timestamptz;
  v_ours pg_catalog.bool;
begin
  select w.asked_end into v_asked from platform.billing_end_wishes w
    where w.stripe_subscription_id = p_stripe_subscription_id for update;
  if not found then
    return true;
  end if;
  select f.stands, f.row_end, f.last_day, f.ours into v_stands, v_end, v_last_day, v_ours
    from platform.billing_end_follow(p_stripe_subscription_id) f;
  if p_has_end and v_end is null and v_asked is not null then
    -- Our row does not say so yet: it is looked at again.
    return false;
  elsif p_has_end and v_end is not null then
    update platform.billing_end_wishes w
       set set_end = v_end, set_for = v_last_day, ours = v_ours, last_day = v_last_day,
           asked_end = null, under_way = false
     where w.stripe_subscription_id = p_stripe_subscription_id;
    perform platform.billing_end_wish_tidy(p_stripe_subscription_id);
    return coalesce((select f.todo in ('keep', 'drop')
                       from platform.billing_end_follow(p_stripe_subscription_id) f), true);
  elsif not p_has_end and v_end is not null then
    -- Set again meanwhile, by a press say.
    return false;
  elsif not p_has_end and v_stands then
    update platform.billing_end_wishes w
       set set_end = null, set_for = null, ours = false, asked_end = null, under_way = false,
           tried_at = '-infinity'
     where w.stripe_subscription_id = p_stripe_subscription_id;
    return false;
  end if;
  delete from platform.billing_end_wishes w where w.stripe_subscription_id = p_stripe_subscription_id;
  perform platform.billing_end_refused_close(p_stripe_subscription_id);
  return true;
end;
$fn$;

-- The body of 5994, by the rules of this file. Due: an end that is missing, a day after the last try; an end of ours
-- that does not fit, 10 minutes after it, and once Stripe did not move it for that last paid day, daily until a
-- day before it comes, then every 10 minutes again; what is to be looked at, taken back or put on record, after 10
-- minutes. What is wrong and comes within a day is handed out first, then the longest not tried.
create or replace function platform_api.billing_end_wishes_take(
  p_region pg_catalog.text,
  p_limit pg_catalog.int4
) returns table (
  tenant_id pg_catalog.uuid,
  stripe_subscription_id pg_catalog.text,
  last_day pg_catalog.timestamptz,
  todo pg_catalog.text,
  tried_at pg_catalog.timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_regions pg_catalog.text[] := platform.billing_regions_of(p_region);
begin
  if p_limit is null or p_limit < 0 then
    raise exception 'INVALID_LIMIT';
  end if;
  if p_limit = 0 then
    return;
  end if;
  perform platform.billing_end_wishes_close(null);
  return query
  with due as (
    select w.stripe_subscription_id as sub, w.tried_at as tried, f.tenant_id as tenant, f.last_day as day,
           f.todo as what,
           coalesce(f.todo in ('back', 'look', 'ask') and f.row_end < now() + '24 hours'::pg_catalog.interval, false) as urgent
      from platform.billing_end_wishes w
     cross join lateral platform.billing_end_follow(w.stripe_subscription_id) f
      join platform.tenants t on t.id = f.tenant_id
     where t.region = any (v_regions)
       and f.todo in ('back', 'look', 'ask', 'record')
       and w.tried_at <= now() - case
             when f.todo = 'ask' and (f.row_end is null or (w.last_day >= f.last_day
                    and f.row_end > now() + '24 hours'::pg_catalog.interval)) then '24 hours'
             else '10 minutes' end::pg_catalog.interval
     order by urgent desc, w.tried_at, w.stripe_subscription_id
     limit p_limit
       for update of w skip locked
  ),
  taken as (
    update platform.billing_end_wishes w
       set tried_at = now(), last_day = case when d.what = 'ask' then d.day else w.last_day end
      from due d
     where w.stripe_subscription_id = d.sub
    returning w.stripe_subscription_id as sub, w.tried_at as at
  )
  select d.tenant, d.sub, d.day, d.what, k.at
    from due d join taken k on k.sub = d.sub
   order by d.urgent desc, d.tried, d.sub;
end;
$fn$;

revoke all on function platform_api.billing_end_next(pg_catalog.text) from public;
revoke all on function platform_api.billing_end_asking(pg_catalog.text, pg_catalog.timestamptz) from public;
grant execute on function platform_api.billing_end_next(pg_catalog.text) to erp_client, erp_admin;
grant execute on function platform_api.billing_end_asking(pg_catalog.text, pg_catalog.timestamptz)
  to erp_client, erp_admin;
