-- Managed advertising accounts (track TADM, autobuild/SPEC.md Q41.1202, Q41.1227;
-- docs/design/part-41.md section 3.1): what staff set, and the places under each platform's growth
-- limit. erp_client holds no privilege on the two tables and reaches them only through the six
-- functions below (docs/HOWTO.md, "How to add a definer function"); erp_admin gets the table verbs
-- through the default privileges of 0001 (the staff app reads them; the tenant deletion writes).
-- The functions trust the caller with the tenant id (docs/contracts/tenancy.md §3), and none
-- answers a tenant or an account id.
--
-- Clocks: every instant is given by the code from its decision clock (`p_now`), never by the
-- database, but the `closed_at` that `deleteTenant` writes.

-- One row per setting (Q41.1204); a key that is not here has the default of the code that reads
-- it. No list of keys: later tracks add some. The largest value is TikTok's list of trades.
create table platform.ads_managed_settings (
  key text primary key,
  value jsonb not null,
  version int not null default 1,
  -- The staff user; null when a job wrote it.
  set_by uuid,
  constraint ads_managed_settings_key_check check (key ~ '^[a-z][A-Za-z0-9_.]{0,63}$'),
  constraint ads_managed_settings_value_size check (octet_length(value::text) <= 262144),
  constraint ads_managed_settings_version_check check (version >= 1)
);

-- One row per place. `waiting` and `held` never had an account at the platform as far as we know;
-- `used` has one; `freed` had one that the tenant gave back. A row whose account id is known is
-- never deleted: the id stays blocked for every other tenant.
-- `used` without an external id and without a tenant is a slot in doubt: a request whose outcome
-- nobody knows was closed by force. It counts for good, and there may be several.
create table platform.ads_slots (
  id uuid primary key,
  platform text not null,
  -- Null: a second account (ads_slot_extra), a slot closed by force, or the tenant is deleted.
  tenant_id uuid references platform.tenants (id),
  state text not null,
  by_hand boolean not null default false,
  -- First asked; never moves. Null only for a second account.
  asked_at timestamptz,
  -- Last asked while waiting.
  seen_at timestamptz,
  taken_at timestamptz,
  freed_at timestamptz,
  external_id text,
  -- Last seen in the manager's own list (the daily look).
  listed_at timestamptz,
  -- What the account needs in the platform's wallet, and when that was said (the daily look).
  need_minor bigint,
  need_at timestamptz,
  -- What may still lie at the account of a tenant that is gone (the closing and the deletion).
  left_minor bigint,
  left_currency text,
  left_at timestamptz,
  -- For the look at closed accounts, when no tenant's row is left to ask. Set by ads_slot_used and
  -- ads_slot_extra; what is null is filled by a later call or by the look, never replaced.
  parent_external_id text,
  currency text,
  time_zone text,
  -- Since when no tenant's job looks after the account. Set by ads_slot_free, ads_slot_extra and
  -- deleteTenant, and by the look when a tenant's time of grace is over; never moved.
  closed_at timestamptz,
  -- All below is written by the look at closed accounts: its first try, when the next is due (null:
  -- at once), its last try, its last whole reading, since when it fails.
  watch_since timestamptz,
  watch_due_at timestamptz,
  read_at timestamptz,
  read_ok_at timestamptz,
  failed_since timestamptz,
  -- Since when the manager's complete lists lack the account (the daily look sets and clears it).
  missing_since timestamptz,
  -- When the platform accepted our closing; when the look ended.
  close_ok_at timestamptz,
  ended_at timestamptz,
  -- Spending on days after closing: { day: minor units }, its sum, when the sum last grew.
  new_days jsonb not null default '{}',
  new_minor bigint not null default 0,
  new_at timestamptz,
  -- Campaigns still to stop at the last whole list; the cap the platform took.
  running int,
  cap_minor bigint,
  constraint ads_slots_external_key unique (platform, external_id),
  constraint ads_slots_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin')),
  constraint ads_slots_state_check check (state in ('waiting', 'held', 'used', 'freed')),
  constraint ads_slots_asked_check check (state not in ('waiting', 'held')
    or (tenant_id is not null and asked_at is not null and seen_at is not null)),
  constraint ads_slots_waiting_check
    check (state <> 'waiting' or (taken_at is null and external_id is null)),
  constraint ads_slots_taken_check check (state = 'waiting' or taken_at is not null),
  constraint ads_slots_freed_check check ((state = 'freed') = (freed_at is not null)
    and (state <> 'freed' or closed_at is not null)),
  constraint ads_slots_doubt_check
    check (state not in ('used', 'freed') or external_id is not null or tenant_id is null),
  constraint ads_slots_external_id_check check (external_id ~ '^[!-~]{1,100}$'),
  constraint ads_slots_parent_external_id_check check (parent_external_id ~ '^[!-~]{1,100}$'),
  constraint ads_slots_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint ads_slots_time_zone_length check (char_length(time_zone) between 1 and 64),
  constraint ads_slots_need_check
    check (need_minor >= 0 and (need_minor is null) = (need_at is null)),
  constraint ads_slots_left_check check (left_minor is null
    or (left_minor >= 0 and left_currency is not null and left_at is not null)),
  constraint ads_slots_left_currency_check check (left_currency ~ '^[A-Z]{3}$'),
  constraint ads_slots_look_check check (state in ('used', 'freed')
    or (num_nonnulls(parent_external_id, currency, time_zone, closed_at, watch_since, watch_due_at,
          read_at, read_ok_at, failed_since, missing_since, close_ok_at, ended_at, new_at, running,
          cap_minor) = 0
        and new_days = '{}' and new_minor = 0)),
  constraint ads_slots_ended_check check (ended_at is null or external_id is not null),
  constraint ads_slots_new_days_check
    check (jsonb_typeof(new_days) = 'object' and octet_length(new_days::text) <= 16384),
  constraint ads_slots_new_minor_check check (new_minor >= 0),
  constraint ads_slots_running_check check (running >= 0),
  constraint ads_slots_cap_minor_check check (cap_minor >= 0)
);
-- One place per tenant and platform, beside those it gave back.
create unique index ads_slots_tenant_key on platform.ads_slots (platform, tenant_id)
  where state <> 'freed';
