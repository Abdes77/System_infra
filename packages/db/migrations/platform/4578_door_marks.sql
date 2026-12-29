-- The door of the public sites (track TWS18, autobuild/SPEC.md Q45.1806): one small table for the
-- counters of strangers and the used tickets, so that a flood on a public site never touches
-- `auth.verification`, which every sign-in needs. A key is the hash of a counter or the id of a
-- used ticket; it names no person and no tenant, so nothing of the table belongs in an export, a
-- restore or the deletion of a tenant. No role holds a privilege on it. erp_client reaches it
-- through the three functions below and nobody else does: nothing of the staff app counts
-- strangers (docs/HOWTO.md, "How to add a definer function"; docs/contracts/tenancy.md section 3).
-- `expires_at` has no default: a row without an end would stay for ever, so it is an error.
-- Not `unlogged`: a database that starts again after a crash would forget every used ticket.
create table platform.door_marks (
  key text primary key,
  count int not null,
  expires_at timestamptz not null
) with (
  -- A count changes far more often than an end: room on the page keeps the new version of a row
  -- beside the old one and out of both indexes (a HOT update). Measured: all of them at 90.
  fillfactor = 90,
  -- Rows come and go by the million: vacuum after 2 % of the table, not 20 %.
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_vacuum_threshold = 5000
);
create index door_marks_expires_idx on platform.door_marks (expires_at);
-- 0001 gives erp_admin every verb on a new platform table by default: taken back.
revoke all on platform.door_marks from public, erp_client, erp_admin;

-- Counts one more under `p_key` and answers the count with the end of its window. A row whose
-- window is over starts again with 1 and a new end. One statement, so callers at the same moment
-- are counted one by one. No row, and nothing written, for a null key or window, a key shorter
-- than 16 or longer than 200 characters or in the form of a ticket's id (those belong to
-- `door_use`), and a window outside 1 to 86,400 seconds: the caller counts that as over its limit.
-- The commit does not wait for the disk (`synchronous_commit` off for this transaction): what a
-- crash can lose is less than a second of counts.
create function platform_api.door_count(
  p_key pg_catalog.text,
  p_seconds pg_catalog.int4
)
returns table (count pg_catalog.int4, expires_at pg_catalog.timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
#variable_conflict use_column
begin
  if p_key is null or char_length(p_key) not between 16 and 200
    or p_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or p_seconds is null or p_seconds not between 1 and 86400
  then
    return;
  end if;
  perform set_config('synchronous_commit', 'off', true);
  return query
  insert into platform.door_marks as m (key, count, expires_at)
  values (p_key, 1, now() + make_interval(secs => p_seconds))
  on conflict (key) do update
    -- Held below the largest int4, so a counter never ends in an error.
    set count = case when m.expires_at <= now() then 1 else least(m.count, 2147483646) + 1 end,
        expires_at = case when m.expires_at <= now() then excluded.expires_at
                          else m.expires_at end
  returning m.count, m.expires_at;
end
$fn$;

-- Uses the ticket up: true the first time, false ever after while its mark stands, whether its end
-- is past or not, and false for a null argument. The mark stands until `p_until`, at most 26 hours
-- from now (a ticket holds for 24); an end that is already past, by the clock of a caller that is
-- behind this one, becomes one hour from now. The commit does not wait for the disk, as above.
create function platform_api.door_use(
  p_ticket pg_catalog.uuid,
  p_until pg_catalog.timestamptz
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_ticket is null or p_until is null then
    return false;
  end if;
  perform set_config('synchronous_commit', 'off', true);
  insert into platform.door_marks (key, count, expires_at)
  values (
    p_ticket::pg_catalog.text,
    1,
    case when p_until <= now() then now() + make_interval(hours => 1)
         else least(p_until, now() + make_interval(hours => 26)) end
  )
  on conflict (key) do nothing;
  return found;
end
$fn$;

-- Deletes at most `p_limit` (1 to 10,000, else `INVALID_LIMIT`) rows whose end is past, the oldest
-- first, and answers how many. A row a sending holds at that moment is skipped, so the clean waits
-- for none; a row whose window started again since the statement began is looked at again when it
-- is locked, and stays. The other way round, a sending that comes back to the very row being
-- deleted waits for the end of this one statement (about 10 ms for 10,000 rows), as the unique key
-- asks, and then starts a new row. The rows are found by `door_marks_expires_idx` and deleted by
-- their place (`ctid`, which cannot change while they are locked), so the plan does not depend on
-- statistics that a flood has outrun.
create function platform_api.door_clean(p_limit pg_catalog.int4)
returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_gone pg_catalog.int4;
begin
  if p_limit is null or p_limit not between 1 and 10000 then
    raise exception 'INVALID_LIMIT';
  end if;
  delete from platform.door_marks m
   where m.ctid = any (array(
     select d.ctid from platform.door_marks d
      where d.expires_at <= now()
      order by d.expires_at
      limit p_limit
        for update skip locked
   ));
  get diagnostics v_gone = row_count;
  return v_gone;
end
$fn$;

revoke all on function platform_api.door_count(pg_catalog.text, pg_catalog.int4)
  from public, erp_admin;
revoke all on function platform_api.door_use(pg_catalog.uuid, pg_catalog.timestamptz)
  from public, erp_admin;
revoke all on function platform_api.door_clean(pg_catalog.int4) from public, erp_admin;
grant execute on function platform_api.door_count(pg_catalog.text, pg_catalog.int4) to erp_client;
grant execute on function platform_api.door_use(pg_catalog.uuid, pg_catalog.timestamptz)
  to erp_client;
grant execute on function platform_api.door_clean(pg_catalog.int4) to erp_client;
