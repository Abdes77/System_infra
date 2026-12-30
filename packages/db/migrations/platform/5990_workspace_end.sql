-- A workspace whose subscription was cancelled ends on its last paid day (track TUI26, step TUI26S01a;
-- autobuild/SPEC.md, decisions D1 to D9). Additive; the bodies of 0641, 0642, 5981 (`billing_clock_save`) and
-- 5985 are replaced here,
-- their names, arguments and columns stay.
--
-- 1. `billing_state` shuts such a workspace from the day it is open until, and nobody else: its rule 5.
-- 2. `workspace_end` says who is gone, since when, and until when the data is kept. 90 days, and 30 for a
--    trial without a card that never paid, stand there and nowhere else.
-- 3. The hold (`end_hold_*` of `tenant_billing`) keeps a workspace open beyond its last paid day: one that
--    ended before this release until it was told, one whose debt is paid after the end for 14 days, one
--    whose end we did not know for 14 days, and one that Stripe gave up charging while we knew of no debt
--    (D15), for 14 days from the moment we first heard of it, or from its end when no mail had named a day
--    by then. The 14 stands in `platform.billing_end_days` and nowhere else.
-- 4. `platform.subscription_end` alone knows which day is the last one that was paid.
--
-- The rule behind each choice: a workspace shut wrongly is worse than a day of free access. What is not
-- known (no day, a status Stripe adds one day) leaves it open.
--
-- `rows 1`: `billing_state`, `workspace_end` and `subscription_end` answer one row. PostgreSQL otherwise
-- reckons with 1,000 for each workspace, and compiles the statement of a sweep over all of them (0644) for
-- 0.6 s before it runs it. A later `create or replace` has to say it again.
--
-- Locks, in the order of packages/server-admin/src/tenant-lock.ts: the row of `tenants`, that of
-- `auth.subscription`, that of `tenant_billing`, that of `billing_end_checks`, the lock of the AI meter last,
-- which the write of a subscription takes (0670). Days are 24 hours, whatever the session's time zone.

alter table platform.tenant_billing
  add column end_hold_for timestamptz,
  add column end_hold_at timestamptz,
  add column end_hold_until timestamptz;
comment on column platform.tenant_billing.end_hold_for is
  'The hold counts for a last paid day up to this one, so it never prolongs a later cancellation.';
comment on column platform.tenant_billing.end_hold_at is 'When the hold was set.';
comment on column platform.tenant_billing.end_hold_until is
  'Open at least until then; infinity: until the customer was told.';

alter table platform.tenant_overrides add column gone_floor timestamptz;
comment on column platform.tenant_overrides.gone_floor is
  'The workspace counts as gone since this moment at the earliest. No say in access.';

-- What is noted about a subscription that ends. Stripe's ids and times only, of no tenant by name. Not in
-- `billing_subscription_marks`: each write there changes the token of an event under way (5983).
create table platform.billing_end_checks (
  stripe_subscription_id text primary key,
  -- It was `unpaid` or `paused` when it was cancelled: nobody paid for its period.
  period_unpaid boolean not null default false,
  -- An end had been asked for (`cancel_at_period_end` or `cancel_at`) when it was cancelled: Stripe may
  -- leave both out of the event of the end, and each save writes over ours.
  end_asked boolean not null default false,
  -- When we first heard that Stripe gave up charging it, while no debt clock ran (D15): by `unpaid`, `paused`
  -- or its end, whichever came first; the start of its 14 days. Its end sets it anew, once (`day_stands`).
  -- Null again once it was paid: the next time is a new debt.
  debt_heard_at timestamptz,
  -- A debt clock ran for it since it was last paid: its customer heard of the debt in other ways.
  debt_known boolean not null default false,
  -- The 14 days of this debt start anew no more: a mail named the day the workspace is open until, or they
  -- did so already, since none had when the end came.
  day_stands boolean not null default false,
  -- When a payment was heard of while it was `unpaid` or `paused`: the period that ran then is paid, also when
  -- its end is told after the payment.
  paid_at timestamptz,
  -- Of the questions to Stripe about an end that is late (5991).
  first_asked_at timestamptz,
  asked_at timestamptz,
  answered_at timestamptz,
  reported_at timestamptz
);

