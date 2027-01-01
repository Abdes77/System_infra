-- The end of a workspace in the sweep and the notices (track TUI26, step TUI26S01b; autobuild/SPEC.md,
-- decisions D1, D3, D5 to D10). Additive; the bodies of 0644 and 3110 are replaced here, their names,
-- arguments and columns stay. The rule itself is 5990's: here nothing is computed again.
--
-- 1. `billing_advance` stores a workspace that ended because it was cancelled as `shut`, since the day it was
--    open until. It never closes one.
-- 2. Two kinds of notice, `ending` and `ended`. The claim has one body, `platform.billing_notices_take`, for
--    all tenants and for those of a region.
-- 3. `billing_notice_day` and `billing_end_told`: the day a held notice names, and what follows from telling it.
-- 4. `billing_ends_to_check` and `billing_end_answered`: which ends Stripe has to be asked about.
--
-- No notice is stored as sent for the past, unlike 0644: whoever was cancelled before this release is told
-- first, and nobody who ended is shut before that (5990 gave each of them the hold).
--
-- Locks as in 5990: the row of `tenants`, then that of `tenant_billing`, then the notices.
-- `billing_ends_to_check` holds a lock of its own and rows of `billing_end_checks`, and waits for nothing else.

alter table platform.billing_notices drop constraint billing_notices_kind_check;
alter table platform.billing_notices
  add constraint billing_notices_kind_check
  check (kind in ('payment_failed', 'trial_ending', 'restricted', 'shut', 'closed', 'ending', 'ended'));

alter table platform.billing_notices add column names_day timestamptz;
comment on column platform.billing_notices.names_day is
  'The day the mail of a held notice names, fixed when it is first claimed: a repeat has the same words.';

-- The UTC day in the key of a notice.
create function platform.billing_key_day(p_at pg_catalog.timestamptz) returns pg_catalog.text
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$ select pg_catalog.to_char(pg_catalog.timezone('UTC', p_at), 'YYYY-MM-DD') $fn$;

revoke all on function platform.billing_key_day(pg_catalog.timestamptz) from public;

-- The regions whose tenants `p_region` serves (as 3110); empty, never null, when it serves none.
create function platform.billing_regions_of(p_region pg_catalog.text) returns pg_catalog.text[]
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select coalesce(array_agg(k.id), '{}'::pg_catalog.text[])
    from (select r.id from platform.regions r union select p_region) k
   where platform.serving_region(k.id) = p_region
$fn$;

revoke all on function platform.billing_regions_of(pg_catalog.text) from public;

-- A deletion of the tenant, not cancelled, is or went past its line (`removalBegunSql` of
-- packages/server-admin/src/lifecycle/operations.ts, word for word).
create function platform.billing_deletion_begun(p_tenant_id pg_catalog.uuid) returns pg_catalog.bool
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select exists (
    select 1 from platform.tenant_operations o
     where o.tenant_id = p_tenant_id
       and coalesce(o.kind = 'delete' and o.state <> 'cancelled'
             and (o.cursor->>'removalStartedAt' is not null
                  or o.cursor->>'phase' in ('purge', 'platform')
                  or o.cursor->>'filesRemoved' is not null), false))
$fn$;

revoke all on function platform.billing_deletion_begun(pg_catalog.uuid) from public;

