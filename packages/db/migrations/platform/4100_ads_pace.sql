-- Pacing, stops and the staff alarm of the advertising transport (track TADH,
-- docs/design/part-41.md section 7, autobuild/SPEC.md Q41.407 and Q41.409):
--   ads_pace          requests our whole app sent to a platform, per bucket and window;
--   ads_pace_tenants  one tenant's part of them, per platform and window (of no bucket);
--   ads_holds         the stop of an account, or of the whole platform (account `*`): it holds over
--                     all processes;
--   ads_alarms        how often a code of the closed list happened to a tenant on a day (UTC); the
--                     count behind the staff alarm, never a platform's account id.
-- erp_client holds no privilege on the tables and reaches them only through the five functions
-- below (docs/HOWTO.md, "How to add a definer function"); erp_admin gets the table verbs through
-- the default privileges of 0001. `tenant_id` has no foreign key (as `platform.billing_notices`):
-- the deletion of a tenant removes its rows (packages/server-admin/src/procedures/delete.ts).
create table platform.ads_pace (
  platform text not null,
  bucket text not null,
  window_start timestamptz not null,
  used integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (platform, bucket, window_start),
  constraint ads_pace_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  constraint ads_pace_bucket_check check (char_length(bucket) between 1 and 120),
  constraint ads_pace_used_check check (used >= 0)
);
-- For the clean-up of `ads_pace_take` only. On the expression, not on the column: with the column the
-- planner may take this index for `window_start = ...` too, when the statistics know each window once,
-- and then reads every bucket of the window to find one.
create index ads_pace_window_idx on platform.ads_pace ((window_start at time zone 'UTC'));

create table platform.ads_pace_tenants (
  platform text not null,
  window_start timestamptz not null,
  tenant_id uuid not null,
  used integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (platform, window_start, tenant_id),
  constraint ads_pace_tenants_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  constraint ads_pace_tenants_used_check check (used >= 0)
);
-- On the expression, as ads_pace_window_idx.
create index ads_pace_tenants_window_idx
  on platform.ads_pace_tenants ((window_start at time zone 'UTC'));

create table platform.ads_holds (
  platform text not null,
  account text not null,
  until timestamptz not null,
  safety_until timestamptz not null,
  streak smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (platform, account),
  constraint ads_holds_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  constraint ads_holds_account_check check (char_length(account) between 1 and 100),
  constraint ads_holds_streak_check check (streak >= 0)
);

create table platform.ads_alarms (
  platform text not null,
  tenant_id uuid not null,
  day date not null,
  code text not null,
  count integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (platform, tenant_id, day, code),
  constraint ads_alarms_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  constraint ads_alarms_code_check check (code in ('wrong_account')),
  constraint ads_alarms_count_check check (count >= 1)
);
-- The rows of one tenant, of all platforms: the clean-up of `ads_alarm_note`.
create index ads_alarms_tenant_idx on platform.ads_alarms (tenant_id, day);

-- Takes `p_cost` requests from the bucket's window, and from the tenant's share of the platform's
-- window: both or neither. Answers 0 when taken, else the milliseconds to the end of the window, at
-- least 1. The window starts at the multiple of `p_window_seconds` that holds the database's now.
-- - `ADS_PACE_INPUT`: a cost below 1 or above `p_max`, a window outside 1 to 3,600 seconds, a share
--   below 1, a tenant without a share. An unknown platform or a bad bucket fails the table's check.
-- - A null tenant skips the share and leaves the tenant row alone.
-- - A tenant with nothing used in the window may take a cost above its share, decided under the lock
--   of its row, so of two such calls at once only one passes.
-- - Locks: the bucket row, then the tenant row, always; the clean-up comes last and skips every
--   locked row. A call therefore never waits for a call that waits for it.
-- - A call that waited for a lock beyond the end of its window takes nothing and answers 1: the
--   caller asks again and lands in the window of that moment.
-- Trusts the caller with the tenant id (docs/contracts/tenancy.md section 3) and answers only a time.
create function platform_api.ads_pace_take(
  p_platform pg_catalog.text,
  p_bucket pg_catalog.text,
  p_window_seconds pg_catalog.int4,
  p_max pg_catalog.int4,
  p_tenant_id pg_catalog.uuid,
  p_tenant_max pg_catalog.int4,
  p_cost pg_catalog.int4
)
returns pg_catalog.int4
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_start pg_catalog.timestamptz;
  v_end pg_catalog.timestamptz;
  v_used pg_catalog.int4;
  v_tenant_used pg_catalog.int4;
  v_free pg_catalog.bool;
  v_wait pg_catalog.int4;
  v_before pg_catalog.timestamp;
  v_old pg_catalog.int4 := 0;
  v_seqscan pg_catalog.text := pg_catalog.current_setting('enable_seqscan');
  v_sort pg_catalog.text := pg_catalog.current_setting('enable_sort');
  c_old cursor for
    select b.window_start
      from platform.ads_pace b
     where (b.window_start at time zone 'UTC') < v_before
     order by (b.window_start at time zone 'UTC')
     limit 100
       for update skip locked;
  c_old_tenants cursor for
    select s.window_start
      from platform.ads_pace_tenants s
     where (s.window_start at time zone 'UTC') < v_before
     order by (s.window_start at time zone 'UTC')
     limit 100 - v_old
       for update skip locked;