-- The debts that run when this comes are known. The clock is the workspace's, so of several subscriptions
-- that can go on nobody can say whose debt it is: none is noted, which gives 14 days too many at worst.
insert into platform.billing_end_checks (stripe_subscription_id, debt_known)
select min(s.stripe_subscription_id), true
  from platform.tenant_billing b
  join auth.subscription s on s.reference_id = b.tenant_id
 where b.past_due_since is not null
   and s.status in ('active', 'trialing', 'past_due', 'unpaid', 'paused')
   and s.stripe_subscription_id is not null
 group by b.tenant_id
having count(*) = 1;

-- The days a workspace stays open after it was told, after a debt was paid, after an end we learned late.
create function platform.billing_end_days() returns pg_catalog.int4
language sql
immutable
set search_path = pg_catalog, platform, pg_temp
as $fn$ select 14 $fn$;

revoke all on function platform.billing_end_days() from public;

-- The last day that is paid by one subscription. Ended: Stripe's end or the end of the paid period,
-- whichever is later; a period nobody paid gives no day, unless it is all that is known. Running: the end
-- it is cancelled to, as if it had ended on it, else the end of its period.
create function platform.subscription_last_day(
  p_status pg_catalog.text,
  p_ended_at pg_catalog.timestamptz,
  p_cancel_at pg_catalog.timestamptz,
  p_period_end pg_catalog.timestamptz,
  p_at_period_end pg_catalog.bool,
  p_period_unpaid pg_catalog.bool
) returns pg_catalog.timestamptz
language plpgsql
immutable
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  return case
    when p_status = 'canceled' then
      greatest(coalesce(p_ended_at, p_cancel_at),
               case when coalesce(p_period_unpaid, false)
                         and coalesce(p_ended_at, p_cancel_at) is not null
                    then null else p_period_end end)
    when coalesce(p_at_period_end, false) then p_period_end
    else greatest(p_cancel_at, p_period_end)
  end;
end;
$fn$;

revoke all on function platform.subscription_last_day(
  pg_catalog.text, pg_catalog.timestamptz, pg_catalog.timestamptz, pg_catalog.timestamptz,
  pg_catalog.bool, pg_catalog.bool) from public;

-- What the subscriptions of a workspace say about its end; always one row. A row that never began
-- (`incomplete`, `incomplete_expired`) is none.
--   subscribed   it has one that is more than a first payment that never came;
--   running      one is current (`active`, `trialing`, `past_due`);
--   all_over     none is current, one was cancelled, and the others are cancelled too or left behind
--                `unpaid` or `paused`, which charges nothing;
--   owes         a debt runs and its rule decides: always, but for a workspace whose subscriptions were all
--                cancelled and whose debt began on the last paid day or after it (a last invoice, say).
--                Such a debt that ran already when a hold without a day was set keeps its rule until it is
--                settled, so this release changes nobody's state. A workspace ended because it was
--                cancelled is `all_over` and does not `owe`;
--   planned      each current one is cancelled to a day;
--   last_day     the last paid day: of an ended workspace, or, while one runs, as if the running ones had
--                ended; null when it is not known;
--   open_until   the day access ends after `last_day`; infinity while the hold is without a day;
--   own_until    the same without the dates staff gave: the last paid day and a dated hold;
--   left_until   the end of the period of one that was left behind. It is no day that was paid, but the
--                workspace was in use until then at the latest: it counts for how long the data is kept;
--   hold_day     the day a hold is measured by: the last paid day, without the rows that were given up while
--                `unpaid` or `paused` when there is another. To cancel what was left behind is no new end, so
--                it takes back no hold that stands.
create function platform.subscription_end(p_tenant_id pg_catalog.uuid)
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
                 s.status = 'canceled' and coalesce(c.period_unpaid, false) as given_up,
                 case when s.status in ('active', 'trialing', 'past_due', 'canceled') then
                   platform.subscription_last_day(s.status, s.ended_at, s.cancel_at, s.period_end,
                                                  s.cancel_at_period_end, c.period_unpaid)
                 end as day
            from auth.subscription s
            left join platform.billing_end_checks c
              on c.stripe_subscription_id = s.stripe_subscription_id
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

