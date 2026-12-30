-- A payment event counts as processed only when its work is done (finding TS7E-F5,
-- docs/DECISIONS.md, "Chain F repairs 14"). `billing_event_once` (0005) recorded the event id
-- before any work, in a statement of its own: when the work then failed (provisioning, a lost
-- connection, the call to Stripe), Stripe's repeat of the event found the id and was answered as
-- done. A paid Checkout whose workspace was made later had no subscription row and no seat
-- limit, and a paid signup whose `signup_mark_paid` failed never got a workspace.
--
-- Additive: one table and three functions. `platform.billing_events` and `billing_event_once`
-- are not touched: a row there means, as ever, that the event is done. What is new stands in
-- front of it:
--   platform.billing_event_claims   one row per event that a run took and that is not done yet.
--     token, claimed_at   the run that holds it and since when; both null when no run holds it
--                         (the run failed and released it);
--     first_at, tries     when it was first taken and how often: an event whose work fails every
--                         time stays here and is found (docs/RUNBOOK.md, "A payment event that
--                         is never done").
-- A run holds an event for 300 seconds at most. One that neither finished nor released it (its
-- process died) is taken over by the next delivery after that time. `finish` and `release` act
-- only for the run whose token holds the claim, so a run that was taken over can neither free
-- nor finish the event under the run that works on it now.
--
-- Safe while the old build still runs: nothing it calls is changed. The old build does not see
-- claims; what it then does with an event is written in docs/DECISIONS.md.
--
-- Every function: security definer, `pg_temp` last in its search_path, every table, function and
-- type named with its schema, executable by `erp_client` by name (only the app's webhook route
-- calls them). `erp_admin` holds its rights on the table and the functions through the default
-- privileges of 0001, as on every object of these schemas: it reads the table for the alert
-- `billing_event_open` and calls none of the functions. `erp_client` has no right on the table.

create table platform.billing_event_claims (
  event_id text primary key,
  token uuid,
  claimed_at timestamptz,
  first_at timestamptz not null default now(),
  tries int4 not null default 1,
  constraint billing_event_claims_held_check check ((token is null) = (claimed_at is null))
);

-- Takes the event for the run `p_token` (an id the caller made for this run). Answers
--   'run'   the caller holds the event: it does the work, then calls `billing_event_finish`, or
--           `billing_event_release` when the work failed;
--   'busy'  another run took it less than 300 seconds ago and has not answered: the caller does
--           nothing and tells the sender to come again;
--   'done'  its work was finished (a row in `billing_events`): nothing to do.
-- Two callers at the same moment: the insert, or the row lock, lets one through; the other reads
-- what the first wrote. A claim that vanished while the caller waited for it was finished or
-- removed: the caller looks again.
create function platform_api.billing_event_begin(
  p_event_id pg_catalog.text,
  p_token pg_catalog.uuid
)
returns pg_catalog.text
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_claimed pg_catalog.timestamptz;
begin
  if p_token is null then
    raise exception 'BILLING_EVENT_TOKEN_REQUIRED';
  end if;
  -- No id: nothing to hold and nothing to do.
  if p_event_id is null then
    return 'done';
  end if;
  loop
    if exists (select 1 from platform.billing_events e where e.event_id = p_event_id) then
      delete from platform.billing_event_claims c where c.event_id = p_event_id;
      return 'done';
    end if;
    insert into platform.billing_event_claims as c (event_id, token, claimed_at, first_at)
    values (p_event_id, p_token, pg_catalog.clock_timestamp(), pg_catalog.clock_timestamp())
    on conflict (event_id) do nothing;
    if not found then
      select c.claimed_at into v_claimed
        from platform.billing_event_claims c where c.event_id = p_event_id for update;
      if not found then
        continue;
      end if;
      if v_claimed is not null
         and v_claimed > pg_catalog.clock_timestamp() - '300 seconds'::pg_catalog.interval then
        return 'busy';
      end if;
      update platform.billing_event_claims c
         set token = p_token, claimed_at = pg_catalog.clock_timestamp(), tries = c.tries + 1
       where c.event_id = p_event_id;
    end if;
    -- The run before finished between the look above and the claim: nothing is left to do.
    if exists (select 1 from platform.billing_events e where e.event_id = p_event_id) then
      delete from platform.billing_event_claims c where c.event_id = p_event_id;
      return 'done';
    end if;
    return 'run';
  end loop;
end
$fn$;

-- The work of the event is finished: it is recorded in `billing_events` and its claim ends, as
-- one step. Only for the run that holds the claim; false, and nothing written, for any other
-- (a run that was taken over: the run that holds the event now finishes it itself).
create function platform_api.billing_event_finish(
  p_event_id pg_catalog.text,
  p_token pg_catalog.uuid
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  delete from platform.billing_event_claims c
   where c.event_id = p_event_id and c.token = p_token;
  if not found then
    return false;
  end if;
  insert into platform.billing_events as e (event_id, received_at)
  values (p_event_id, pg_catalog.now())
  on conflict (event_id) do nothing;
  return true;
end
$fn$;

-- The run failed: no run holds the event any more, so the next delivery does its work at once.
-- Only for the run that holds the claim; false, and nothing written, for any other. The row
-- stays, with its first time and its count, until the event is done.
create function platform_api.billing_event_release(
  p_event_id pg_catalog.text,
  p_token pg_catalog.uuid
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  update platform.billing_event_claims c
     set token = null, claimed_at = null
   where c.event_id = p_event_id and c.token = p_token;
  return found;
end
$fn$;

revoke all on function platform_api.billing_event_begin(pg_catalog.text, pg_catalog.uuid) from public;
revoke all on function platform_api.billing_event_finish(pg_catalog.text, pg_catalog.uuid) from public;
revoke all on function platform_api.billing_event_release(pg_catalog.text, pg_catalog.uuid) from public;
grant execute on function
  platform_api.billing_event_begin(pg_catalog.text, pg_catalog.uuid),
  platform_api.billing_event_finish(pg_catalog.text, pg_catalog.uuid),
  platform_api.billing_event_release(pg_catalog.text, pg_catalog.uuid)
to erp_client;