create index ads_slots_tenant_idx on platform.ads_slots (tenant_id);
create index ads_slots_watch_idx on platform.ads_slots (platform, watch_due_at)
  where ended_at is null;

-- Asks for a place: `taken` (the tenant has one, now or already), `wait`, or `shut` (staff did not
-- open this platform; nothing is written). `TENANT_NOT_FOUND` for an unknown or closed tenant.
--
-- The tenant's row is locked first, then the platform (an advisory lock, because a setting that
-- nobody set has no row to lock), so of two callers the second counts what the first has
-- committed. That needs a fresh snapshot after the lock, so any isolation but read committed is
-- refused. A transaction that also writes the tenant's row does that before it calls.
create function platform_api.ads_slot_take(
  p_platform pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_by_hand pg_catalog.bool,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.text
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  -- The row `slots` of Q41.1203: used where staff set nothing, or nothing that can be read.
  v_defaults pg_catalog.jsonb := '{
    "google":    {"active": 50,   "perWeek": 15},
    "meta":      {"active": 5,    "perWeek": 5},
    "microsoft": {"active": 20,   "perWeek": 20},
    "tiktok":    {"active": 1000, "perWeek": 100},
    "linkedin":  {"active": 1000, "perWeek": 25}
  }';
  -- Where a freed slot counts no more (`reusable` of Q41.1203).
  v_reusable pg_catalog.bool := p_platform in ('google');
  v_id pg_catalog.uuid;
  v_state pg_catalog.text;
  v_asked_at pg_catalog.timestamptz;
  v_set pg_catalog.jsonb;
  v_active pg_catalog.int8;
  v_per_week pg_catalog.int8;
  v_in_use pg_catalog.int8;
  v_taken pg_catalog.int8;
  v_before pg_catalog.int8;