-- The state (0641), with its rule 5: a workspace ended because it was cancelled is `active` until the day it
-- is open until, then `shut`, with `shut_at` that day and no other date. A free plan would take the place of
-- shutting here. The rules, the first that fits: closed; a debt; a trial without a card that never
-- subscribed; a current subscription; the end; otherwise `active`. A debt that began on the last paid day or
-- later falls to the end's rule: it neither opens a shut workspace nor shortens anything. The end is looked
-- up only where no subscription is current: who pays never meets it.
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

  if v_state = 'trialing' and v_offer is not null then
    select f.features_off, f.limits
      into v_features_off, v_limits
      from platform.trial_offers f
     where f.id = v_offer;
  end if;

  return query select v_state, v_stage, v_trial_out, v_restricted, v_shut, v_close, v_policy,
                      v_reminder, v_readonly, v_features_off, v_limits;
end;
$$;

revoke all on function platform_api.billing_state(pg_catalog.uuid) from public;
grant execute on function platform_api.billing_state(pg_catalog.uuid) to erp_client, erp_admin;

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
--   keep_until      `keep_days` from `gone_at`, or while it is open from the day it would be gone;
--   delete_at       `keep_days` from `gone_at`;
--   cancelled       it is over because an end was asked for; the subscription that was over last decides, and
--                   it says yes when an end had been asked for on it, a debt paid since or not (D13, D15). Of
--                   one that ended before this migration, without a note, only its two columns say so; when
--                   they do not, a day in `ended_at` does. One left behind `unpaid` or `paused` counts as over
--                   with its period; of two that were over in one moment each has to say yes. It has no say in
--                   access, and no other column follows from it. Never null.
-- `TENANT_NOT_FOUND`.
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
  delete_at := gone_at + v_keep;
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

revoke all on function platform_api.workspace_end(pg_catalog.uuid) from public;
grant execute on function platform_api.workspace_end(pg_catalog.uuid) to erp_client, erp_admin;

-- Whoever was told a day is not deleted before it: when staff change the dates, or a clock clears them, the
-- day that held stays as the floor; one to come only as far as now, so a mistyped year leaves no trace. It
-- reads, and writes the row that changes and no other. No definer, as `billing_clock_turned` (5985).
create function platform.workspace_end_moved() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_day pg_catalog.timestamptz;
begin
  select coalesce(e.gone_at, e.open_until) into v_day
    from platform_api.workspace_end(old.tenant_id) e;
  if v_day is not null then
    new.gone_floor := greatest(new.gone_floor, least(v_day, now()));
  end if;
  return new;
end;
$fn$;

revoke all on function platform.workspace_end_moved() from public;

create trigger tenant_overrides_end_moved
  before update of grace_until, shut_until on platform.tenant_overrides
  for each row when (old.grace_until is distinct from new.grace_until
                     or old.shut_until is distinct from new.shut_until)
  execute function platform.workspace_end_moved();

-- The body of 5985, but for a clock that stops when the workspace's subscriptions are over: a later end staff
-- promised is not taken back in the moment somebody pays; only dates that have passed go. (Once the clock
-- has stopped no debt decides, so an ended workspace is one with a last paid day, or with none known.)
-- And a clock that starts is noted for the one subscription that can go on (`debt_known`); of several nobody
-- can say whose debt it is.
create or replace function platform.billing_clock_turned() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_trial_unpaid pg_catalog.bool;
  v_over pg_catalog.bool;
begin
  if new.past_due_since is null then
    select e.ended_at is not null or e.day_unknown into v_over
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