-- 0644's body, but for one more sort of candidate: a workspace stored `active` of whose subscriptions none is
-- current and one was cancelled. Its `shut_at` is the day it was open until, its `close_at` null, so it is
-- stored `shut` since that day and never closed here.
create or replace function platform_api.billing_advance(p_limit pg_catalog.int4)
returns table (
  tenant_id pg_catalog.uuid,
  from_state pg_catalog.text,
  to_state pg_catalog.text
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
begin
  if p_limit is null or p_limit < 0 then
    raise exception 'INVALID_LIMIT';
  end if;
  return query
  with due as (
    select b.tenant_id as id, b.state as was, s.state as now_state, t.status as status,
           s.close_at as close_at,
           least(now(), coalesce(
             case s.state
               when 'past_due' then b.past_due_since
               when 'restricted' then s.restricted_at
               when 'shut' then s.shut_at
               when 'closed' then coalesce(s.close_at, t.closed_at)
             end,
             now())) as since
      from platform.tenant_billing b
      join platform.tenants t on t.id = b.tenant_id
      cross join lateral platform_api.billing_state(b.tenant_id) s
     where (b.state <> 'active' or b.past_due_since is not null or b.trial_ends_at is not null
            or t.status = 'closed'
            or exists (select 1 from auth.subscription x
                        where x.reference_id = b.tenant_id
                          and (x.status = 'trialing'
                               or (x.status = 'canceled' and not exists (
                                     select 1 from auth.subscription r
                                      where r.reference_id = b.tenant_id
                                        and r.status in ('active', 'trialing', 'past_due'))))))
       and s.state <> b.state
     order by b.tenant_id
     limit p_limit
     for update of b, t skip locked
  ),
  stored as (
    update platform.tenant_billing b
       set state = d.now_state, state_since = d.since
      from due d
     where b.tenant_id = d.id
    returning b.tenant_id
  ),
  closed as (
    update platform.tenants t
       set status = 'closed', closed_at = now()
      from due d
     where t.id = d.id and d.now_state = 'closed' and d.close_at is not null
       and t.status = 'active'
    returning t.id
  )
  select d.id, d.was, d.now_state from due d order by d.id;
end;
$$;

revoke all on function platform_api.billing_advance(pg_catalog.int4) from public;
grant execute on function platform_api.billing_advance(pg_catalog.int4) to erp_client, erp_admin;

-- The due notices, each claimed once, of the tenants of `p_regions`; null: of every tenant. At most `p_limit`:
--   1. Again: claimed more than an hour ago, not sent, fewer than 3 attempts (0644).
--   2. New, lowest tenant id, then key, first. Debts and trials as in 0644: `payment_failed`, `trial_ending`,
--      `restricted`, `shut`, `closed`. A debt that falls to the rule of the end reminds nobody: what its mail
--      says of read-only time would be untrue. And, while no debt decides, days in UTC:
--      `ending`, key `ending:<planned end>`, while every current subscription is cancelled to a day to come;
--        a trial has its own kind;
--      `ending`, key `ending:<last paid day>:held`, while it ended and has no day it is open until;
--      `ending`, key `ending:<last paid day>:open:<day>`, while it ended and is open until a day to come,
--        unless a notice of that very day went out, or still may: one from before it ended, or one under
--        another last paid day, which moves when Stripe ends it later or a leftover is cancelled;
--      `ended`, key `ended:<day>`, once it is stored `shut` since the day it was open until.
-- While a deletion is past its line (`removalBegunSql` of packages/server-admin/src/lifecycle/operations.ts)
-- nobody is told `closed`, new or again: the customer read the day a week before.
-- An ended workspace that is shut has no `restricted_at` (rule 5 of `billing_state`); a debt always has.
create function platform.billing_notices_take(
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
           null::pg_catalog.timestamptz as names
      from cand c
      cross join lateral (select distinct u.n from unnest(c.reminders) as u(n)) r
     where c.overdue is not null and c.computed in ('past_due', 'restricted', 'shut')
       and c.ended is null
       and r.n >= 0 and c.overdue + r.n * '1 day'::pg_catalog.interval <= now()
    union all
    select c.id,
           'trial:' || platform.billing_key_day(c.ends) || ':b' || r.n::pg_catalog.text,
           'trial_ending'::pg_catalog.text,
           r.n = min(r.n) over (partition by c.id), null
      from cand c
      cross join lateral (select distinct u.n from unnest(c.before_end) as u(n)) r
     where c.computed = 'trialing' and c.ends is not null and now() < c.ends
       and r.n >= 0 and c.ends - r.n * '1 day'::pg_catalog.interval <= now()
    union all
    select c.id,
           case when c.ended is not null then 'ended:' || platform.billing_key_day(c.ended)
                else c.stored || ':' || platform.billing_key_day(c.since) end,
           case when c.ended is not null then 'ended' else c.stored end,
           true, null
      from cand c
     where c.stored in ('restricted', 'shut', 'closed') and c.computed = c.stored
       and not (c.stored = 'closed' and platform.billing_deletion_begun(c.id))
    union all
    select g.id, 'ending:' || platform.billing_key_day(g.ends_at), 'ending'::pg_catalog.text, true, null
      from ending g
     where g.ends_at > now()
    union all
    select g.id, 'ending:' || platform.billing_key_day(g.ended_at) || ':held',
           'ending'::pg_catalog.text, true,
           -- The day after the last of the days a told workspace stays open, counted from today: told an
           -- hour later, past midnight, it still is none too few. Or the last paid day, when that is later.
           greatest(g.ended_at,
                    pg_catalog.timezone('UTC',
                      date_trunc('day', pg_catalog.timezone('UTC', now()))
                        + (platform.billing_end_days() + 1) * '1 day'::pg_catalog.interval))
      from ending g
     where g.ended_at is not null and g.held
    union all
    select g.id,
           'ending:' || platform.billing_key_day(g.ended_at) || ':open:'
             || platform.billing_key_day(g.open_until),
           'ending'::pg_catalog.text, true, null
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
     order by d.id, d.k
     limit p_limit - v_again
    on conflict on constraint billing_notices_pkey do nothing
    returning n.tenant_id, n.key, n.kind
  )
  select m.tenant_id, m.key, m.kind from claimed m order by m.tenant_id, m.key;
end;
$$;

revoke all on function platform.billing_notices_take(pg_catalog.text[], pg_catalog.int4) from public;

create or replace function platform_api.billing_notices_claim(p_limit pg_catalog.int4)
returns table (
  tenant_id pg_catalog.uuid,
  key pg_catalog.text,
  kind pg_catalog.text
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
begin
  return query select n.tenant_id, n.key, n.kind from platform.billing_notices_take(null, p_limit) n;
end;
$$;

revoke all on function platform_api.billing_notices_claim(pg_catalog.int4) from public;
grant execute on function platform_api.billing_notices_claim(pg_catalog.int4) to erp_client, erp_admin;

-- For the tenants `p_region` serves (3110). A region that serves none claims nothing: the list is then
-- empty, never null.
create or replace function platform_api.billing_notices_claim_region(
  p_region pg_catalog.text,
  p_limit pg_catalog.int4
) returns table (
  tenant_id pg_catalog.uuid,
  key pg_catalog.text,
  kind pg_catalog.text
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
begin
  return query select n.tenant_id, n.key, n.kind
                 from platform.billing_notices_take(platform.billing_regions_of(p_region), p_limit) n;
end;
$$;

revoke all on function platform_api.billing_notices_claim_region(pg_catalog.text, pg_catalog.int4)
  from public;
grant execute on function platform_api.billing_notices_claim_region(
  pg_catalog.text, pg_catalog.int4) to erp_client, erp_admin;

-- The day the mail of a claimed notice names; null when it names none, and for an unknown notice.
create function platform_api.billing_notice_day(
  p_tenant_id pg_catalog.uuid,
  p_key pg_catalog.text
) returns pg_catalog.timestamptz
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select n.names_day from platform.billing_notices n
   where n.tenant_id = p_tenant_id and n.key = p_key
$fn$;

revoke all on function platform_api.billing_notice_day(pg_catalog.uuid, pg_catalog.text) from public;
grant execute on function platform_api.billing_notice_day(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;

-- The customer was mailed that the workspace is open until `p_until`. A hold without a day gets it, never less
-- than 14 days from now; any other hold stays. The notice of the day that stands counts as sent when it is the
-- day he was told; one that staff moved meanwhile is told anew. Answers the day that stands; null while there
-- is none (closed, or a debt decides) and for an unknown tenant. Without a day nobody was told: nothing changes.
create function platform_api.billing_end_told(
  p_tenant_id pg_catalog.uuid,
  p_until pg_catalog.timestamptz
) returns pg_catalog.timestamptz
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_told pg_catalog.timestamptz := p_until;
  v_last pg_catalog.timestamptz;
  v_open pg_catalog.timestamptz;
begin
  perform 1 from platform.tenants t where t.id = p_tenant_id for no key update;
  if not found then
    return null;
  end if;
  if isfinite(p_until) then
    update platform.tenant_billing b
       set end_hold_until = greatest(p_until,
             now() + platform.billing_end_days() * '24 hours'::pg_catalog.interval),
           end_hold_at = now()
     where b.tenant_id = p_tenant_id and b.end_hold_until = 'infinity'
    returning b.end_hold_until into v_told;
    v_told := coalesce(v_told, p_until);
  end if;
  select coalesce(e.ended_at, e.ends_at), e.open_until into v_last, v_open
    from platform_api.workspace_end(p_tenant_id) e;
  -- (Both: a hold of an earlier end, which has no say any more, may just have got a later day.)
  if platform.billing_key_day(v_open)
       in (platform.billing_key_day(p_until), platform.billing_key_day(v_told)) then
    insert into platform.billing_notices as n (tenant_id, key, kind, sent_at)
    values (p_tenant_id,
            'ending:' || platform.billing_key_day(v_last) || ':open:' || platform.billing_key_day(v_open),
            'ending', now())
    on conflict on constraint billing_notices_pkey do update
      set sent_at = coalesce(n.sent_at, excluded.sent_at);
  end if;
  return v_open;
end;
$fn$;

revoke all on function platform_api.billing_end_told(pg_catalog.uuid, pg_catalog.timestamptz) from public;
grant execute on function platform_api.billing_end_told(pg_catalog.uuid, pg_catalog.timestamptz)
  to erp_client, erp_admin;

-- The current subscriptions, of tenants `p_region` serves, whose end or renewal is late, so that Stripe is
-- asked; nobody is shut on our clock (D5). At most `p_limit`, the longest not asked first:
--   (a) the day it is cancelled to passed 10 minutes ago: `planned_end`, that day; each time;
--   (b) it is cancelled to no day and its period ended more than 3 days ago: `planned_end` null; once a day.
-- Handing one out notes that it is asked. `report`: true, once a day at most, for one that has been asked for
-- more than a day since its last answer; a question from before the end or period that is late now was about
-- an earlier one and does not count. Two callers at once go one after the other, so the second gets the
-- next ones, not the same, while there are enough.
create function platform_api.billing_ends_to_check(
  p_region pg_catalog.text,
  p_limit pg_catalog.int4
) returns table (
  tenant_id pg_catalog.uuid,
  stripe_subscription_id pg_catalog.text,
  planned_end pg_catalog.timestamptz,
  report pg_catalog.bool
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
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.billing_ends_to_check', 0));
  return query
  with late as (
    select t.id, s.stripe_subscription_id as sub, d.day,
           coalesce(s.period_end, d.day) as period, c.asked_at, c.reported_at,
           -- Since when it is asked without an answer; an answer starts it anew.
           case when c.answered_at >= c.first_asked_at
                     or c.asked_at < coalesce(d.day, s.period_end) then now()
                else coalesce(c.first_asked_at, now()) end as since
      from auth.subscription s
      join platform.tenants t on t.id = s.reference_id
      cross join lateral (
        select case when s.cancel_at_period_end then s.period_end else s.cancel_at end as day) d
      left join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
     where s.status in ('active', 'trialing', 'past_due')
       and s.stripe_subscription_id is not null
       and t.region = any (v_regions)
       and (d.day <= now() - '10 minutes'::pg_catalog.interval
            or (d.day is null
                and s.period_end < now() - '72 hours'::pg_catalog.interval
                and (c.asked_at is null or c.asked_at <= now() - '24 hours'::pg_catalog.interval)))
     order by c.asked_at nulls first, coalesce(d.day, s.period_end), s.stripe_subscription_id
     limit p_limit
  ),
  asked as (
    select l.*,
           l.since < now() - '24 hours'::pg_catalog.interval
             and (l.reported_at is null
                  or l.reported_at <= now() - '24 hours'::pg_catalog.interval) as tell
      from late l
  ),
  noted as (
    insert into platform.billing_end_checks as c
      (stripe_subscription_id, first_asked_at, asked_at, reported_at)
    select a.sub, a.since, now(), case when a.tell then now() else a.reported_at end from asked a
    on conflict on constraint billing_end_checks_pkey do update
      set first_asked_at = excluded.first_asked_at, asked_at = excluded.asked_at,
          reported_at = excluded.reported_at
  )
  select a.id, a.sub, a.day, a.tell from asked a
   order by a.asked_at nulls first, coalesce(a.day, a.period), a.sub;
end;
$fn$;

revoke all on function platform_api.billing_ends_to_check(pg_catalog.text, pg_catalog.int4) from public;
grant execute on function platform_api.billing_ends_to_check(pg_catalog.text, pg_catalog.int4)
  to erp_client, erp_admin;

-- Stripe answered about the subscription. One that was never asked about: nothing changes.
create function platform_api.billing_end_answered(p_stripe_subscription_id pg_catalog.text)
returns pg_catalog.void
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  update platform.billing_end_checks c set answered_at = now()
   where c.stripe_subscription_id = p_stripe_subscription_id
$fn$;

revoke all on function platform_api.billing_end_answered(pg_catalog.text) from public;
grant execute on function platform_api.billing_end_answered(pg_catalog.text) to erp_client, erp_admin;
