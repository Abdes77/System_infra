-- The late end of a subscription left behind is no new end (track TUI26, step TUI26S07; the review of the second
-- part, finding 1). Additive: it replaces the newest bodies of `platform.subscription_end` (5993) and of
-- `platform.billing_notices_take` (5997); those files stay as they are.
--
-- A workspace is over and shut, its customer was told so, and beside the subscription that ended stands one
-- that Stripe had left `unpaid`. When that one is cancelled at last, by the deletion or by hand, its end became
-- the last paid day of the whole: a second mail that access has ended, and a deletion 90 days after it instead of
-- on the day that was told.
--
-- 1. Such an end counts as the subscription did while it was only left behind: by what its last invoice paid
--    (`paid_until`), and for how long the data is kept by the end of its period (`left_until`). So no day
--    moves, in either direction. Only where all of this holds: nobody paid its last period, no debt runs,
--    the workspace is stored `shut`, `ended` was told since then and before that end, and another
--    subscription gives the last paid day. Else the end counts as before: that of one whose period is paid,
--    earlier or later, and that of the only one there is.
-- 2. `ended` is told once for as long as the workspace stays stored `shut`. One that was open in between is
--    stored `shut` since a later moment, and is told again.

-- The body of 5993 with rule 1; the workspace is read before its subscriptions.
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
  v_shut_since pg_catalog.timestamptz;
begin
  select b.past_due_since, b.end_hold_for, b.end_hold_at, b.end_hold_until, o.grace_until, o.shut_until,
         case when b.state = 'shut' and b.past_due_since is null then b.state_since end
    into v_since, v_hold_for, v_hold_at, v_hold_until, v_grace_until, v_shut_until,
         v_shut_since
    from (select p_tenant_id as id) t
    left join platform.tenant_billing b on b.tenant_id = t.id
    left join platform.tenant_overrides o on o.tenant_id = t.id;

  select coalesce(bool_or(d.status <> 'paused'), false),
         coalesce(bool_or(d.is_current), false),
         coalesce(bool_or(d.status = 'canceled')
                  and bool_and(d.status in ('canceled', 'unpaid', 'paused')), false),
         coalesce(bool_and(d.status = 'canceled'), false),
         coalesce(bool_and(d.at_period_end or d.cancel_at is not null) filter (where d.is_current), false),
         -- One that runs and has no day: the day of the whole is not known.
         case when not coalesce(bool_or(d.is_current and d.day is null), false) then max(d.day) end,
         max(d.period_end) filter (where d.status in ('unpaid', 'paused') or d.late),
         max(d.day) filter (where not d.given_up)
    into subscribed, running, all_over, v_all_canceled, planned, last_day, left_until, hold_day
    from (select r.status, r.cancel_at, r.period_end, r.at_period_end, r.is_current, r.given_up,
                 r.late and r.by_another as late,
                 case when r.late and r.by_another then r.paid_day else r.day end as day
            from (select x.*,
                         bool_or(x.status = 'canceled' and not x.late and x.day is not null) over () as by_another
                    from (
          select s.status, s.cancel_at, s.period_end, coalesce(s.cancel_at_period_end, false) as at_period_end,
                 s.status in ('active', 'trialing', 'past_due') as is_current,
                 s.status = 'canceled' and coalesce(c.period_unpaid, false)
                   and coalesce(p.day <= coalesce(s.ended_at, s.cancel_at), true) as given_up,
                 greatest(p.day,
                          case when s.status in ('active', 'trialing', 'past_due', 'canceled') then
                            platform.subscription_last_day(s.status, s.ended_at, s.cancel_at, s.period_end,
                                                           s.cancel_at_period_end, c.period_unpaid)
                          end) as day,
                 p.day as paid_day,
                 -- It charged nothing any more, and ended after this workspace was shut and told so.
                 s.status = 'canceled' and coalesce(c.period_unpaid, false) and v_shut_since is not null
                   and exists (select 1 from platform.billing_notices n
                                where n.tenant_id = p_tenant_id and n.kind = 'ended'
                                  and n.claimed_at > v_shut_since
                                  and n.claimed_at < coalesce(s.ended_at, s.cancel_at)) as late
            from auth.subscription s
            left join platform.billing_end_checks c
              on c.stripe_subscription_id = s.stripe_subscription_id
            -- (`least` leaves a null out: a row without a period names no end of it.)
           cross join lateral (
             select case when c.paid_until is not null
                              and (c.period_unpaid or s.status in ('unpaid', 'paused'))
                         then least(c.paid_until, s.period_end) end as day) p
           where s.reference_id = p_tenant_id
             and s.status not in ('incomplete', 'incomplete_expired')) x) r) d;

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