-- Writes the hold for an end on `p_end` (null: the last paid day): open until that end or 14 days from
-- `p_from` (null: from now), whichever is later, never less than the hold that stands. One that belongs to an
-- earlier end no longer
-- stands (`p_was`: the `hold_day` before the caller changed it). An infinite one stays so and is counted
-- from now: a date staff gave before gives nobody less than 14 days. It belongs to the last paid day of the
-- whole workspace, for `p_end` may lie inside a period that was paid. The caller holds the row of `tenants`.
create function platform.billing_end_hold_write(
  p_tenant_id pg_catalog.uuid,
  p_end pg_catalog.timestamptz,
  p_was pg_catalog.timestamptz,
  p_from pg_catalog.timestamptz
) returns pg_catalog.timestamptz
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_for pg_catalog.timestamptz;
  v_until pg_catalog.timestamptz;
  v_last pg_catalog.timestamptz;
  v_day pg_catalog.timestamptz;
  v_end pg_catalog.timestamptz;
begin
  select b.end_hold_for, b.end_hold_until into v_for, v_until
    from platform.tenant_billing b where b.tenant_id = p_tenant_id for update;
  select e.last_day, e.hold_day into v_last, v_day from platform.subscription_end(p_tenant_id) e;
  v_end := coalesce(p_end, v_last, now());
  if v_until is null or v_for < least(v_end, v_day, p_was) then
    v_for := null;
    v_until := null;
  end if;
  v_for := greatest(v_for, v_end, v_last);
  v_until := greatest(v_until, v_end,
                      coalesce(p_from, now()) + platform.billing_end_days() * '24 hours'::pg_catalog.interval);
  insert into platform.tenant_billing as b (tenant_id, end_hold_for, end_hold_at, end_hold_until)
  values (p_tenant_id, v_for, now(), v_until)
  on conflict (tenant_id) do update
    set end_hold_for = excluded.end_hold_for, end_hold_at = excluded.end_hold_at,
        end_hold_until = excluded.end_hold_until;
  return v_until;
end;
$fn$;

revoke all on function platform.billing_end_hold_write(
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.timestamptz, pg_catalog.timestamptz) from public;

-- A debt we had heard of was paid, that of one subscription or, with null, all of the workspace's: the next
-- one is a new debt with 14 days of its own (D15). The workspace runs, so the hold such a debt gave goes too,
-- by whichever subscription it was given, and no later end can use it. Any other hold stays. Where nothing
-- runs, what was paid is the period of one that is `unpaid` or `paused`: that is noted, since its end may be
-- told after the payment. Beside one that runs the invoice was that one's. The caller holds the rows of
-- `tenants` and `tenant_billing`.
create function platform.billing_debt_paid(
  p_tenant_id pg_catalog.uuid,
  p_stripe_subscription_id pg_catalog.text
) returns pg_catalog.void
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  update platform.tenant_billing b
     set end_hold_for = null, end_hold_at = null, end_hold_until = null
    from auth.subscription s
    join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
   where b.tenant_id = p_tenant_id and s.reference_id = p_tenant_id
     and b.end_hold_until = c.debt_heard_at
                            + platform.billing_end_days() * '24 hours'::pg_catalog.interval;
  update platform.billing_end_checks c
     set debt_heard_at = null, debt_known = false, day_stands = false,
         paid_at = case when p_stripe_subscription_id is not null or s.status not in ('unpaid', 'paused')
                          then null
                        when (select e.running from platform.subscription_end(p_tenant_id) e) then c.paid_at
                        else now() end
    from auth.subscription s
   where s.reference_id = p_tenant_id
     and s.stripe_subscription_id = c.stripe_subscription_id
     and (p_stripe_subscription_id is null or c.stripe_subscription_id = p_stripe_subscription_id)
     and (c.debt_heard_at is not null or c.debt_known or c.paid_at is not null);
end;
$fn$;

revoke all on function platform.billing_debt_paid(pg_catalog.uuid, pg_catalog.text) from public;