begin
  if p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 3600
     or p_max is null or p_cost is null or p_cost < 1 or p_cost > p_max
     or p_tenant_max < 1 or (p_tenant_id is not null and p_tenant_max is null) then
    raise exception 'ADS_PACE_INPUT';
  end if;
  v_start := pg_catalog.to_timestamp(
    pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()) / p_window_seconds)
      * p_window_seconds
  );
  v_end := v_start + pg_catalog.make_interval(secs => p_window_seconds);

  -- Every read below is by one index, whatever the planner believes and whenever it planned:
  -- - Never a scan of the whole table: a swollen index beside a table of few rows looks dearer than
  --   that, and the belief is old news once the table has filled. Set for this call only and put
  --   back at its end (an error puts them back too): a `set` clause of the function would do the
  --   same, but a function of erp_client has `search_path` as its only setting
  --   (client-functions.test.ts).
  -- - Never the wrong index: a statement that names a row can use the primary key only, the clean-up
  --   the window index only. An index that serves both needs brings the choice back.
  perform pg_catalog.set_config('enable_seqscan', 'off', true);
  perform pg_catalog.set_config('enable_sort', 'off', true);

  -- The bucket row first. It can be missing after the insert only when the clean-up of another
  -- call removed it, more than an hour after its window: that window has ended.
  insert into platform.ads_pace (platform, bucket, window_start)
  values (p_platform, p_bucket, v_start)
  on conflict (platform, bucket, window_start) do nothing;
  select b.used into v_used
    from platform.ads_pace b
   where b.platform = p_platform and b.bucket = p_bucket and b.window_start = v_start
     for update;
  v_free := found and v_used <= p_max - p_cost;

  -- Then the tenant row, only when the bucket has room.
  if v_free and p_tenant_id is not null then
    insert into platform.ads_pace_tenants (platform, window_start, tenant_id)
    values (p_platform, v_start, p_tenant_id)
    on conflict (platform, window_start, tenant_id) do nothing;
    select s.used into v_tenant_used
      from platform.ads_pace_tenants s
     where s.platform = p_platform and s.window_start = v_start and s.tenant_id = p_tenant_id
       for update;
    v_free := found and (v_tenant_used = 0 or v_tenant_used <= p_tenant_max - p_cost);
  end if;

  if v_free and pg_catalog.clock_timestamp() < v_end then
    update platform.ads_pace b
       set used = b.used + p_cost, updated_at = pg_catalog.now()
     where b.platform = p_platform and b.bucket = p_bucket and b.window_start = v_start;
    if p_tenant_id is not null then
      update platform.ads_pace_tenants s
         set used = s.used + p_cost, updated_at = pg_catalog.now()
       where s.platform = p_platform and s.window_start = v_start and s.tenant_id = p_tenant_id;
    end if;
    v_wait := 0;
  else
    v_wait := greatest(
      1,
      pg_catalog.ceil(extract(epoch from v_end - pg_catalog.clock_timestamp()) * 1000)
    )::pg_catalog.int4;
  end if;

  -- At most 100 windows older than one hour, of both tables together, read while the bucket's lock
  -- is held. So the clean-up must not read the windows of the last hour, also when the statistics
  -- of the tables are from a time when these held old windows only, or next to nothing:
  -- - The limit is a variable: a comparison with the volatile clock_timestamp() itself cannot bound
  --   the index scan.
  -- - The old rows come from a cursor in the order of the index, which is planned for its first rows.
  --   It names the index's expression, word for word.
  -- - Each is deleted as the cursor's current row, by its address. A delete that joins the old rows,
  --   or names their addresses in an array, can be planned as a scan of the whole table.
  v_before := (pg_catalog.clock_timestamp() - '1 hour'::pg_catalog.interval) at time zone 'UTC';
  for r in c_old loop
    delete from platform.ads_pace b where current of c_old;
    v_old := v_old + 1;
  end loop;
  for r in c_old_tenants loop
    delete from platform.ads_pace_tenants s where current of c_old_tenants;
  end loop;
  perform pg_catalog.set_config('enable_seqscan', v_seqscan, true);
  perform pg_catalog.set_config('enable_sort', v_sort, true);
  return v_wait;