begin
  if p_platform is null or p_by_hand is null or p_now is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_slot_take: platform, by_hand and now are required';
  end if;
  if not v_defaults ? p_platform then
    raise exception using errcode = 'check_violation',
      message = 'ads_slot_take: unknown platform';
  end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception using errcode = 'invalid_transaction_state',
      message = 'ads_slot_take: call it in read committed isolation';
  end if;

  perform 1 from platform.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.ads_slots:' || p_platform, 0));

  select s.id, s.state, s.asked_at into v_id, v_state, v_asked_at
    from platform.ads_slots s
   where s.platform = p_platform and s.tenant_id = p_tenant_id and s.state <> 'freed'
     for update;
  -- Its own place, whatever the limits and the settings say now. Staff who make the account that
  -- the machine held the place for are noted.
  if v_state in ('held', 'used') then
    if v_state = 'held' and p_by_hand then
      update platform.ads_slots s set by_hand = true where s.id = v_id;
    end if;
    return 'taken';
  end if;

  if not exists (
    select 1 from platform.ads_managed_settings m
     where m.key = 'opening'
       and m.value @> jsonb_build_object('all', true, p_platform, true)
  ) then
    return 'shut';
  end if;

  if v_id is null then
    v_id := gen_random_uuid();
    v_asked_at := p_now;
    insert into platform.ads_slots (id, platform, tenant_id, state, asked_at, seen_at)
    values (v_id, p_platform, p_tenant_id, 'waiting', p_now, p_now);
  else
    update platform.ads_slots s set seen_at = greatest(s.seen_at, p_now) where s.id = v_id;
  end if;

  if not p_by_hand then
    v_active := (v_defaults -> p_platform ->> 'active')::pg_catalog.int8;
    v_per_week := (v_defaults -> p_platform ->> 'perWeek')::pg_catalog.int8;
    select m.value -> p_platform into v_set
      from platform.ads_managed_settings m where m.key = 'slots';
    if jsonb_typeof(v_set -> 'active') = 'number' and v_set ->> 'active' ~ '^[0-9]{1,9}$' then
      v_active := (v_set ->> 'active')::pg_catalog.int8;
    end if;
    if jsonb_typeof(v_set -> 'perWeek') = 'number' and v_set ->> 'perWeek' ~ '^[0-9]{1,9}$' then
      v_per_week := (v_set ->> 'perWeek')::pg_catalog.int8;
    end if;

    select count(*) filter (where s.state in ('held', 'used')
                               or (s.state = 'freed' and not v_reusable)),
           count(*) filter (where s.taken_at > p_now - '7 days'::pg_catalog.interval),
           count(*) filter (where s.state = 'waiting'
                              and s.seen_at > p_now - '36 hours'::pg_catalog.interval
                              and (s.asked_at, s.id) < (v_asked_at, v_id))
      into v_in_use, v_taken, v_before
      from platform.ads_slots s
     where s.platform = p_platform;
    if v_before >= least(v_active - v_in_use, v_per_week - v_taken) then
      return 'wait';
    end if;
  end if;

  update platform.ads_slots s
     set state = 'held', by_hand = p_by_hand, taken_at = p_now
   where s.id = v_id;
  return 'taken';
end
$fn$;