-- Whether the workspace is over by another end than the debt that was heard of at `p_heard`: a subscription
-- ended since, on which it went on, and that end was asked for or, with `p_known`, its debt was known. With
-- `p_known` (does an end start days?) one of the same moment counts too; without (does a payment open?) not.
create function platform.billing_over_by_another(
  p_tenant_id pg_catalog.uuid,
  p_heard pg_catalog.timestamptz,
  p_known pg_catalog.bool
) returns pg_catalog.bool
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select exists (
    select 1 from auth.subscription x
      left join platform.billing_end_checks n on n.stripe_subscription_id = x.stripe_subscription_id
     where x.reference_id = p_tenant_id and x.status = 'canceled'
       and (coalesce(n.end_asked, false) or coalesce(x.cancel_at_period_end, false)
            or x.cancel_at is not null or (p_known and coalesce(n.debt_known, false)))
       and (coalesce(x.ended_at, x.cancel_at, x.period_end) > p_heard
            or (p_known and coalesce(x.ended_at, x.cancel_at, x.period_end) = p_heard)))
$fn$;

revoke all on function platform.billing_over_by_another(
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.bool) from public;

-- Somebody paid a debt of a workspace whose subscriptions are over: open for 14 days from now (D6). The periods
-- that were not paid before are paid after all, and what was heard of their debts is over. One that is only
-- left behind (`unpaid`, `paused`) may run again: its debt counts as heard of now, so that this hold goes when
-- it does; and its period is noted as paid, as in `billing_debt_paid`, unless the workspace went on beside it.
-- The caller holds the rows of `tenants` and `tenant_billing`.
create function platform.billing_end_paid(p_tenant_id pg_catalog.uuid) returns pg_catalog.timestamptz
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_was pg_catalog.timestamptz;
begin
  select e.hold_day into v_was from platform.subscription_end(p_tenant_id) e;
  update platform.billing_end_checks c
     set period_unpaid = false, debt_known = false, day_stands = false,
         debt_heard_at = case when s.status in ('unpaid', 'paused') then now() end,
         paid_at = case when s.status in ('unpaid', 'paused')
                          and not platform.billing_over_by_another(p_tenant_id, c.debt_heard_at, false)
                        then now() end
    from auth.subscription s
   where s.reference_id = p_tenant_id
     and s.stripe_subscription_id = c.stripe_subscription_id
     and (c.period_unpaid or c.debt_known or c.debt_heard_at is not null);
  return platform.billing_end_hold_write(p_tenant_id, null, v_was, null);
end;
$fn$;

revoke all on function platform.billing_end_paid(pg_catalog.uuid) from public;

-- A mail named the day the workspace is open until: the 14 days of the debts it is over by stand (D15). Only
-- `billing_end_told` (5991) inserts a notice of an end that is sent already, once every mail is handed over, and
-- a trigger before an insert runs also where the notice is there. One that was claimed and then marked as
-- sent without a mail, because it no longer held or there was nobody to mail, never comes here: it named
-- nothing. Nor does the mail of an end that is planned count, which is about no debt. No definer, as
-- `billing_clock_turned`. The caller holds the row of `tenants`.
create function platform.billing_day_named() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if (select e.all_over from platform.subscription_end(new.tenant_id) e) then
    update platform.billing_end_checks c
       set day_stands = true
      from auth.subscription s
     where s.reference_id = new.tenant_id
       and s.stripe_subscription_id = c.stripe_subscription_id
       and c.debt_heard_at is not null and not c.day_stands;
  end if;
  return new;
end;
$fn$;

revoke all on function platform.billing_day_named() from public;

create trigger billing_notices_day_named
  before insert on platform.billing_notices
  for each row when (new.kind = 'ending' and new.sent_at is not null)
  execute function platform.billing_day_named();