end
$fn$;

-- One row, always: the milliseconds a normal and a safety caller of the account still wait (0: no
-- stop), each the longer of the account's stop and the platform-wide one, and both streaks. A streak
-- is answered after its stop has ended too, so the caller knows that there is one to clear.
-- `p_platform_account` is the account of the platform-wide row; only tests pass their own.
-- Each row is found by its whole key: with `account in (...)` and statistics from a time when the table
-- was nearly empty, the planner used the platform alone and read every stop of it (50,000 of 50,000).
create function platform_api.ads_hold_get(
  p_platform pg_catalog.text,
  p_account pg_catalog.text,
  p_platform_account pg_catalog.text default '*'
)
returns table (
  normal_ms pg_catalog.int4,
  safety_ms pg_catalog.int4,
  streak pg_catalog.int2,
  platform_streak pg_catalog.int2
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select greatest(0, pg_catalog.ceil(
           extract(epoch from greatest(a.until, w.until) - pg_catalog.statement_timestamp()) * 1000
         ))::pg_catalog.int4,
         greatest(0, pg_catalog.ceil(
           extract(epoch from greatest(a.safety_until, w.safety_until)
             - pg_catalog.statement_timestamp()) * 1000
         ))::pg_catalog.int4,
         coalesce(a.streak, 0)::pg_catalog.int2,
         coalesce(w.streak, 0)::pg_catalog.int2
    from (values (p_account, p_platform_account)) as k (account, platform_account)
    left join platform.ads_holds a on a.platform = p_platform and a.account = k.account
    left join platform.ads_holds w on w.platform = p_platform and w.account = k.platform_account
$fn$;

-- Writes a stop of the account (`*`: of the whole platform), counted from the database's now.
-- - A wait the platform named (1 ms or more) holds for normal and safety callers, at most 24 hours.
-- - Without one (null, or below 1) it is 60 seconds, doubled by the streak to at most 30 minutes;
--   for safety callers at most 60 seconds.
-- - The streak grows only when the previous stop has ended: ten refusals of requests that were
--   under way together are one stop. It ends at 100 (30 minutes is reached at 6).
-- - A stop is never shortened.
create function platform_api.ads_hold_put(
  p_platform pg_catalog.text,
  p_account pg_catalog.text,
  p_retry_after_ms pg_catalog.int4
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_now pg_catalog.timestamptz;
  v_until pg_catalog.timestamptz;
  v_streak pg_catalog.int4;
  v_seconds pg_catalog.float8;
  v_safety_seconds pg_catalog.float8;
  v_seqscan pg_catalog.text := pg_catalog.current_setting('enable_seqscan');
begin
  -- By the primary key only, as in ads_pace_take: the stops of other accounts are not read while
  -- the row of this one is locked.
  perform pg_catalog.set_config('enable_seqscan', 'off', true);
  insert into platform.ads_holds (platform, account, until, safety_until)
  values (p_platform, p_account, '-infinity', '-infinity')
  on conflict (platform, account) do nothing;
  select h.until, h.streak into v_until, v_streak
    from platform.ads_holds h
   where h.platform = p_platform and h.account = p_account
     for update;
  -- Read after the lock: the stop of the call before this one counts.
  v_now := pg_catalog.clock_timestamp();
  if v_until <= v_now then
    v_streak := least(v_streak + 1, 100);
  end if;
  if p_retry_after_ms >= 1 then
    v_seconds := least(p_retry_after_ms, 86400000) / 1000.0;
    v_safety_seconds := v_seconds;
  else
    v_seconds := least(60 * pg_catalog.power(2, greatest(v_streak, 1) - 1), 1800);
    v_safety_seconds := least(v_seconds, 60);
  end if;
  update platform.ads_holds h
     set until = greatest(h.until, v_now + pg_catalog.make_interval(secs => v_seconds)),
         safety_until = greatest(
           h.safety_until, v_now + pg_catalog.make_interval(secs => v_safety_seconds)
         ),
         streak = v_streak,
         updated_at = v_now
   where h.platform = p_platform and h.account = p_account;
  perform pg_catalog.set_config('enable_seqscan', v_seqscan, true);
end
$fn$;

-- After an answer that is no `rate`: the next stop starts at 60 seconds again. A stop that still
-- runs keeps its time.
create function platform_api.ads_hold_clear(
  p_platform pg_catalog.text,
  p_account pg_catalog.text
)
returns pg_catalog.void
language sql
volatile
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  update platform.ads_holds h
     set streak = 0, updated_at = pg_catalog.now()
   where h.platform = p_platform and h.account = p_account and h.streak > 0
$fn$;

-- Adds one to the tenant's count of the code on today (UTC) and removes the tenant's rows older than
-- 30 days. An id that names no tenant writes nothing: the tenant row is locked against its deletion,
-- so no row is left behind for a tenant that is gone. Trusts the caller with the tenant id
-- (docs/contracts/tenancy.md section 3) and answers nothing.
create function platform_api.ads_alarm_note(
  p_platform pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_code pg_catalog.text
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_today pg_catalog.date;
  v_seqscan pg_catalog.text := pg_catalog.current_setting('enable_seqscan');
  v_sort pg_catalog.text := pg_catalog.current_setting('enable_sort');
  c_old cursor for
    select a.day
      from platform.ads_alarms a
     where a.tenant_id = p_tenant_id and a.day < v_today - 30
     order by a.day
       for update;
begin
  -- By an index only, as in ads_pace_take: the tenant's row is locked, and neither the other tenants
  -- nor their alarms are read.
  perform pg_catalog.set_config('enable_seqscan', 'off', true);
  perform pg_catalog.set_config('enable_sort', 'off', true);
  perform 1 from platform.tenants t where t.id = p_tenant_id for no key update;
  if not found then
    perform pg_catalog.set_config('enable_seqscan', v_seqscan, true);
    perform pg_catalog.set_config('enable_sort', v_sort, true);
    return;
  end if;
  v_today := (pg_catalog.clock_timestamp() at time zone 'UTC')::pg_catalog.date;
  insert into platform.ads_alarms as a (platform, tenant_id, day, code)
  values (p_platform, p_tenant_id, v_today, p_code)
  on conflict (platform, tenant_id, day, code)
    do update set count = a.count + 1, updated_at = pg_catalog.now();
  for r in c_old loop
    delete from platform.ads_alarms a where current of c_old;
  end loop;
  perform pg_catalog.set_config('enable_seqscan', v_seqscan, true);
  perform pg_catalog.set_config('enable_sort', v_sort, true);
end
$fn$;

revoke all on function platform_api.ads_pace_take(
  pg_catalog.text, pg_catalog.text, pg_catalog.int4, pg_catalog.int4, pg_catalog.uuid,
  pg_catalog.int4, pg_catalog.int4
) from public;
revoke all on function platform_api.ads_hold_get(
  pg_catalog.text, pg_catalog.text, pg_catalog.text
) from public;
revoke all on function platform_api.ads_hold_put(
  pg_catalog.text, pg_catalog.text, pg_catalog.int4
) from public;
revoke all on function platform_api.ads_hold_clear(pg_catalog.text, pg_catalog.text) from public;
revoke all on function platform_api.ads_alarm_note(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text
) from public;
grant execute on function platform_api.ads_pace_take(
  pg_catalog.text, pg_catalog.text, pg_catalog.int4, pg_catalog.int4, pg_catalog.uuid,
  pg_catalog.int4, pg_catalog.int4
) to erp_client, erp_admin;
grant execute on function platform_api.ads_hold_get(
  pg_catalog.text, pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.ads_hold_put(
  pg_catalog.text, pg_catalog.text, pg_catalog.int4
) to erp_client, erp_admin;
grant execute on function platform_api.ads_hold_clear(pg_catalog.text, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.ads_alarm_note(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text
) to erp_client, erp_admin;
