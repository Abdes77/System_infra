-- What a closing by staff sets at Stripe is not the customer's (track TUI26, joined with chain E's repairs 18;
-- autobuild/SPEC.md, decisions D10, D17 and D18). Additive; the bodies named below are replaced, their names,
-- arguments, columns and rights stay, and 5990 to 5996 stay as they are.
--
-- Before staff close a workspace its subscriptions are set to end, and after an opening that is taken back
-- (packages/server-admin/src/lifecycle/closing.ts). Both are noted in `platform.staff_audit`: `billing.closing_end`
-- asks for it, `billing.closing_end_settled` says that nothing of a closing is left. An open workspace whose newest
-- note is the first has, or may have, an end that nobody wants: its closing was refused and the undoing waits, or
-- Stripe gave no answer at the opening. It is taken back within the hour.
--
-- 1. `platform.billing_closing_waits` says so of a workspace. Not once its customer cancelled or took that back
--    since (`tenant_billing.end_pressed_at`, `platform_api.billing_end_pressed`): he was told that it is done, and the
--    server took the mark of the closing off at Stripe first, so the end is his.
-- 2. Meanwhile no `ending` is claimed for a planned end: it may be that of the closing. Once it is settled, a
--    cancellation of his is told as always. One that is over by then is told at once: nothing takes that back.
-- 3. Meanwhile, and while a workspace is closed, the end of its older `unpaid` subscription waits (`wait` of
--    `platform.billing_end_follow`): nothing is asked for, put on record, told to staff or dropped. What that
--    subscription has then is the closing's, and the opening puts back what was there before.
--
-- Locks: none of its own but the row of `tenant_billing`. The log of the staff is only read, by an index of its two
-- notes (5997_closing_end_idx.sql).

alter table platform.tenant_billing add column end_pressed_at timestamptz;
comment on column platform.tenant_billing.end_pressed_at is
  'When the customer last cancelled, or took that back, while the end of a closing was not settled.';

-- Whether an end of a closing may be left on the subscriptions of that workspace (the top of this file).
create function platform.billing_closing_waits(p_tenant_id pg_catalog.uuid) returns pg_catalog.bool
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select coalesce((
    select a.action = 'billing.closing_end'
           and a.at > coalesce((select b.end_pressed_at from platform.tenant_billing b
                                 where b.tenant_id = p_tenant_id), '-infinity')
      from platform.staff_audit a
     where a.target = 'tenant:' || p_tenant_id::pg_catalog.text
       and a.action in ('billing.closing_end', 'billing.closing_end_settled')
     order by a.at desc, a.id desc
     limit 1), false)
$fn$;

revoke all on function platform.billing_closing_waits(pg_catalog.uuid) from public;

-- The customer cancelled, or took that back, and the server took what a closing had left off the subscriptions he
-- acted on: what they have from now on is his. Nothing is written while no closing waits.
create function platform_api.billing_end_pressed(p_tenant_id pg_catalog.uuid) returns pg_catalog.void
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  update platform.tenant_billing b set end_pressed_at = now()
   where b.tenant_id = p_tenant_id and platform.billing_closing_waits(p_tenant_id)
$fn$;

revoke all on function platform_api.billing_end_pressed(pg_catalog.uuid) from public;
grant execute on function platform_api.billing_end_pressed(pg_catalog.uuid) to erp_client, erp_admin;

-- The body of 5995, but it is `wait`, and neither `stands` nor `goes_on` nor `ours` nor `early`, while the workspace is
-- closed or an end of a closing may be left.
create or replace function platform.billing_end_follow(p_stripe_subscription_id pg_catalog.text)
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
           when x.waits then 'wait'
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
    from (select r.tenant, r.unpaid, r.waits, r.unpaid and r.clock and not r.waits as owes, r.goes_on, r.row_end, r.last_day,
                 r.running, r.set_end, r.asked_end, r.under_way,
                 -- (The last: a server from before this file asked for it and does not say for which day.)
                 not r.waits and coalesce((r.ours and r.row_end = r.set_end) or r.row_end = r.asked_end
                          or (r.row_end is not null and r.under_way and r.set_end is null and r.asked_end is null),
                          false) as ours
            from (select t.id as tenant, s.status = 'unpaid' as unpaid, b.past_due_since is not null as clock,
                         t.status = 'closed' or platform.billing_closing_waits(t.id) as waits,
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

revoke all on function platform.billing_end_follow(pg_catalog.text) from public;

-- The body of 5995, but nothing changes while it is to wait: a request that was under way when the workspace was
-- closed stays so, and its end is known by its day afterwards.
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
  v_todo pg_catalog.text;
begin
  select w.asked_end into v_asked from platform.billing_end_wishes w
    where w.stripe_subscription_id = p_stripe_subscription_id for update;
  if not found then
    return true;
  end if;
  select f.stands, f.row_end, f.last_day, f.ours, f.todo into v_stands, v_end, v_last_day, v_ours, v_todo
    from platform.billing_end_follow(p_stripe_subscription_id) f;
  if v_todo = 'wait' then
    return true;
  end if;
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

revoke all on function platform_api.billing_end_wish_settled(pg_catalog.text, pg_catalog.bool) from public;
grant execute on function platform_api.billing_end_wish_settled(pg_catalog.text, pg_catalog.bool)
  to erp_client, erp_admin;

-- The body of 5991, but no `ending` for a planned end while an end of a closing may be left.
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