-- The body of 5981, plus: a clock that is told to stop while none runs. Only an invoice that was paid does
-- that (`changeClock` of packages/server/src/billing/events.ts), so whatever debt we had heard of without a
-- clock (D15) is paid: a workspace that is over by it has 14 days from now, as after every debt that is paid
-- after the end; one that can go on has a new debt the next time. A debt from before an end that was asked
-- for has no say: the workspace went on beside it and is over by that end, whose last invoice may be the one
-- that was paid.
create or replace function platform_api.billing_clock_save(
  p_tenant_id pg_catalog.uuid,
  p_since pg_catalog.timestamptz,
  p_seen pg_catalog.timestamptz,
  p_as_of pg_catalog.timestamptz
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
      perform platform.billing_debt_paid(p_tenant_id, null);
    elsif v_open and exists (
      select 1 from auth.subscription s
        join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
       where s.reference_id = p_tenant_id and c.debt_heard_at is not null and not c.end_asked
         and not platform.billing_over_by_another(p_tenant_id, c.debt_heard_at, false)
    ) then
      perform platform.billing_end_paid(p_tenant_id);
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
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.timestamptz, pg_catalog.timestamptz) from public;
grant execute on function platform_api.billing_clock_save(
  pg_catalog.uuid, pg_catalog.timestamptz, pg_catalog.timestamptz, pg_catalog.timestamptz)
  to erp_client, erp_admin;