-- The tenant's place now has this account. True: recorded, or the same id was there already; what
-- was null of the parent, the currency and the zone is filled, nothing is replaced. False, and
-- nothing is written: any other slot row has the id (also a freed one of the same tenant, or one
-- whose tenant is deleted), the place has another account, or the tenant has no place. It asks
-- nothing of the tenant's state: the account exists. Two callers with one id are settled by the
-- unique key. `p_now` is stored nowhere. A value of a wrong form is refused before the place is
-- looked for: the table's own checks would answer with the slot's whole row, and only for a tenant
-- that has one.
create function platform_api.ads_slot_used(
  p_platform pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_external_id pg_catalog.text,
  p_parent_external_id pg_catalog.text,
  p_currency pg_catalog.text,
  p_time_zone pg_catalog.text,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_external_id is null or p_now is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_slot_used: external_id and now are required';
  end if;
  if p_external_id !~ '^[!-~]{1,100}$' or p_parent_external_id !~ '^[!-~]{1,100}$'
    or p_currency !~ '^[A-Z]{3}$' or char_length(p_time_zone) not between 1 and 64
  then
    raise exception using errcode = 'check_violation',
      message = 'ads_slot_used: external_id, parent, currency or time zone has a wrong form';
  end if;
  update platform.ads_slots s
     set state = 'used',
         external_id = p_external_id,
         parent_external_id = coalesce(s.parent_external_id, p_parent_external_id),
         currency = coalesce(s.currency, p_currency),
         time_zone = coalesce(s.time_zone, p_time_zone)
   where s.platform = p_platform and s.tenant_id = p_tenant_id
     and s.state in ('held', 'used')
     and coalesce(s.external_id, p_external_id) = p_external_id;
  return found;
exception when unique_violation then
  return false;
end
$fn$;

-- Blocks and counts a further account that exists for one request, for no tenant, closed at once.
-- It only inserts. True for the row it made, now or in an earlier run (no tenant and never asked
-- for); false when any other row has the id: that row is not touched, or a second hit for a marker
-- could close another tenant's running account. Values of a wrong form are refused as in
-- ads_slot_used.
create function platform_api.ads_slot_extra(
  p_platform pg_catalog.text,
  p_external_id pg_catalog.text,
  p_parent_external_id pg_catalog.text,
  p_currency pg_catalog.text,
  p_time_zone pg_catalog.text,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_platform is null or p_external_id is null or p_now is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_slot_extra: platform, external_id and now are required';
  end if;
  if p_platform not in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin') then
    raise exception using errcode = 'check_violation',
      message = 'ads_slot_extra: unknown platform';
  end if;
  if p_external_id !~ '^[!-~]{1,100}$' or p_parent_external_id !~ '^[!-~]{1,100}$'
    or p_currency !~ '^[A-Z]{3}$' or char_length(p_time_zone) not between 1 and 64
  then
    raise exception using errcode = 'check_violation',
      message = 'ads_slot_extra: external_id, parent, currency or time zone has a wrong form';
  end if;
  insert into platform.ads_slots (id, platform, state, taken_at, external_id, parent_external_id,
    currency, time_zone, closed_at)
  values (gen_random_uuid(), p_platform, 'used', p_now, p_external_id, p_parent_external_id,
    p_currency, p_time_zone, p_now)
  on conflict (platform, external_id) do nothing;
  if found then
    return true;
  end if;
  return exists (
    select 1 from platform.ads_slots s
     where s.platform = p_platform and s.external_id = p_external_id
       and s.tenant_id is null and s.asked_at is null
  );
end
$fn$;

-- Gives the tenant's place back. A place that never had an account is deleted; one with an account
-- becomes `freed`, keeps its id, and is closed from now on. No place: nothing. It takes no lock on
-- the platform: a place given back only makes room, so who counts at that moment waits once more.
create function platform_api.ads_slot_free(
  p_platform pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_now is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_slot_free: now is required';
  end if;
  delete from platform.ads_slots s
   where s.platform = p_platform and s.tenant_id = p_tenant_id
     and s.state in ('waiting', 'held') and s.external_id is null;
  -- Only with an account: a place without one that is seen here was taken after the statement
  -- above, by a call that comes after this one.
  update platform.ads_slots s
     set state = 'freed', freed_at = p_now, closed_at = coalesce(s.closed_at, p_now)
   where s.platform = p_platform and s.tenant_id = p_tenant_id
     and s.state in ('held', 'used') and s.external_id is not null;
end
$fn$;

-- How many need more places than the platform gives: who waits and still asks, and who has held a
-- place for more than a day without an account (the platform said its own limit is reached, or a
-- request is long in doubt). A number, never who.
create function platform_api.ads_slots_waiting(
  p_platform pg_catalog.text,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.int4
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_now is null then
    raise exception using errcode = 'null_value_not_allowed',
      message = 'ads_slots_waiting: now is required';
  end if;
  return (
    select count(*)::pg_catalog.int4 from platform.ads_slots s
     where s.platform = p_platform
       and ((s.state = 'waiting' and s.seen_at > p_now - '36 hours'::pg_catalog.interval)
         or (s.state = 'held' and s.taken_at < p_now - '24 hours'::pg_catalog.interval))
  );
end
$fn$;

-- The value of one setting; null when nobody set it. Settings hold no tenant's data.
create function platform_api.ads_managed_setting(p_key pg_catalog.text)
returns pg_catalog.jsonb
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select m.value from platform.ads_managed_settings m where m.key = p_key
$fn$;

revoke all on function platform_api.ads_slot_take(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.bool, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.ads_slot_used(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text,
  pg_catalog.text, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.ads_slot_extra(
  pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.text,
  pg_catalog.timestamptz
) from public;
revoke all on function platform_api.ads_slot_free(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.ads_slots_waiting(pg_catalog.text, pg_catalog.timestamptz)
  from public;
revoke all on function platform_api.ads_managed_setting(pg_catalog.text) from public;
grant execute on function platform_api.ads_slot_take(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.bool, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.ads_slot_used(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.text,
  pg_catalog.text, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.ads_slot_extra(
  pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.text,
  pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.ads_slot_free(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.ads_slots_waiting(pg_catalog.text, pg_catalog.timestamptz)
  to erp_client, erp_admin;
grant execute on function platform_api.ads_managed_setting(pg_catalog.text)
  to erp_client, erp_admin;