-- The body of 5997 with rule 2.
create or replace function platform.billing_notices_take(
  p_regions pg_catalog.text[],
  p_limit pg_catalog.int4
) returns table (
  tenant_id pg_catalog.uuid,
  key pg_catalog.text,
  kind pg_catalog.text
)
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_again pg_catalog.int4;
begin
  if p_limit is null or p_limit < 0 then
    raise exception 'INVALID_LIMIT';
  end if;
  if p_limit = 0 then
    return;
  end if;

  return query
  with again as (
    select x.tenant_id as id, x.key as k
      from platform.billing_notices x
     where x.sent_at is null and x.attempts < 3
       and x.claimed_at < now() - '1 hour'::pg_catalog.interval
       and (p_regions is null
            or exists (select 1 from platform.tenants t
                        where t.id = x.tenant_id and t.region = any (p_regions)))
       and not (x.kind = 'closed' and platform.billing_deletion_begun(x.tenant_id))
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
           case when s.state = 'shut' and s.restricted_at is null then s.shut_at end as ended,
           s.reminder_days as reminders,
           coalesce(bp.trial_reminder_days, '{7,1}'::pg_catalog.int4[]) as before_end
      from platform.tenant_billing b
      join platform.tenants t on t.id = b.tenant_id
      cross join lateral platform_api.billing_state(b.tenant_id) s
      left join platform.billing_policy bp on bp.key = s.policy_key
     where (p_regions is null or t.region = any (p_regions))
       and (b.state <> 'active' or b.past_due_since is not null or b.trial_ends_at is not null
            or exists (select 1 from auth.subscription x
                        where x.reference_id = b.tenant_id
                          and (x.status = 'trialing'
                               or (x.status in ('active', 'past_due')
                                   and (x.cancel_at_period_end or x.cancel_at is not null))
                               or (x.status = 'canceled' and not exists (
                                     select 1 from auth.subscription r
                                      where r.reference_id = b.tenant_id
                                        and r.status in ('active', 'trialing', 'past_due'))))))
  ),
  -- Open, and cancelled or over. (`active` also says that no debt decides.)
  ending as (
    select c.id, e.ends_at, e.ended_at, e.held, e.open_until
      from cand c
      cross join lateral platform_api.workspace_end(c.id) e
     where c.computed = 'active'
       and exists (select 1 from auth.subscription x
                    where x.reference_id = c.id
                      and (x.status = 'canceled' or x.cancel_at_period_end or x.cancel_at is not null))
  ),
  due as (
    select c.id,
           'past_due:' || platform.billing_key_day(c.overdue) || ':d' || r.n::pg_catalog.text as k,
           'payment_failed'::pg_catalog.text as kd,
           r.n = max(r.n) over (partition by c.id) as newest,
           null::pg_catalog.timestamptz as names,
           null::pg_catalog.timestamptz as shut_since
      from cand c
      cross join lateral (select distinct u.n from unnest(c.reminders) as u(n)) r
     where c.overdue is not null and c.computed in ('past_due', 'restricted', 'shut')
       and c.ended is null
       and r.n >= 0 and c.overdue + r.n * '1 day'::pg_catalog.interval <= now()
    union all
    select c.id,
           'trial:' || platform.billing_key_day(c.ends) || ':b' || r.n::pg_catalog.text,
           'trial_ending'::pg_catalog.text,
           r.n = min(r.n) over (partition by c.id), null, null
      from cand c
      cross join lateral (select distinct u.n from unnest(c.before_end) as u(n)) r
     where c.computed = 'trialing' and c.ends is not null and now() < c.ends
       and r.n >= 0 and c.ends - r.n * '1 day'::pg_catalog.interval <= now()
    union all
    select c.id,
           case when c.ended is not null then 'ended:' || platform.billing_key_day(c.ended)
                else c.stored || ':' || platform.billing_key_day(c.since) end,
           case when c.ended is not null then 'ended' else c.stored end,
           true, null, case when c.ended is not null then c.since end
      from cand c
     where c.stored in ('restricted', 'shut', 'closed') and c.computed = c.stored
       and not (c.stored = 'closed' and platform.billing_deletion_begun(c.id))
    union all
    select g.id, 'ending:' || platform.billing_key_day(g.ends_at), 'ending'::pg_catalog.text, true, null, null
      from ending g
     where g.ends_at > now()
       -- (`case`: the log of the staff is read only for one that is not told yet.)
       and not case when exists (select 1 from platform.billing_notices x
                                  where x.tenant_id = g.id
                                    and x.key = 'ending:' || platform.billing_key_day(g.ends_at)) then true
                    else platform.billing_closing_waits(g.id) end
    union all
    select g.id, 'ending:' || platform.billing_key_day(g.ended_at) || ':held',
           'ending'::pg_catalog.text, true,
           -- The day after the last of the days a told workspace stays open, counted from today: told an
           -- hour later, past midnight, it still is none too few. Or the last paid day, when that is later.
           greatest(g.ended_at,
                    pg_catalog.timezone('UTC',
                      date_trunc('day', pg_catalog.timezone('UTC', now()))
                        + (platform.billing_end_days() + 1) * '1 day'::pg_catalog.interval)),
           null
      from ending g
     where g.ended_at is not null and g.held
    union all
    select g.id,
           'ending:' || platform.billing_key_day(g.ended_at) || ':open:'
             || platform.billing_key_day(g.open_until),
           'ending'::pg_catalog.text, true, null, null
      from ending g
     where g.ended_at is not null and g.open_until > now()
       and not exists (select 1 from platform.billing_notices x
                        where x.tenant_id = g.id
                          and (x.key = 'ending:' || platform.billing_key_day(g.open_until)
                               or x.key like 'ending:%:open:' || platform.billing_key_day(g.open_until))
                          and (x.sent_at is not null or x.attempts < 3))
  ),
  sent as (
    insert into platform.billing_notices as n (tenant_id, key, kind, sent_at)
    select d.id, d.k, d.kd, now() from due d where not d.newest
    on conflict on constraint billing_notices_pkey do nothing
    returning n.tenant_id
  ),
  claimed as (
    insert into platform.billing_notices as n (tenant_id, key, kind, names_day)
    select d.id, d.k, d.kd, d.names
      from due d
     where d.newest
       and not exists (select 1 from platform.billing_notices x
                        where x.tenant_id = d.id and x.key = d.k)
       -- `ended` is told once while it stays shut, whatever day is the last one by now.
       and not exists (select 1 from platform.billing_notices x
                        where x.tenant_id = d.id and x.kind = 'ended' and x.claimed_at > d.shut_since)
     order by d.id, d.k
     limit p_limit - v_again
    on conflict on constraint billing_notices_pkey do nothing
    returning n.tenant_id, n.key, n.kind
  )
  select m.tenant_id, m.key, m.kind from claimed m order by m.tenant_id, m.key;
end;
$$;

revoke all on function platform.subscription_end(pg_catalog.uuid) from public;
revoke all on function platform.billing_notices_take(pg_catalog.text[], pg_catalog.int4) from public;