-- The hold (D6). With `p_end`: for an end our row did not hold. Without: before a clock stops because
-- somebody paid; only while a debt decides and the subscriptions are over, which is when `workspace_end`
-- answers `pay_opens_days`, or while a debt runs that began with the end or after it (a payment that failed
-- once more, say) and Stripe had given the subscription up: what is paid is what it was given up for, as in
-- `billing_clock_save`. The periods of those subscriptions were then paid after all. In either case what
-- was heard of their debts is over. A second call finds no debt and changes nothing. Answers the day that
-- stands after the call; null when nothing was written (an unknown workspace too) or the hold has no day yet.
create function platform_api.billing_end_hold(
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
        perform platform.billing_debt_paid(p_tenant_id, null);
      elsif v_owes and v_open and exists (
        select 1 from auth.subscription s
          join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
         where s.reference_id = p_tenant_id and s.status = 'canceled' and not c.end_asked
           and not coalesce(s.cancel_at_period_end, false) and s.cancel_at is null
           and (c.debt_heard_at is not null or c.period_unpaid)
           and not platform.billing_over_by_another(p_tenant_id, coalesce(c.debt_heard_at, s.ended_at), false)
      ) then
        return nullif(platform.billing_end_paid(p_tenant_id), 'infinity');
      end if;
      return null;
    end if;
    return nullif(platform.billing_end_paid(p_tenant_id), 'infinity');
  end if;
  return nullif(platform.billing_end_hold_write(p_tenant_id, p_end, null, null), 'infinity');
end;
$fn$;

revoke all on function platform_api.billing_end_hold(pg_catalog.uuid, pg_catalog.timestamptz) from public;
grant execute on function platform_api.billing_end_hold(pg_catalog.uuid, pg_catalog.timestamptz)
  to erp_client, erp_admin;

-- The upsert of a Stripe subscription: 0642's body, plus
--   * `cancel_at`, the day it is cancelled to; not named (an old server): the stored one stays;
--   * a row that turns from `unpaid` or `paused` to `canceled` is noted: its period was not paid;
--   * so is, of any row that turns to `canceled`, whether an end had been asked for: the row held one, or
--     the new one brings it. A later save of the ended row never takes that back;
--   * Stripe gave it up (D15): the row says `unpaid` or `paused`, or it turns to `canceled` and nobody asked for
--     that end. When we first heard so is noted, or that its debt was known; a repeat, or a second sign
--     of the same debt, never moves it. Without a debt clock, and none known that is still unpaid, the
--     workspace that is over by it gets the hold, 14 days from then: nobody told its customer. An end that
--     was asked for gets none, nor does one of a row left behind when the workspace is over by another end
--     since. Whether staff ended it at once at Stripe is in no column: then too nobody asked, as far as we know;
--   * nobody is shut by the first message he gets: when the end comes and no mail has named a day for that debt
--     (`day_stands`), the 14 days start anew from the end, also beside one that was over before it. Once per
--     debt, for all that are heard of then. The same where it is only given up, beside one that ended, and its
--     14 days are past already, as it was charged again in between;
--   * a payment that was heard of while it was `unpaid` or `paused` (`paid_at`) paid the period that ran then,
--     so that one counts as it does when the payment is told after the end;
--   * it runs again (`active`, `trialing`) and no clock does: that debt is over (`billing_debt_paid`);
--   * as long as the pass over Stripe's list is not through (`billing.ends_pass`), a current row without a
--     stored end that turns `canceled` gets the hold, 14 days from now: nobody could tell its customer before.
-- For an end, a hold or a note of a debt the rows of the workspace, the subscription and its billing are
-- locked in this order, then comes the note, all before the write, which takes the lock of the AI meter; the
-- callers (0645, 5981) hold the first two or none. Any other save takes none of it, as before.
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
  if p_row ->> 'status' = 'canceled' then
    -- The row of the workspace comes before the subscription's, so it is locked for every end: whether this
    -- one needs a hold is only known once the subscription's is locked.
    perform 1 from platform.tenants t where t.id = v_reference for no key update;
    v_ours := found;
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
    perform 1 from platform.tenants t where t.id = v_reference for no key update;
    v_ours := found;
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
    -- Paid: its own debt, or, by another plan that was bought, the hold of one that is over. Looked at first
    -- without a lock: hardly any save finds one.
    if exists (select 1 from auth.subscription s
                 join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
                where s.reference_id = v_reference
                  and ((c.stripe_subscription_id = p_row ->> 'stripe_subscription_id'
                        and (c.debt_heard_at is not null or c.debt_known or c.paid_at is not null))
                       or (c.debt_heard_at is not null and p_row ->> 'status' = 'active'))) then
      perform 1 from platform.tenants t where t.id = v_reference for no key update;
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

-- DATA: what is there when the rule comes, in its transaction, so nobody's state changes in this moment.
-- Over already: open until told, also when a debt decides today (it can be forgiven tomorrow) or the
-- workspace is closed (it can be opened again). Cancelled to a day: that day, at least 14 days from now,
-- for an end up to then: our own clock may write it later than the day (Stripe has it no more).
-- A cancellation that has a time but no end in our row may be one to a day we never stored: 14 days, if it
-- ends within them; the pass finds the later ones.
insert into platform.tenant_billing as b (tenant_id, end_hold_for, end_hold_at, end_hold_until)
select h.id, h.hold_for, now(), h.hold_until
  from (select t.id,
               case when e.all_over then coalesce(e.last_day, now()) else d.day end as hold_for,
               case when e.all_over then 'infinity'::pg_catalog.timestamptz else d.day end as hold_until
          from platform.tenants t
          cross join lateral platform.subscription_end(t.id) e
          cross join lateral (
            select greatest(case when e.planned then e.last_day end,
                            now() + platform.billing_end_days() * '24 hours'::pg_catalog.interval) as day) d
         where e.all_over or e.planned
            or exists (select 1 from auth.subscription s
                        where s.reference_id = t.id
                          and s.status in ('active', 'trialing', 'past_due')
                          and s.canceled_at is not null
                          and not coalesce(s.cancel_at_period_end, false))) h
on conflict (tenant_id) do update
  set end_hold_for = excluded.end_hold_for, end_hold_at = excluded.end_hold_at,
      end_hold_until = excluded.end_hold_until;

-- The pass over Stripe's list, an hour from now, when no old server answers any more; none where no row
-- needs it.
insert into platform.job_cursors (name, cursor)
select 'billing.ends_pass',
       'from:' || to_char((now() + '1 hour'::pg_catalog.interval) at time zone 'UTC',
                          'YYYY-MM-DD"T"HH24:MI:SS"Z"')
 where exists (select 1 from auth.subscription s
                where s.status in ('active', 'trialing', 'past_due')
                  and not coalesce(s.cancel_at_period_end, false)
                  and s.cancel_at is null)
on conflict (name) do nothing;
