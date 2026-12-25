-- A payment event counts as processed only when its work is done (finding TS7E-F5,
-- docs/DECISIONS.md, "Chain F repairs 14"). `billing_event_once` (0005) recorded the event id
-- before any work, in a statement of its own: when the work then failed (provisioning, a lost
-- connection, the call to Stripe), Stripe's repeat of the event found the id and was answered as
-- done. A paid Checkout whose workspace was made later had no subscription row and no seat
-- limit, and a paid signup whose `signup_mark_paid` failed never got a workspace.
--
-- Additive: two nullable columns and three functions; nothing is dropped or renamed.
--   claimed_at  when a run last took the event to work on it; null when none holds it.
--   done_at     when its work was finished; null while it is not.
-- A run that began an event and neither finished nor released it (its process died) holds the
-- event only for the lease the next caller names: after it the next delivery takes the event over.
--
-- Safe while the old build still runs. `billing_event_once` keeps its name, arguments and
-- answer, and now writes `done_at` with the row: an event the old build took is finished for
-- the new build (the old build has no later moment to say so), exactly what it was before. An
-- event the new build is working on reads as "recorded before" to the old build.
--
-- Every function: security definer, `pg_temp` last in its search_path, every table, function and
-- type named with its schema, executable by `erp_client` and `erp_admin` by name only.

alter table platform.billing_events
  add column claimed_at pg_catalog.timestamptz,
  add column done_at pg_catalog.timestamptz;

-- Every event recorded so far was answered as processed and is never sent again: done. Which of
-- them were recorded without their work is found from the signups and subscriptions, not from
-- this table (docs/RUNBOOK.md, "Paid, but no subscription row").
update platform.billing_events set done_at = received_at where done_at is null;

-- From 0005: inserts the event id; false when it was there already. The row is finished at once.
create or replace function platform_api.billing_event_once(p_event_id pg_catalog.text)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  insert into platform.billing_events as b (event_id, received_at, done_at)
  values (p_event_id, pg_catalog.now(), pg_catalog.now())
  on conflict (event_id) do nothing;
  return found;
end
$fn$;

-- Takes the event to work on it. Answers
--   'first'  the id is new: the caller does the work, then calls `billing_event_done`;
--   'again'  the id was taken before, its work was not finished and no run holds it (released
--            after a failure, or the lease of `p_lease_seconds` is over): the caller does the work;
--   'busy'   another run took it within the lease and has not answered: the caller does nothing
--            and tells the sender to come again;
--   'done'   its work was finished: nothing to do.
-- Two callers at the same moment: the insert, or the row lock, lets one through; the other reads
-- what the first wrote and is answered 'busy'.
create function platform_api.billing_event_begin(
  p_event_id pg_catalog.text,
  p_lease_seconds pg_catalog.int4
)
returns pg_catalog.text
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_done pg_catalog.timestamptz;
  v_claimed pg_catalog.timestamptz;
begin
  -- No id: nothing to hold and nothing to do. A lease is at least one second.
  if p_event_id is null then
    return 'done';
  end if;
  p_lease_seconds := greatest(coalesce(p_lease_seconds, 300), 1);
  insert into platform.billing_events as b (event_id, received_at, claimed_at)
  values (p_event_id, pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp())
  on conflict (event_id) do nothing;
  if found then
    return 'first';
  end if;
  select b.done_at, b.claimed_at into v_done, v_claimed
    from platform.billing_events b where b.event_id = p_event_id for update;
  if v_done is not null then
    return 'done';
  end if;
  if v_claimed is not null
     and v_claimed > pg_catalog.clock_timestamp() - pg_catalog.make_interval(secs => p_lease_seconds) then
    return 'busy';
  end if;
  update platform.billing_events b
     set claimed_at = pg_catalog.clock_timestamp() where b.event_id = p_event_id;
  return 'again';
end
$fn$;

-- The work of the event is finished. An unknown id changes nothing.
create function platform_api.billing_event_done(p_event_id pg_catalog.text)
returns pg_catalog.void
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  update platform.billing_events b
     set done_at = coalesce(b.done_at, pg_catalog.clock_timestamp()), claimed_at = null
   where b.event_id = p_event_id;
$fn$;

-- The run failed: no run holds the event any more, so the next delivery does its work at once.
-- A finished event stays finished; an unknown id changes nothing.
create function platform_api.billing_event_release(p_event_id pg_catalog.text)
returns pg_catalog.void
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  update platform.billing_events b
     set claimed_at = null
   where b.event_id = p_event_id and b.done_at is null;
$fn$;

revoke all on function platform_api.billing_event_begin(pg_catalog.text, pg_catalog.int4) from public;
revoke all on function platform_api.billing_event_done(pg_catalog.text) from public;
revoke all on function platform_api.billing_event_release(pg_catalog.text) from public;
grant execute on function
  platform_api.billing_event_begin(pg_catalog.text, pg_catalog.int4),
  platform_api.billing_event_done(pg_catalog.text),
  platform_api.billing_event_release(pg_catalog.text)
to erp_client, erp_admin;
