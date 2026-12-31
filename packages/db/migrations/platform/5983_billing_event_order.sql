-- A state from Stripe is never written over a newer one (track TUI08, step TUI08S13b; the design is
-- the head comment of packages/server/src/billing/events.ts). Additive; every function of 5980 to
-- 5982 keeps its name, arguments and answer.
--
-- 1. `billing_subscription_marks` names the last event applied, by time and id (`newest_event_at`,
--    `newest_event_id`). Both are Stripe's, never a time of our own clock, which may be ahead of
--    Stripe's: a time without an id says nothing about order.
-- 2. `billing_events.outcome` says `older` of an event that was received and not applied, because the
--    row already held a later event's state, and `missing` of one applied although Stripe has no such
--    subscription (it is then ended); null for any other that was applied.
-- 3. `version` changes with every write of a mark, so the token of a subscription changes with every
--    save and every event, also one that leaves the row as it was. Before, an answer of Stripe from
--    before such a save could be written over it.
-- 4. `billing_event_failures` keeps an event that was received and could not be applied. It is not in
--    `billing_events`, where every row counts as done, so Stripe's next delivery applies it.
--
-- Every function: `pg_temp` last in its search_path, every table, function and type named with its
-- schema; those of platform_api are security definer, executable by `erp_client` and `erp_admin`.

alter table platform.billing_subscription_marks
  add column newest_event_id text,
  add column version int4 not null default 0;

alter table platform.billing_events
  add column outcome text
    constraint billing_events_outcome_check check (outcome in ('older', 'missing'));

-- Ids of Stripe only, as `billing_events`. A row stays when the event is applied later; one whose id is
-- not in `billing_events` was never applied.
create table platform.billing_event_failures (
  event_id text primary key,
  stripe_subscription_id text,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  tries int4 not null default 1
);

create function platform.billing_mark_written() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  new.version := old.version + 1;
  return new;
end;
$fn$;

create trigger billing_subscription_marks_written
  before update on platform.billing_subscription_marks
  for each row execute function platform.billing_mark_written();

-- As in 5981, but for the token: the mark's version in place of its time. The row's hash stays in it,
-- for a writer that sets no mark (`billing.change`). `create or replace` keeps the owner and the grants.
create or replace function platform.billing_subscription_state(p_subscription_id pg_catalog.text)
returns table (
  token pg_catalog.text,
  after pg_catalog.timestamptz,
  row_state pg_catalog.text,
  paid_invoice_id pg_catalog.text
)
language sql
stable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select md5(jsonb_build_array(m.version, r.state)::pg_catalog.text),
         case when r.state is null or r.state = m.row_state then m.newest_event_at
              else 'infinity'::pg_catalog.timestamptz end,
         r.state,
         m.paid_invoice_id
    from (select 1) one
    left join platform.billing_subscription_marks m
      on m.stripe_subscription_id = p_subscription_id
    left join lateral (
      select md5(jsonb_build_array(
               s.reference_id, s.status, s.seats, s.cancel_at_period_end, s.billing_interval,
               extract(epoch from s.period_start), extract(epoch from s.period_end),
               extract(epoch from s.trial_start), extract(epoch from s.trial_end),
               extract(epoch from s.canceled_at), extract(epoch from s.ended_at)
             )::pg_catalog.text) as state
        from auth.subscription s
       where s.stripe_subscription_id = p_subscription_id
    ) r on true
$fn$;

-- Whether an event about a subscription is older than the last one applied, by Stripe's own times,
-- while the row is still what the events left. Then the row holds a later state: the event is recorded
-- as `older` here, and the caller does nothing more. False, and nothing written, when that cannot be
-- told: equal times, no event applied yet, no row, or a row somebody else wrote.
create function platform_api.billing_event_older(
  p_event_id pg_catalog.text,
  p_subscription_id pg_catalog.text,
  p_event_at pg_catalog.timestamptz
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if not exists (
    select 1
      from platform.billing_subscription_marks m,
           platform.billing_subscription_state(p_subscription_id) b
     where m.stripe_subscription_id = p_subscription_id
       and m.newest_event_id is not null
       and p_event_at < m.newest_event_at
       and b.row_state = m.row_state
  ) then
    return false;
  end if;
  insert into platform.billing_events (event_id, received_at, outcome)
  values (p_event_id, now(), 'older')
  on conflict (event_id) do nothing;
  return true;
end;
$fn$;

-- Records an event about a subscription as applied, and as the last one applied unless a later one was.
-- Of two of the same second the one applied last is named. `p_token` is given when nothing was saved for
-- the event, because the subscription is no tenant's yet, say. `p_outcome`: null or `missing`. Answers
--   first    it was recorded;
--   again    it had been recorded before;
--   changed  the subscription is no longer what `p_token` was read from (a Checkout attached it
--            meanwhile, maybe as it was before this event): nothing written, look again.
create function platform_api.billing_event_applied(
  p_event_id pg_catalog.text,
  p_subscription_id pg_catalog.text,
  p_event_at pg_catalog.timestamptz,
  p_token pg_catalog.text,
  p_outcome pg_catalog.text
) returns pg_catalog.text
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_token is not null
     and p_token is distinct from
         (select b.token from platform.billing_subscription_state(p_subscription_id) b) then
    return 'changed';
  end if;
  insert into platform.billing_subscription_marks as m
    (stripe_subscription_id, newest_event_at, newest_event_id)
  values (p_subscription_id, p_event_at, p_event_id)
  on conflict (stripe_subscription_id) do update
    set newest_event_id = case when excluded.newest_event_at < m.newest_event_at
                               then m.newest_event_id else excluded.newest_event_id end,
        newest_event_at = greatest(m.newest_event_at, excluded.newest_event_at);
  insert into platform.billing_events (event_id, received_at, outcome)
  values (p_event_id, now(), p_outcome)
  on conflict (event_id) do nothing;
  return case when found then 'first' else 'again' end;
end;
$fn$;

-- Notes that an event was received and could not be applied. Changes nothing else.
create function platform_api.billing_event_failed(
  p_event_id pg_catalog.text,
  p_subscription_id pg_catalog.text
) returns pg_catalog.void
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  insert into platform.billing_event_failures as f (event_id, stripe_subscription_id)
  values (p_event_id, p_subscription_id)
  on conflict (event_id) do update set last_at = now(), tries = f.tries + 1
$fn$;

revoke all on function platform.billing_mark_written() from public;
revoke all on function platform.billing_subscription_state(pg_catalog.text) from public;
revoke all on function platform_api.billing_event_older(
  pg_catalog.text, pg_catalog.text, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.billing_event_applied(
  pg_catalog.text, pg_catalog.text, pg_catalog.timestamptz, pg_catalog.text, pg_catalog.text
) from public;
revoke all on function platform_api.billing_event_failed(pg_catalog.text, pg_catalog.text) from public;
grant execute on function platform_api.billing_event_failed(pg_catalog.text, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.billing_event_older(
  pg_catalog.text, pg_catalog.text, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.billing_event_applied(
  pg_catalog.text, pg_catalog.text, pg_catalog.timestamptz, pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
